import { ActionCable, Cable } from '@kesha-antonov/react-native-action-cable';

import { cableConnected, cableDisconnected } from '@/store/connection/connectionSlice';
import { store } from '@/store';

const cable = new Cable({});
const channelName = 'RoomChannel';
export const PRESENCE_INTERVAL = 20000;

// Function references already wrapped with a tornDown guard (see
// BaseActionCableConnector.installTeardownGuards). Keyed by function identity:
// a fresh function (a new lib Connection, or a reset test double) is guarded
// anew, while an already-guarded function is never wrapped again — re-wrapping
// would capture the wrapper as its own "original" and recurse forever.
const guardedConnectionFns = new WeakSet<object>();

export interface ActionCableEvent<T = unknown> {
  event: string;
  data: T;
}

class BaseActionCableConnector {
  protected events: { [key: string]: (data: unknown) => void };
  protected accountId: number;
  private consumer: ReturnType<typeof ActionCable.createConsumer>;
  // The RoomChannel subscription (an EventEmitter3): kept so its handlers can
  // be detached on teardown. ChannelHandler matches EventEmitter3's
  // (...args: any[]) handler signature without triggering no-explicit-any.
  private subscription: {
    on: (event: string, handler: (...args: never[]) => void) => unknown;
    removeListener: (event: string, handler: (...args: never[]) => void) => unknown;
    unsubscribe: () => unknown;
  } | null = null;
  private presenceInterval: ReturnType<typeof setInterval> | null;
  // Mirrors the last channel-level connection event. The consumer's
  // ConnectionMonitor is supposed to retry forever, but its loop can stall
  // (observed on-device: the banner stayed up for minutes with the app in the
  // foreground), so the presence heartbeat re-arms the socket via
  // reconnectIfDisconnected whenever this flag says we are down.
  private connected = false;
  // Set by disconnect(): a deliberately torn-down consumer must never be
  // re-armed by the heartbeat or revived by the lib's own timers (a logged-out
  // session stays logged out). The connection.open/reopen guards installed at
  // adoption time (installTeardownGuards) read this flag when they fire, so
  // every delayed open — including timers scheduled before disconnect() —
  // becomes a no-op the moment this flag flips.
  private tornDown = false;

  constructor(pubSubToken: string, webSocketUrl: string, accountId: number, userId: number) {
    const connectActionCable = ActionCable.createConsumer(webSocketUrl);
    this.consumer = connectActionCable;
    // Guard the connection BEFORE anything can drive or capture it: the
    // channel setup below runs subscriptions.create → ensureActiveConnection
    // → connection.open(), and the lib schedules its delayed opens from these
    // very function references.
    this.installTeardownGuards();

    const channel = cable.setChannel(
      channelName,
      connectActionCable.subscriptions.create(
        {
          channel: channelName,
          pubsub_token: pubSubToken,
          account_id: accountId,
          user_id: userId,
        },
        {
          updatePresence(): void {
            this.perform('update_presence');
          },
        },
      ),
    );
    this.subscription = channel;

    channel.on('received', this.onReceived);
    channel.on('connected', this.handleConnected);
    // The lib's Subscription emits 'disconnected' when the websocket closes
    // (Connection notifies all subscriptions of 'disconnected'); the legacy
    // 'disconnect' name never fires at the connection level.
    channel.on('disconnected', this.handleDisconnected);

    this.events = {};
    this.accountId = accountId;

    this.presenceInterval = setInterval(() => {
      this.reconnectIfDisconnected();
      cable.channel(channelName).perform('update_presence');
    }, PRESENCE_INTERVAL);
  }

  // Stops the presence heartbeat without tearing the socket down; called when the
  // app is backgrounded so an idle connection stops generating server traffic.
  pausePresence = (): void => {
    if (this.presenceInterval) {
      clearInterval(this.presenceInterval);
      this.presenceInterval = null;
    }
  };

  // Restores the heartbeat when the app returns to the foreground; the socket
  // itself reconnects through the consumer's own retry logic.
  resumePresence = (): void => {
    if (this.tornDown) {
      // Nothing to resume for a deliberately torn-down connector; the facade
      // drops its reference on disconnect, this is just belt-and-braces.
      return;
    }
    this.pausePresence();
    this.presenceInterval = setInterval(() => {
      this.reconnectIfDisconnected();
      cable.channel(channelName).perform('update_presence');
    }, PRESENCE_INTERVAL);
  };

  // Detaches the channel event handlers so nothing fired by a dying or
  // resurrected socket can reach this instance after teardown.
  private detachChannelHandlers = (): void => {
    if (!this.subscription) {
      return;
    }
    this.subscription.removeListener?.('received', this.onReceived);
    this.subscription.removeListener?.('connected', this.handleConnected);
    this.subscription.removeListener?.('disconnected', this.handleDisconnected);
  };

  // Wraps connection.open/reopen with a tornDown guard — once per function
  // reference, at adoption time. This is what actually neutralizes the lib's
  // delayed opens: Connection#reopen schedules `setTimeout(@open, 500)`
  // capturing the connection.open reference at SCHEDULE time, and the
  // ConnectionMonitor keeps an untracked 200ms visibility timer that resolves
  // connection.reopen() later. Swapping the properties during disconnect()
  // cannot reach a timer that already holds the pre-swap reference — it would
  // still invoke the original open and resurrect the socket. A wrapper
  // installed here IS the reference those timers capture, and it checks
  // tornDown when it fires: the moment disconnect() flips the flag, every
  // scheduled open becomes a no-op.
  private installTeardownGuards = (): void => {
    const connection = this.consumer?.connection;
    if (!connection) {
      return;
    }
    if (typeof connection.open === 'function' && !guardedConnectionFns.has(connection.open)) {
      const originalOpen = connection.open.bind(connection);
      const guardedOpen = (): boolean => {
        if (this.tornDown) {
          return false;
        }
        return originalOpen();
      };
      guardedConnectionFns.add(guardedOpen);
      connection.open = guardedOpen;
    }
    if (typeof connection.reopen === 'function' && !guardedConnectionFns.has(connection.reopen)) {
      const originalReopen = connection.reopen.bind(connection);
      const guardedReopen = (): void => {
        if (this.tornDown) {
          return;
        }
        originalReopen();
      };
      guardedConnectionFns.add(guardedReopen);
      connection.reopen = guardedReopen;
    }
  };

  disconnect = (): void => {
    this.pausePresence();
    this.tornDown = true;
    this.connected = false;

    // The lib's ConnectionMonitor listens to AppState and, when the app turns
    // active, schedules an UNTRACKED 200ms delayed connection.reopen(). A
    // disconnect() racing that window used to leave the timer armed: it
    // re-opened the socket after teardown, the revived consumer reconnected
    // forever, and the channel's connected event reset tornDown and dispatched
    // into the logged-out store. Make teardown deterministic:
    // 1. Detach channel handlers first, so nothing dispatched during the close
    //    sequence (or later) reaches this instance.
    this.detachChannelHandlers();
    // 2. Stop the monitor and remove its AppState listener so no further
    //    visibility timers are scheduled.
    const connection = this.consumer?.connection;
    if (connection?.monitor) {
      connection.monitor.appStateEventListener?.remove?.();
      connection.monitor.stop?.();
    }
    // 3. Close the socket.
    if (this.consumer) {
      this.consumer.disconnect();
    }
    // 4. Belt-and-braces on top of the stable guards installed at adoption
    //    time: every delayed open the lib already scheduled captured one of
    //    those guarded wrappers (which now no-op on tornDown), and direct
    //    calls on this connection instance additionally hit these bare no-ops.
    if (connection) {
      connection.reopen = () => {};
      connection.open = () => {};
    }
  };

  /**
   * Re-arms the websocket after an outage. `reopen()` is safe on every socket
   * state: an active socket is closed and reopened after the reopen delay, and
   * a dead one goes straight back to `open()`.
   */
  reconnectIfDisconnected = (): void => {
    if (this.connected || this.tornDown || !this.consumer) {
      return;
    }
    try {
      this.consumer.connection.reopen();
    } catch {
      // The underlying socket was already torn down; the next heartbeat or
      // foreground transition retries.
    }
  };

  protected isAValidEvent = (data: unknown): boolean => {
    const { account_id } = data as { account_id: number };
    return this.accountId === account_id;
  };

  private onReceived = ({ event, data }: ActionCableEvent = { event: '', data: null }): void => {
    // A torn-down connector (logout, re-init) must not dispatch stale events
    // into the reset store, even if a timer resurrects the socket before the
    // handlers are detached.
    if (this.tornDown) {
      return;
    }
    if (this.isAValidEvent(data)) {
      if (this.events[event] && typeof this.events[event] === 'function') {
        this.events[event](data);
      }
    }
  };

  protected handleConnected = (): void => {
    // The lib's visibility timer can re-open the socket after disconnect();
    // a connector torn down deliberately must never come back to life (this
    // used to reset tornDown and dispatch into the logged-out store).
    if (this.tornDown) {
      return;
    }
    this.connected = true;
    // Consumers reconcile state missed during an outage on the disconnected →
    // connected transition (see connectionSlice + ConversationScreen).
    store.dispatch(cableConnected());
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.log('Connected to ActionCable');
    }
  };

  protected handleDisconnected = (): void => {
    if (this.tornDown) {
      // Deliberate teardown: the store has already been reset, don't dispatch.
      return;
    }
    this.connected = false;
    store.dispatch(cableDisconnected());
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.log('Disconnected from ActionCable');
    }
  };
}

export default BaseActionCableConnector;
