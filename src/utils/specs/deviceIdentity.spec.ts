import { getOrCreateDeviceId } from '../deviceIdentity';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
}));

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(),
}));

const mockGetItem = SecureStore.getItemAsync as jest.Mock;
const mockSetItem = SecureStore.setItemAsync as jest.Mock;
const mockUuid = Crypto.randomUUID as jest.Mock;

describe('getOrCreateDeviceId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('generates a UUID once and persists it', async () => {
    mockGetItem.mockResolvedValueOnce(null);
    mockUuid.mockReturnValueOnce('uuid-1');
    mockSetItem.mockResolvedValueOnce(undefined);

    await expect(getOrCreateDeviceId()).resolves.toBe('uuid-1');
    expect(mockSetItem).toHaveBeenCalledWith('unifiedpush-device-id', 'uuid-1');
    expect(mockUuid).toHaveBeenCalledTimes(1);
  });

  it('reuses the persisted identifier on later calls', async () => {
    mockGetItem.mockResolvedValue('existing-id');

    await expect(getOrCreateDeviceId()).resolves.toBe('existing-id');
    expect(mockUuid).not.toHaveBeenCalled();
    expect(mockSetItem).not.toHaveBeenCalled();
  });

  it('generates a fresh identifier when storage was cleared (reinstall)', async () => {
    let stored: string | null = null;
    mockGetItem.mockImplementation(async () => stored);
    mockSetItem.mockImplementation(async (_key: string, value: string) => {
      stored = value;
    });
    mockUuid
      .mockReturnValueOnce('uuid-before-reinstall')
      .mockReturnValueOnce('uuid-after-reinstall');

    await expect(getOrCreateDeviceId()).resolves.toBe('uuid-before-reinstall');
    stored = null; // reinstall / app-data clear wipes SecureStore contents
    await expect(getOrCreateDeviceId()).resolves.toBe('uuid-after-reinstall');
    expect(mockUuid).toHaveBeenCalledTimes(2);
  });
});
