import type { RootState } from '@/store';

import { createSelector } from '@reduxjs/toolkit';

const selectAssignableAgentsState = (state: RootState) => state.assignableAgents;

export const selectAssignableAgents = createSelector(
  [selectAssignableAgentsState],
  state => state.records,
);

export const selectAssignableParticipantsByInboxId = createSelector(
  [selectAssignableAgents],
  state => {
    // Create a memoized function that we can reuse
    return (inboxIds: number | number[], searchTerm: string = '') => {
      const normalizedInboxIds = Array.isArray(inboxIds) ? inboxIds : [inboxIds];
      const agents = normalizedInboxIds.flatMap(id => state[id] || []);

      if (!searchTerm) {
        return agents;
      }
      return agents.filter(agent => agent?.name?.toLowerCase().includes(searchTerm.toLowerCase()));
    };
  },
);
