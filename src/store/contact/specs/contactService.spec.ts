import { ContactService } from '../contactService';
import { apiService } from '@/services/APIService';

jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
}));

jest.mock('@/i18n', () => ({
  t: (key: string) => key,
}));

jest.mock('@/utils/toastUtils', () => ({
  showToast: jest.fn(),
}));

jest.mock('@/services/APIService', () => ({
  apiService: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('ContactService', () => {
  it('should get contact conversations', async () => {
    (apiService.get as jest.Mock).mockResolvedValueOnce({
      data: { payload: [] },
    });

    const result = await ContactService.getContactConversations({ contactId: 1 });
    expect(apiService.get).toHaveBeenCalledWith('contacts/1/conversations');
    expect(result).toEqual({ payload: [] });
  });
});
