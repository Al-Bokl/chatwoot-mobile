import React from 'react';
import { Platform } from 'react-native';
import Animated from 'react-native-reanimated';

import { tailwind } from '@/theme';
import { Agent, ConversationPriority, Team } from '@/types';
import AssigneePanel from './AssigneePanel';
import TeamPanel from './TeamPanel';
import PriorityPanel from './PriorityPanel';

type ConversationSettingsPanelProps = {
  priority: ConversationPriority;
  team: Team | null;
  assignee: Agent | null;
  onChangeAssignee: () => void;
  onChangeTeamAssignee: () => void;
  onChangePriority: () => void;
};

export const ConversationSettingsPanel = ({
  assignee,
  team,
  priority,
  onChangeAssignee,
  onChangeTeamAssignee,
  onChangePriority,
}: ConversationSettingsPanelProps) => {
  return (
    <Animated.View style={[tailwind.style('rounded-[13px] mx-4 bg-white'), listShadowStyle()]}>
      <AssigneePanel assignee={assignee} onPress={onChangeAssignee} />
      <TeamPanel team={team} onPress={onChangeTeamAssignee} />
      <PriorityPanel priority={priority} onPress={onChangePriority} />
    </Animated.View>
  );
};

// Resolved at call time so the values track the active palette — dark mode
// swaps the twrnc instance at runtime, and a module-level StyleSheet would
// freeze the light values for the whole session.
const listShadowStyle = () =>
  Platform.select({
    ios: {
      shadowColor: tailwind.color('shadow'),
      shadowOffset: { width: 0, height: 0.15 },
      shadowRadius: 2,
      shadowOpacity: 0.35,
      elevation: 2,
    },
    android: {
      elevation: 4,
      backgroundColor: tailwind.color('surface'),
    },
  }) || {};
