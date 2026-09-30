// In-memory expo-secure-store mock for Jest. Automatically applied for the
// node_modules package via the root __mocks__ directory.
const store = new Map();

module.exports = {
  getItemAsync: jest.fn(async key => (store.has(key) ? store.get(key) : null)),
  setItemAsync: jest.fn(async (key, value) => {
    store.set(key, value);
    return undefined;
  }),
  deleteItemAsync: jest.fn(async key => {
    store.delete(key);
    return undefined;
  }),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'whenUnlockedThisDeviceOnly',
  __reset: () => store.clear(),
};
