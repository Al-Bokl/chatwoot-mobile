import { apiService } from '@/services/APIService';
import type { CannedResponseResponse } from './cannedResponseTypes';
import { transformCannedResponse } from '@/utils/camelCaseKeys';
import { CannedResponse } from '@/types';

export class CannedResponseService {
  static async index(searchKey: string): Promise<CannedResponseResponse> {
    const response = await apiService.get<CannedResponse[]>('canned_responses', {
      // axios params (not string interpolation) so the search term is encoded:
      // a term with `&`, `#` or `%` used to break the query string or inject
      // extra params. Note: the interceptor prefixes the account-scoped base
      // URL, so the path must stay bare ('canned_responses', no leading '?').
      params: searchKey ? { search: searchKey } : undefined,
    });
    const cannedResponses = response.data.map(transformCannedResponse);
    return {
      payload: cannedResponses,
    };
  }
}
