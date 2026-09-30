/**
 * Action Cable lifecycle: connect, reconnect-on-init (account switch),
 * disconnect (logout), duplicate-subscription prevention and presence
 * pause/resume. The @kesha-antonov/react-native-action-cable module is mocked;
 * the lib's own Cable.setChannel replaces same-name channels, so the contract
 * under test is our wrapper's connector lifecycle.
 */
jest.mock('@kesha-antonov/react-native-action-cable', () => {
  const consumers: { disconnect: jest.Mock; subscriptions: { create: jest.Mock } }[] = [];
  const channels: Record<string, unknown> = {};
  const perform = jest.fn();

  const ActionCable = {
    createConsumer: jest.fn(() => {
      const consumer = {
        subscriptions: { create: jest.fn(() => ({ on: jest.fn(), perform })) },
        disconnect: jest.fn(),
      };
      consumers.push(consumer);
      return consumer;
    }),
  };

  const Cable = jest.fn().mockImplementation(() => ({
    channels,
    setChannel: jest.fn((name: string, channel: unknown) => {
      channels[name] = channel;
      return channel;
    }),
    channel: jest.fn((name: string) => channels[name]),
  }));

  return { ActionCable, Cable, __consumers: consumers, __channels: channels };
});

// The connector dispatches into the Redux store on events; keep the store out
// of this test by asserting lifecycle behavior only (no events dispatched).
// eslint-disable-next-line import/first
jest.mock('@/store', () => ({ store: { dispatch: jest.fn(), getState: jest.fn(() => ({})) } }));

// eslint-disable-next-line import/first
import * as cableModule from '@kesha-antonov/react-native-action-cable';
// eslint-disable-next-line import/first
import actionCableConnector from '../actionCable';

const mocked = cableModule as unknown as {
  __consumers: { disconnect: jest.Mock; subscriptions: { create: jest.Mock } }[];
  __channels: Record<string, unknown>;
};

const config = {
  pubSubToken: 'token-1',
  webSocketUrl: 'wss://chat.albokl.com/cable',
  accountId: 1,
  userId: 11,
};

describe('Action Cable lifecycle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mocked.__consumers.length = 0;
    actionCableConnector.disconnect();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('connects: creates a consumer and subscribes the RoomChannel', () => {
    actionCableConnector.init(config);

    expect(mocked.__consumers).toHaveLength(1);
    expect(mocked.__consumers[0].subscriptions.create).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'RoomChannel', pubsub_token: 'token-1' }),
      expect.anything(),
    );
  });

  it('re-initializing (account switch) disconnects the previous consumer exactly once', () => {
    actionCableConnector.init(config);
    actionCableConnector.init({ ...config, accountId: 2 });

    expect(mocked.__consumers[0].disconnect).toHaveBeenCalledTimes(1);
    expect(mocked.__consumers).toHaveLength(2);
  });

  it('logout (disconnect) closes the socket and stops the presence heartbeat', () => {
    actionCableConnector.init(config);
    expect(jest.getTimerCount()).toBe(1);

    actionCableConnector.disconnect();

    expect(mocked.__consumers[0].disconnect).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('disconnect is safe without a connection', () => {
    expect(() => actionCableConnector.disconnect()).not.toThrow();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('pausing presence stops the heartbeat without closing the socket', () => {
    actionCableConnector.init(config);

    actionCableConnector.pausePresence();

    expect(jest.getTimerCount()).toBe(0);
    expect(mocked.__consumers[0].disconnect).not.toHaveBeenCalled();
  });

  it('resuming presence restarts the heartbeat on the same connection', () => {
    actionCableConnector.init(config);
    actionCableConnector.pausePresence();
    actionCableConnector.resumePresence();

    expect(jest.getTimerCount()).toBe(1);
    expect(mocked.__consumers).toHaveLength(1);
    expect(mocked.__consumers[0].disconnect).not.toHaveBeenCalled();
  });
});
