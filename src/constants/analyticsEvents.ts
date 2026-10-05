export const CONVERSATION_EVENTS = Object.freeze({
  SENT_MESSAGE: 'Sent a message',
  INSERTED_A_CANNED_RESPONSE: 'Inserted a canned response',
  ASSIGNEE_CHANGED: 'Conversation assignee changed',
  TEAM_CHANGED: 'Conversation team changed',
  PRIORITY_CHANGED: 'Changed conversation priority',
});

export const ACCOUNT_EVENTS = Object.freeze({
  FORGOT_PASSWORD: 'Requested forgot password',
});

export const PROFILE_EVENTS = Object.freeze({
  TOGGLE_AVAILABILITY_STATUS: 'Changed availability status',
});
