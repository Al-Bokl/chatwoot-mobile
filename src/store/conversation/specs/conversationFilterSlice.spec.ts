import conversationFilterReducer, {
  setFilters,
  resetFilters,
  selectFilters,
  defaultFilterState,
  resetFilterStateToSafe,
} from '../conversationFilterSlice';
import { buildConversationListPayload } from '@/utils/conversationUtils';
import { RootState } from '@/store';

describe('conversationFilter reducer', () => {
  it('should return initial state', () => {
    expect(conversationFilterReducer(undefined, { type: '' })).toEqual({
      filters: defaultFilterState,
    });
  });

  describe('defaultFilterState', () => {
    it('starts every user on the Unread view', () => {
      expect(defaultFilterState).toEqual({
        assignee_type: 'all',
        status: 'unread',
        sort_by: 'last_activity_at_desc',
        inbox_id: '0',
      });
    });

    it('maps the default state to an unread-filtered first request', () => {
      expect(buildConversationListPayload(defaultFilterState, 1)).toEqual({
        status: 'open',
        assigneeType: 'all',
        page: 1,
        sortBy: 'last_activity_at_desc',
        inboxId: 0,
        unread: true,
      });
    });
  });

  describe('setFilters', () => {
    it('should update filter value for given key', () => {
      const initialState = {
        filters: defaultFilterState,
      };

      const nextState = conversationFilterReducer(
        initialState,
        setFilters({ key: 'status', value: 'resolved' }),
      );

      expect(nextState.filters.status).toBe('resolved');
      expect(nextState.filters.assignee_type).toBe(defaultFilterState.assignee_type);
      expect(nextState.filters.sort_by).toBe(defaultFilterState.sort_by);
      expect(nextState.filters.inbox_id).toBe(defaultFilterState.inbox_id);
    });

    it('forces sort_by to default last_activity_at_desc even if an external sort value is passed', () => {
      const nextState = conversationFilterReducer(
        { filters: defaultFilterState },
        setFilters({ key: 'sort_by', value: 'priority_desc' }),
      );
      expect(nextState.filters.sort_by).toBe('last_activity_at_desc');
    });

    it('normalizes sort_by to last_activity_at_desc on REHYDRATE', () => {
      const rehydratedState = conversationFilterReducer(
        { filters: defaultFilterState },
        {
          type: 'persist/REHYDRATE',
          payload: {
            conversationFilter: {
              filters: {
                ...defaultFilterState,
                sort_by: 'created_at_asc',
              },
            },
          },
        },
      );
      expect(rehydratedState.filters.sort_by).toBe('last_activity_at_desc');
    });
  });

  describe('resetFilters', () => {
    it('should reset filters to default state', () => {
      const modifiedState = {
        filters: {
          ...defaultFilterState,
          status: 'resolved',
          assignee_type: 'all',
        },
      };

      const nextState = conversationFilterReducer(modifiedState, resetFilters());

      expect(nextState.filters).toEqual(defaultFilterState);
    });
  });

  describe('selectFilters', () => {
    it('should return filters from state', () => {
      const mockState = {
        conversationFilter: {
          filters: defaultFilterState,
        },
      } as RootState;

      expect(selectFilters(mockState)).toEqual(defaultFilterState);
    });
  });

  describe('resetFilterStateToSafe (sort normalization)', () => {
    it('normalizes legacy created_at and priority persisted values to last_activity_at_desc', () => {
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'created_at' }, [], true).sort_by,
      ).toBe('last_activity_at_desc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'created_at_asc' }, [], true)
          .sort_by,
      ).toBe('last_activity_at_desc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'created_at_desc' }, [], true)
          .sort_by,
      ).toBe('last_activity_at_desc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'priority' }, [], true).sort_by,
      ).toBe('last_activity_at_desc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'priority_asc' }, [], true)
          .sort_by,
      ).toBe('last_activity_at_desc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'priority_desc' }, [], true)
          .sort_by,
      ).toBe('last_activity_at_desc');
    });

    it('normalizes legacy aliases and unknown values to last_activity_at_desc', () => {
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'latest' }, [], true).sort_by,
      ).toBe('last_activity_at_desc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'sort_on_created_at' }, [], true)
          .sort_by,
      ).toBe('last_activity_at_desc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'sort_on_priority' }, [], true)
          .sort_by,
      ).toBe('last_activity_at_desc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'nonsense' }, [], true).sort_by,
      ).toBe('last_activity_at_desc');
    });

    it('preserves last_activity_at_desc as the only supported sort mode', () => {
      expect(
        resetFilterStateToSafe(
          { ...defaultFilterState, sort_by: 'last_activity_at_desc' },
          [],
          true,
        ).sort_by,
      ).toBe('last_activity_at_desc');
    });
  });
});
