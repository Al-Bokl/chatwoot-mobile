import { combineReducers } from 'redux';

import authSlice from '@/store/auth/authSlice';
import settingsSlice from '@/store/settings/settingsSlice';
import connectionSlice from '@/store/connection/connectionSlice';
import conversationFilterSlice from '@/store/conversation/conversationFilterSlice';
import conversationSelectedSlice from '@/store/conversation/conversationSelectedSlice';
import conversationHeaderSlice from '@/store/conversation/conversationHeaderSlice';
import conversationSlice from '@/store/conversation/conversationSlice';
import inboxSlice from '@/store/inbox/inboxSlice';
import contactSlice from '@/store/contact/contactSlice';
import assignableAgentSlice from '@/store/assignable-agent/assignableAgentSlice';
import conversationTypingSlice from '@/store/conversation/conversationTypingSlice';
import sendMessageSlice from '@/store/conversation/sendMessageSlice';
import audioPlayerSlice from '@/store/conversation/audioPlayerSlice';
import customAttributeSlice from '@/store/custom-attribute/customAttributeSlice';
import localRecordedAudioCacheSlice from '@/store/conversation/localRecordedAudioCacheSlice';

import cannedResponseSlice from '@/store/canned-response/cannedResponseSlice';
import searchSlice from '@/store/search/searchSlice';
import copilotSlice from '@/store/copilot/copilotSlice';

export const appReducer = combineReducers({
  auth: authSlice,
  settings: settingsSlice,
  connection: connectionSlice,
  conversationFilter: conversationFilterSlice,
  selectedConversation: conversationSelectedSlice,
  conversationHeader: conversationHeaderSlice,
  conversations: conversationSlice,
  contacts: contactSlice,
  inboxes: inboxSlice,
  assignableAgents: assignableAgentSlice,
  conversationTyping: conversationTypingSlice,
  sendMessage: sendMessageSlice,
  audioPlayer: audioPlayerSlice,
  customAttributes: customAttributeSlice,
  cannedResponses: cannedResponseSlice,
  localRecordedAudioCache: localRecordedAudioCacheSlice,
  search: searchSlice,
  copilot: copilotSlice,
});
