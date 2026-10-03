import { ActionCable, Cable } from '@kesha-antonov/react-native-action-cable';

import { cableConnected, cableDisconnected } from '@/store/connection/connectionSlice';
import { store } from '@/store';

const cable = new Cable({});
const channelName = 'RoomChannel';
const PRESENCE_INTERVAL = 20000;

export interface ActionCableEvent<T = unknown> {
  event: string;
  data: T;
}

class BaseActionCableConnector {
  protected events: { [key: string]: (data: unknown) => void };
  protected accountId: number;
  private consumer: ReturnType<typeof ActionCable.createConsumer>;
  private presenceInterval: ReturnType<typeof setInterval> | null;

  constructor(pubSubToken: string, webSocketUrl: string, accountId: number, userId: number) {
    const connectActionCable = ActionCable.createConsumer(webSocketUrl);
    this.consumer = connectActionCable;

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

    channel.on('received', this.onReceived);
    channel.on('connected', this.handleConnected);
    channel.on('disconnect', this.handleDisconnected);

    this.events = {};
    this.accountId = accountId;

    this.presenceInterval = setInterval(() => {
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
    this.pausePresence();
    this.presenceInterval = setInterval(() => {
      cable.channel(channelName).perform('update_presence');
    }, PRESENCE_INTERVAL);
  };

  disconnect = (): void => {
    this.pausePresence();
    if (this.consumer) {
      this.consumer.disconnect();
    }
  };

  protected isAValidEvent = (data: unknown): boolean => {
    const { account_id } = data as { account_id: number };
    return this.accountId === account_id;
  };

  private onReceived = ({ event, data }: ActionCableEvent = { event: '', data: null }): void => {
    if (this.isAValidEvent(data)) {
      if (this.events[event] && typeof this.events[event] === 'function') {
        this.events[event](data);
      }
    }
  };

  protected handleConnected = (): void => {
    // Consumers reconcile state missed during an outage on the disconnected →
    // connected transition (see connectionSlice + ConversationScreen).
    store.dispatch(cableConnected());
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.log('Connected to ActionCable');
    }
  };

  protected handleDisconnected = (): void => {
    store.dispatch(cableDisconnected());
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.log('Disconnected from ActionCable');
    }
  };
}

export default BaseActionCableConnector;
