import { apiService } from '@/services/APIService';
import type { ContactConversationAPIResponse, ContactConversationPayload } from './contactTypes';
import { transformConversation } from '@/utils/camelCaseKeys';

export class ContactService {
  static async getContactConversations(
    payload: ContactConversationPayload,
  ): Promise<ContactConversationAPIResponse> {
    const { contactId } = payload;
    const response = await apiService.get<ContactConversationAPIResponse>(
      `contacts/${contactId}/conversations`,
    );
    const transformedResponse = response.data.payload.map(transformConversation);
    return {
      payload: transformedResponse,
    };
  }
}
