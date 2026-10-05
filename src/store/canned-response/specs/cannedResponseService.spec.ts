import { CannedResponseService } from '../cannedResponseService';
import { apiService } from '@/services/APIService';
import type { CannedResponse } from '@/types';

jest.mock('@/services/APIService', () => ({
  apiService: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

const cannedResponse = {
  id: 1,
  short_code: '%reply',
  content: 'Hello',
} as unknown as CannedResponse;
const transformedResponse = { id: 1, shortCode: '%reply', content: 'Hello' };

describe('CannedResponseService.index', () => {
  it('fetches all canned responses when no search key is given', async () => {
    (apiService.get as jest.Mock).mockResolvedValueOnce({ data: [cannedResponse] });

    const result = await CannedResponseService.index('');

    // The interceptor prefixes the account-scoped base URL, so the path must
    // stay bare and the (empty) search must not appear as a query string.
    expect(apiService.get).toHaveBeenCalledWith('canned_responses', { params: undefined });
    expect(result).toEqual({ payload: [transformedResponse] });
  });

  it('passes the search key through axios params so it is URL-encoded', async () => {
    (apiService.get as jest.Mock).mockResolvedValueOnce({ data: [cannedResponse] });

    await CannedResponseService.index('hello & welcome=100%');

    // Regression (H17 audit): the term used to be interpolated into the URL
    // (`canned_responses?search=${searchKey}`), so `&` split the query and
    // `%` formed bogus escapes. params keeps encoding in axios's hands.
    expect(apiService.get).toHaveBeenCalledWith('canned_responses', {
      params: { search: 'hello & welcome=100%' },
    });
  });
});
