import { apiService } from '@/services/APIService';
import type { PrimaryActorType } from '@/types/Notification';

/**
 * The only notification-store survivor after the Inbox page was removed: when a
 * conversation is opened from a push deep link (ChatScreen receives
 * primaryActorId/primaryActorType), the matching server-side notification must
 * be marked read so read-state stays accurate for the web app and digests.
 * The notifications list cache itself lived in the removed page's Redux slices.
 */
export interface MarkAsReadPayload {
  primaryActorId: number;
  primaryActorType: PrimaryActorType;
}

export class NotificationService {
  static async markAsRead(payload: MarkAsReadPayload): Promise<void> {
    await apiService.post(`notifications/read_all`, {
      primary_actor_id: payload.primaryActorId,
      primary_actor_type: payload.primaryActorType,
    });
  }
}
