// Regression tests for the websocket self-heal: after an outage the consumer's
// own ConnectionMonitor retry loop can stall (observed on-device), so the
// presence heartbeat re-arms the socket via reconnectIfDisconnected(). The
// cable package is mocked because the ESM-only build cannot be parsed by jest.
// The mock models the parts of the real lib this connector relies on: the
// channel EventEmitter surface (on/removeListener), the monitor's AppState
// visibility handler that schedules an untracked 200ms delayed reopen, and
// Subscriptions.add() driving ensureActiveConnection → connection.open() while
// the connector constructor is adopting the consumer.
import { store } from '@/store';
import BaseActionCableConnector, { PRESENCE_INTERVAL } from '@/utils/baseActionCableConnector';

jest.mock('@kesha-antonov/react-native-action-cable', () => ({
  ActionCable: {
    createConsumer: jest.fn(() => mockConsumer),
  },
  Cable: jest.fn().mockImplementation(() => ({
    setChannel: jest.fn(() => ({
      on: mockChannelOn,
      removeListener: mockChannelRemoveListener,
      perform: jest.fn(),
    })),
    channel: jest.fn(() => ({ perform: mockChannelPerform })),
  })),
}));

jest.mock('@/store', () => ({
  store: { dispatch: jest.fn() },
}));

const mockMonitor = {
  appStateEventListener: { remove: jest.fn() },
  stop: jest.fn(),
  // Mirrors the real ConnectionMonitor.visibilityDidChange: when the app turns
  // active it schedules an UNTRACKED 200ms delayed connection.reopen().
  visibilityDidChange: jest.fn(() => {
    setTimeout(() => {
      mockConnection.reopen();
    }, 200);
  }),
};
const mockConnection = {
  monitor: mockMonitor,
  reopen: jest.fn(),
  open: jest.fn(),
  disconnect: jest.fn(),
  isActive: jest.fn(() => false),
};
const mockConsumer = {
  connection: mockConnection,
  subscriptions: {
    create: jest.fn(() => {
      // The real Subscriptions.add() calls consumer.ensureActiveConnection()
      // as soon as the first channel is created, i.e. DURING the connector's
      // constructor — the teardown guards must already be installed.
      mockConsumer.connect();
      return {};
    }),
  },
  connect: jest.fn(() => mockConnection.open()),
  disconnect: jest.fn(),
};
const mockChannelPerform = jest.fn();
const channelHandlers: Record<string, (payload?: unknown) => void> = {};
const mockChannelOn = jest.fn((event: string, handler: (payload?: unknown) => void) => {
  channelHandlers[event] = handler;
});
const mockChannelRemoveListener = jest.fn((event: string, handler: (payload?: unknown) => void) => {
  if (channelHandlers[event] === handler) {
    delete channelHandlers[event];
  }
});

const emitChannelEvent = (event: string, payload?: unknown) => channelHandlers[event]?.(payload);

const dispatchedTypes = () =>
  (store.dispatch as jest.Mock).mock.calls.map(([action]) => (action as { type: string }).type);

describe('BaseActionCableConnector reconnect self-heal', () => {
  let connector: BaseActionCableConnector;
  // The connector wraps whatever functions are installed as
  // connection.open/reopen when it adopts the consumer; these raw spies model
  // the underlying socket operations and stay observable while the installed
  // teardown guards shadow the connection properties.
  let rawOpen: jest.Mock;
  let rawReopen: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    rawOpen = jest.fn();
    rawReopen = jest.fn();
    mockConnection.open = rawOpen;
    mockConnection.reopen = rawReopen;
    mockConnection.disconnect = jest.fn();
    jest.useFakeTimers();
    connector = new BaseActionCableConnector('token', 'ws://test/cable', 1, 1);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reopens the socket on the presence heartbeat after a disconnect', () => {
    emitChannelEvent('connected');
    expect(rawReopen).not.toHaveBeenCalled();

    emitChannelEvent('disconnected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(rawReopen).toHaveBeenCalledTimes(1);
  });

  it('keeps retrying on every heartbeat while the outage lasts', () => {
    emitChannelEvent('disconnected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(rawReopen).toHaveBeenCalledTimes(3);
  });

  it('stops reopening once the connection is restored', () => {
    emitChannelEvent('disconnected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    expect(rawReopen).toHaveBeenCalledTimes(1);

    emitChannelEvent('connected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(rawReopen).toHaveBeenCalledTimes(1);
  });

  it('never re-arms a deliberately disconnected (logged-out) consumer', () => {
    emitChannelEvent('connected');
    const liveReopen = mockConnection.reopen;

    connector.disconnect();

    // The reopen/open paths are neutralized on teardown (replaced with no-ops),
    // so no lib timer can resurrect the consumer...
    expect(mockConnection.reopen).not.toBe(liveReopen);
    // ...and the presence heartbeat is gone: time can pass without any re-arm.
    jest.advanceTimersByTime(PRESENCE_INTERVAL * 3);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('still sends the presence heartbeat over a healthy connection', () => {
    emitChannelEvent('connected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(mockChannelPerform).toHaveBeenCalledWith('update_presence');
    expect(rawReopen).not.toHaveBeenCalled();
  });

  it('listens for the lib-level disconnected event (not the never-emitted disconnect)', () => {
    emitChannelEvent('disconnected');

    expect(dispatchedTypes()).toContain('connection/cableDisconnected');
  });

  describe('disconnect during the monitor visibility window', () => {
    it('neutralizes the pending visibility timer and stays torn down when it fires', () => {
      emitChannelEvent('connected');
      // App turns active: the lib's monitor schedules the 200ms reopen — the
      // "visibility window" a logout can race. (The presence interval from the
      // constructor is the other running timer.)
      mockMonitor.visibilityDidChange();
      expect(jest.getTimerCount()).toBe(2);
      const reopenSpy = mockConnection.reopen;

      connector.disconnect();

      // Teardown removes the monitor's AppState listener and stops it, so no
      // NEW visibility timers can be scheduled after logout.
      expect(mockMonitor.appStateEventListener.remove).toHaveBeenCalledTimes(1);
      expect(mockMonitor.stop).toHaveBeenCalledTimes(1);
      // The reopen/open path is neutralized (the pending lib timer now calls a
      // no-op), so no code path can resurrect this consumer.
      expect(mockConnection.reopen).not.toBe(reopenSpy);
      expect(mockConsumer.disconnect).toHaveBeenCalledTimes(1);

      // The already-scheduled timer fires anyway (the lib cannot be told about
      // it): the no-op reopen swallows it, and a subsequent channel 'connected'
      // (what the real lib would emit after a resurrected socket) is ignored:
      // no store dispatch and no heartbeat re-arm for the rest of the session.
      jest.advanceTimersByTime(200);
      emitChannelEvent('connected');
      jest.advanceTimersByTime(PRESENCE_INTERVAL * 3);

      expect(dispatchedTypes().filter(type => type === 'connection/cableConnected')).toHaveLength(
        1, // only the pre-teardown connect
      );
      expect(dispatchedTypes()).not.toContain('connection/cableDisconnected');
    });

    it('does not dispatch events from a resurrected socket after teardown', () => {
      emitChannelEvent('connected');
      connector.disconnect();
      (store.dispatch as jest.Mock).mockClear();

      // Handlers are detached on teardown; re-attach them to prove the
      // tornDown guards are defense in depth if detachment ever fails.
      const internal = connector as unknown as Record<string, (payload?: unknown) => void>;
      channelHandlers.connected = internal.handleConnected;
      channelHandlers.disconnected = internal.handleDisconnected;
      channelHandlers.received = internal.onReceived;

      emitChannelEvent('connected');
      emitChannelEvent('disconnected');
      emitChannelEvent('received', { event: 'message.created', data: { account_id: 1 } });

      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });

  describe('stable teardown guards on the lib connection', () => {
    it('never re-opens the socket from a reopen window the disconnect landed in (regression)', () => {
      emitChannelEvent('connected');
      // Two lib windows a logout can land in:
      // 1. the monitor's untracked 200ms visibility reopen;
      mockMonitor.visibilityDidChange();
      // 2. the 500ms delayed open Connection#reopen defers via
      //    `setTimeout(@open, 500)` — the connection.open reference is
      //    captured at SCHEDULE time, i.e. BEFORE disconnect() runs. Model
      //    that capture with the pre-teardown reference (the guard wrapper):
      const capturedOpen = mockConnection.open;
      setTimeout(() => {
        capturedOpen();
      }, 500);

      connector.disconnect();

      // Advance past every window, then let arbitrary time pass.
      jest.advanceTimersByTime(200);
      jest.advanceTimersByTime(500);
      jest.advanceTimersByTime(PRESENCE_INTERVAL * 3);

      // No zombie socket: the underlying open ran exactly once (at
      // construction) and never again.
      expect(rawOpen).toHaveBeenCalledTimes(1);
      expect(rawReopen).not.toHaveBeenCalled();
      expect(mockConsumer.connect).toHaveBeenCalledTimes(1);
      // Nothing stays armed and nothing re-registers: no timers left, no
      // channel handlers, and no dispatch beyond the pre-teardown connect.
      expect(jest.getTimerCount()).toBe(0);
      expect(Object.keys(channelHandlers)).toEqual([]);
      expect(dispatchedTypes()).toEqual(['connection/cableConnected']);
    });

    it('the installed guards refuse directly-invoked open/reopen after teardown', () => {
      const guardOpen = mockConnection.open;
      const guardReopen = mockConnection.reopen;
      // Adoption wrapped the raw functions with tornDown guards.
      expect(guardOpen).not.toBe(rawOpen);
      expect(guardReopen).not.toBe(rawReopen);

      connector.disconnect();

      // Callers holding pre-teardown references (exactly what the lib's
      // scheduled timers do) hit the guards, not the socket.
      expect(guardOpen()).toBe(false);
      expect(guardReopen()).toBeUndefined();
      expect(rawOpen).toHaveBeenCalledTimes(1); // construction-time open only
      expect(rawReopen).not.toHaveBeenCalled();
    });

    it('a connector re-initialized after disconnect works again (guards are per connection)', () => {
      // Retire the beforeEach instance so its heartbeat cannot interfere.
      connector.disconnect();
      (store.dispatch as jest.Mock).mockClear();

      // A first session is torn down; hold its guard and raw socket reference.
      const oldRawReopen = jest.fn();
      mockConnection.open = jest.fn();
      mockConnection.reopen = oldRawReopen;
      connector = new BaseActionCableConnector('token', 'ws://test/cable', 1, 1);
      const oldGuardReopen = mockConnection.reopen;
      expect(oldGuardReopen).not.toBe(oldRawReopen);

      connector.disconnect();

      // init() builds a new connector on a brand-new Connection; the mock is
      // shared, so model the fresh connection by resetting the raw functions.
      const newRawOpen = jest.fn();
      const newRawReopen = jest.fn();
      mockConnection.open = newRawOpen;
      mockConnection.reopen = newRawReopen;
      connector = new BaseActionCableConnector('token', 'ws://test/cable', 1, 1);

      // The new session's open path passes straight through while it is live.
      connector.reconnectIfDisconnected();
      expect(newRawReopen).toHaveBeenCalledTimes(1);
      expect(newRawOpen).toHaveBeenCalledTimes(1); // construction-time open
      // The retired session's guard stays inert after the re-init.
      oldGuardReopen();
      expect(oldRawReopen).not.toHaveBeenCalled();

      // Events flow into the store for the new session.
      emitChannelEvent('connected');
      expect(dispatchedTypes()).toContain('connection/cableConnected');

      // And the heartbeat self-heal still re-arms the new socket after an
      // outage.
      emitChannelEvent('disconnected');
      jest.advanceTimersByTime(PRESENCE_INTERVAL);
      expect(newRawReopen).toHaveBeenCalledTimes(2);
    });
  });
});
