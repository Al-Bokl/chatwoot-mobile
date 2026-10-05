// Regression tests for the H15 audit fix: the axios instance was created
// without a timeout, so a hung request stayed pending forever (a send stuck
// in "progress", ChatScreen spinning). The interceptor now assigns a bounded
// default and a longer cap for multipart uploads. The instance's adapter is
// replaced with a spy so the FINAL resolved config (post-interceptor, the one
// the adapter would receive) can be asserted.
import { apiService } from '@/services/APIService';

jest.mock('@/store/storeAccessor', () => ({
  getStore: () => ({
    getState: () => ({
      settings: { installationUrl: 'https://chatwoot.test' },
      auth: { user: { account_id: 1 }, headers: null },
    }),
    dispatch: jest.fn(),
  }),
}));

jest.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));

jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));

const adapter = jest.fn(async (config: unknown) => ({
  data: {},
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
}));

// `api` is a private class field; the spec only uses it to install the
// transport spy, not to reach the logic under test.
const api = (apiService as unknown as { api: { defaults: { adapter: unknown } } }).api;

describe('APIService timeouts (H15)', () => {
  beforeAll(() => {
    api.defaults.adapter = adapter;
  });

  beforeEach(() => {
    adapter.mockClear();
  });

  it('applies the default timeout to regular requests', async () => {
    await apiService.get('profile');

    expect(adapter).toHaveBeenCalledTimes(1);
    expect(adapter.mock.calls[0][0]).toMatchObject({ timeout: 20000 });
  });

  it('applies the extended timeout to a FormData (multipart) upload', async () => {
    const formData = new FormData();
    formData.append('file', 'content');

    await apiService.post('conversations/1/messages', formData);

    expect(adapter.mock.calls[0][0]).toMatchObject({ timeout: 120000 });
  });

  it('applies the extended timeout when the multipart content-type is set explicitly', async () => {
    // The sendMessage Android path sends a plain object with a multipart
    // content-type header instead of a FormData instance.
    await apiService.post(
      'conversations/1/messages',
      { content: 'hello' },
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );

    expect(adapter.mock.calls[0][0]).toMatchObject({ timeout: 120000 });
  });

  it('respects a caller-provided timeout instead of the defaults', async () => {
    await apiService.get('profile', { timeout: 5000 });

    expect(adapter.mock.calls[0][0]).toMatchObject({ timeout: 5000 });
  });
});
