// Jest manual mock for the expo-unified-push native module (auto-applied for
// node_modules packages). The real module requires a native runtime; tests use
// this inert stub. `__emitPushEvent` lets specs drive the event listener.
const listeners = new Set();

const expoUnifiedPush = {
  getDistributors: () => [],
  getSavedDistributor: () => null,
  saveDistributor: () => undefined,
  registerDevice: () => Promise.resolve(),
  unregisterDevice: () => undefined,
};

module.exports = {
  __esModule: true,
  default: expoUnifiedPush,
  ExpoUnifiedPushModule: expoUnifiedPush,
  requestPermissions: () => Promise.resolve('granted'),
  checkPermissions: () => Promise.resolve(true),
  showLocalNotification: () => Promise.resolve(),
  subscribeDistributorMessages: listener => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  __emitPushEvent: event => {
    listeners.forEach(listener => listener(event));
  },
};
