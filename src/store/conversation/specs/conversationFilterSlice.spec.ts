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

  describe('resetFilterStateToSafe (sort migration)', () => {
    it('translates persisted legacy sort values to the current backend scheme', () => {
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'latest' }, [], true).sort_by,
      ).toBe('last_activity_at_desc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'sort_on_created_at' }, [], true)
          .sort_by,
      ).toBe('created_at_asc');
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'sort_on_priority' }, [], true)
          .sort_by,
      ).toBe('priority_desc');
    });

    it('keeps current backend sort values untouched', () => {
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'created_at_desc' }, [], true)
          .sort_by,
      ).toBe('created_at_desc');
    });

    it('resets unknown sort values to the default instead of sending them to the API', () => {
      expect(
        resetFilterStateToSafe({ ...defaultFilterState, sort_by: 'nonsense' }, [], true).sort_by,
      ).toBe(defaultFilterState.sort_by);
    });
  });
});
