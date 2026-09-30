import { Agent, Label, Team } from '@/types';

import i18n from '@/i18n';

export const MACRO_ACTION_TYPES = [
  {
    key: 'assign_team',
    labelKey: 'MACRO.ACTIONS.ASSIGN_TEAM',
    inputType: 'search_select',
  },
  {
    key: 'assign_agent',
    labelKey: 'MACRO.ACTIONS.ASSIGN_AGENT',
    inputType: 'search_select',
  },
  {
    key: 'add_label',
    labelKey: 'MACRO.ACTIONS.ADD_LABEL',
    inputType: 'multi_select',
  },
  {
    key: 'remove_label',
    labelKey: 'MACRO.ACTIONS.REMOVE_LABEL',
    inputType: 'multi_select',
  },
  {
    key: 'remove_assigned_team',
    labelKey: 'MACRO.ACTIONS.REMOVE_ASSIGNED_TEAM',
    inputType: null,
  },
  {
    key: 'send_email_transcript',
    labelKey: 'MACRO.ACTIONS.SEND_EMAIL_TRANSCRIPT',
    inputType: 'email',
  },
  {
    key: 'mute_conversation',
    labelKey: 'MACRO.ACTIONS.MUTE_CONVERSATION',
    inputType: null,
  },
  {
    key: 'snooze_conversation',
    labelKey: 'MACRO.ACTIONS.SNOOZE_CONVERSATION',
    inputType: null,
  },
  {
    key: 'resolve_conversation',
    labelKey: 'MACRO.ACTIONS.RESOLVE_CONVERSATION',
    inputType: null,
  },
  {
    key: 'send_attachment',
    labelKey: 'MACRO.ACTIONS.SEND_ATTACHMENT',
    inputType: 'attachment',
  },
  {
    key: 'send_message',
    labelKey: 'MACRO.ACTIONS.SEND_MESSAGE',
    inputType: 'textarea',
  },
  {
    key: 'add_private_note',
    labelKey: 'MACRO.ACTIONS.ADD_PRIVATE_NOTE',
    inputType: 'textarea',
  },
  {
    key: 'change_priority',
    labelKey: 'MACRO.ACTIONS.CHANGE_PRIORITY',
    inputType: 'search_select',
  },
];

type File = {
  id: number;
  blob_id: number;
  filename: string;
};

export const emptyMacro = {
  name: '',
  actions: [
    {
      action_name: 'assign_team',
      action_params: [],
    },
  ],
  visibility: 'global',
};

export const resolveActionName = (key: string) => {
  const action = MACRO_ACTION_TYPES.find(i => i.key === key);
  return action ? i18n.t(action.labelKey) : '';
};

export const resolveTeamIds = (teams: Team[], ids: number[]) => {
  return ids
    .map(id => {
      const team = teams.find(i => i.id === id);
      return team ? team.name : '';
    })
    .join(', ');
};

export const resolveLabels = (labels: Label[], ids: string[]) => {
  return ids
    .map(id => {
      const label = labels.find(i => i.title === id);
      return label ? label.title : '';
    })
    .join(', ');
};

export const resolveAgents = (agents: Agent[], ids: number[]) => {
  return ids
    .map(id => {
      const agent = agents.find(i => i.id === id);
      return agent ? agent.name : '';
    })
    .join(', ');
};

export const getFileName = (id: number, actionType: string, files: File[]) => {
  if (!id || !files) return '';
  if (actionType === 'send_attachment') {
    const file = files.find(item => item.blob_id === id);
    if (file) return file.filename.toString();
  }
  return '';
};
