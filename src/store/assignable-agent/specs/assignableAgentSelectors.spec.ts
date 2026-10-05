import type { Agent } from '@/types';
import { RootState } from '@/store';

import {
  selectAssignableAgents,
  selectAssignableParticipantsByInboxId,
} from '../assignableAgentSelectors';

const agentAmy: Agent = { id: 1, name: 'Amy Chen' };
const agentBob: Agent = { id: 2, name: 'Bob Marley' };
const agentCara: Agent = { id: 3, name: 'Cara Delevingne' };

// `records` is keyed by the comma-joined inbox ids the agents were fetched
// for (see assignableAgentSlice: `records[inboxIds.join(',')] = agents`). In
// practice fetches are per-inbox, so single-id keys are the live shape; the
// selector resolves agents with a per-id lookup (`state[id]`), so a record
// cached under a joined multi-inbox key ('2,3') never resolves — documented
// as-is below.
const state = {
  assignableAgents: {
    records: {
      1: [agentAmy, agentBob],
      5: [agentCara],
      '2,3': [agentCara],
    },
    uiFlags: { isLoading: false },
  },
} as Partial<RootState> as RootState;

const emptyState = {
  assignableAgents: {
    records: {},
    uiFlags: { isLoading: false },
  },
} as Partial<RootState> as RootState;

describe('assignableAgentSelectors', () => {
  describe('selectAssignableAgents', () => {
    it('returns the records map keyed by inbox ids', () => {
      expect(selectAssignableAgents(state)).toEqual({
        1: [agentAmy, agentBob],
        5: [agentCara],
        '2,3': [agentCara],
      });
    });

    it('returns an empty map for an empty state', () => {
      expect(selectAssignableAgents(emptyState)).toEqual({});
    });
  });

  describe('selectAssignableParticipantsByInboxId', () => {
    it('returns the agents of a single inbox id', () => {
      expect(selectAssignableParticipantsByInboxId(state)(1, '')).toEqual([agentAmy, agentBob]);
    });

    it('concatenates the agents of multiple single-inbox records in order', () => {
      expect(selectAssignableParticipantsByInboxId(state)([1, 5], '')).toEqual([
        agentAmy,
        agentBob,
        agentCara,
      ]);
    });

    it('does not resolve a record cached under a joined multi-inbox key', () => {
      // state[2] / state[3] are undefined — only state['2,3'] exists — so a
      // per-id lookup contributes nothing for either id.
      expect(selectAssignableParticipantsByInboxId(state)([2, 3], '')).toEqual([]);
      expect(selectAssignableParticipantsByInboxId(state)([3], '')).toEqual([]);
    });

    it('contributes nothing for an inbox id with no cached record', () => {
      expect(selectAssignableParticipantsByInboxId(state)([1, 99], '')).toEqual([
        agentAmy,
        agentBob,
      ]);
      expect(selectAssignableParticipantsByInboxId(state)(99, '')).toEqual([]);
    });

    it('returns an empty list for an empty state', () => {
      expect(selectAssignableParticipantsByInboxId(emptyState)(1, '')).toEqual([]);
    });

    it('filters case-insensitively by name when a search term is given', () => {
      expect(selectAssignableParticipantsByInboxId(state)([1, 5], 'amy')).toEqual([agentAmy]);
      expect(selectAssignableParticipantsByInboxId(state)([5], 'CARA')).toEqual([agentCara]);
      // Partial, substring matches count too (name contains the term).
      expect(selectAssignableParticipantsByInboxId(state)([1], 'bob mar')).toEqual([agentBob]);
    });

    it('returns an empty list when no agent matches the search term', () => {
      expect(selectAssignableParticipantsByInboxId(state)([1, 5], 'zoe')).toEqual([]);
    });
  });

  it('is memoized: the same state yields the same factory reference', () => {
    expect(selectAssignableParticipantsByInboxId(state)).toBe(
      selectAssignableParticipantsByInboxId(state),
    );
  });
});
