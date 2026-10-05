// Regression tests for the websocket self-heal: after an outage the consumer's
// own ConnectionMonitor retry loop can stall (observed on-device), so the
// presence heartbeat re-arms the socket via reconnectIfDisconnected(). The
// cable package is mocked because the ESM-only build cannot be parsed by jest.
// The mock models the parts of the real lib this connector relies on: the
// channel EventEmitter surface (on/removeListener) and the monitor's AppState
// visibility handler that schedules an untracked 200ms delayed reopen.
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
  subscriptions: { create: jest.fn(() => ({})) },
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

  beforeEach(() => {
    jest.clearAllMocks();
    // disconnect() replaces connection.reopen/open with no-ops on the shared
    // mock; restore real spies so every test starts from a live connection.
    mockConnection.reopen = jest.fn();
    mockConnection.open = jest.fn();
    mockConnection.disconnect = jest.fn();
    jest.useFakeTimers();
    connector = new BaseActionCableConnector('token', 'ws://test/cable', 1, 1);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reopens the socket on the presence heartbeat after a disconnect', () => {
    emitChannelEvent('connected');
    expect(mockConnection.reopen).not.toHaveBeenCalled();

    emitChannelEvent('disconnected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(mockConnection.reopen).toHaveBeenCalledTimes(1);
  });

  it('keeps retrying on every heartbeat while the outage lasts', () => {
    emitChannelEvent('disconnected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(mockConnection.reopen).toHaveBeenCalledTimes(3);
  });

  it('stops reopening once the connection is restored', () => {
    emitChannelEvent('disconnected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    expect(mockConnection.reopen).toHaveBeenCalledTimes(1);

    emitChannelEvent('connected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(mockConnection.reopen).toHaveBeenCalledTimes(1);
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
    expect(mockConnection.reopen).not.toHaveBeenCalled();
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
});
