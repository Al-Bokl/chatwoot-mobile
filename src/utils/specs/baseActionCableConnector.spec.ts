// Regression tests for the websocket self-heal: after an outage the consumer's
// own ConnectionMonitor retry loop can stall (observed on-device), so the
// presence heartbeat re-arms the socket via reconnectIfDisconnected(). The
// cable package is mocked because the ESM-only build cannot be parsed by jest.
import BaseActionCableConnector, { PRESENCE_INTERVAL } from '@/utils/baseActionCableConnector';

jest.mock('@kesha-antonov/react-native-action-cable', () => ({
  ActionCable: {
    createConsumer: jest.fn(() => mockConsumer),
  },
  Cable: jest.fn().mockImplementation(() => ({
    setChannel: jest.fn(() => ({
      on: mockChannelOn,
      perform: jest.fn(),
    })),
    channel: jest.fn(() => ({ perform: mockChannelPerform })),
  })),
}));

jest.mock('@/store', () => ({
  store: { dispatch: jest.fn() },
}));

const mockConnection = {
  reopen: jest.fn(),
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

const emitChannelEvent = (event: string, payload?: unknown) => channelHandlers[event]?.(payload);

describe('BaseActionCableConnector reconnect self-heal', () => {
  let connector: BaseActionCableConnector;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    connector = new BaseActionCableConnector('token', 'ws://test/cable', 1, 1);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reopens the socket on the presence heartbeat after a disconnect', () => {
    emitChannelEvent('connected');
    expect(mockConnection.reopen).not.toHaveBeenCalled();

    emitChannelEvent('disconnect');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(mockConnection.reopen).toHaveBeenCalledTimes(1);
  });

  it('keeps retrying on every heartbeat while the outage lasts', () => {
    emitChannelEvent('disconnect');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(mockConnection.reopen).toHaveBeenCalledTimes(3);
  });

  it('stops reopening once the connection is restored', () => {
    emitChannelEvent('disconnect');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    expect(mockConnection.reopen).toHaveBeenCalledTimes(1);

    emitChannelEvent('connected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(mockConnection.reopen).toHaveBeenCalledTimes(1);
  });

  it('never re-arms a deliberately disconnected (logged-out) consumer', () => {
    emitChannelEvent('connected');
    connector.disconnect();

    jest.advanceTimersByTime(PRESENCE_INTERVAL * 3);

    expect(mockConnection.reopen).not.toHaveBeenCalled();
  });

  it('still sends the presence heartbeat over a healthy connection', () => {
    emitChannelEvent('connected');
    jest.advanceTimersByTime(PRESENCE_INTERVAL);

    expect(mockChannelPerform).toHaveBeenCalledWith('update_presence');
    expect(mockConnection.reopen).not.toHaveBeenCalled();
  });
});
