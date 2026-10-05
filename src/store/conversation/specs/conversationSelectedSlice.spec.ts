import { RootState } from '@/store';
import reducer, {
  toggleSelection,
  clearSelection,
  selectAll,
  selectSelectedConversations,
} from '../conversationSelectedSlice';
import { Conversation } from '@/types';
import { conversation } from './conversationMockData';

describe('conversationSelected reducer', () => {
  const initialState = {
    selectedConversations: {},
  };

  const mockConversation: Conversation = {
    ...conversation,
  };

  const mockConversation2: Conversation = {
    ...conversation,
    id: 251,
  };

  it('should handle initial state', () => {
    expect(reducer(undefined, { type: 'unknown' })).toEqual(initialState);
  });

  describe('toggleSelection', () => {
    it('should add conversation to selection when not selected', () => {
      const actual = reducer(initialState, toggleSelection({ conversation: mockConversation }));
      expect(actual.selectedConversations[mockConversation.id]).toEqual(mockConversation);
    });

    it('should remove conversation from selection when already selected', () => {
      const stateWithSelection = {
        ...initialState,
        selectedConversations: { [mockConversation.id]: mockConversation },
      };
      const actual = reducer(
        stateWithSelection,
        toggleSelection({ conversation: mockConversation }),
      );
      expect(actual.selectedConversations[mockConversation.id]).toBeUndefined();
    });
  });

  describe('clearSelection', () => {
    it('should clear all selections', () => {
      const stateWithSelections = {
        selectedConversations: { [mockConversation.id]: mockConversation },
      };
      const actual = reducer(stateWithSelections, clearSelection());
      expect(actual).toEqual(initialState);
    });
  });

  describe('selectAll', () => {
    it('should select all provided conversations', () => {
      const conversations = [mockConversation, mockConversation2];
      const actual = reducer(initialState, selectAll(conversations));
      expect(actual.selectedConversations).toEqual({
        [mockConversation.id]: mockConversation,
        [mockConversation2.id]: mockConversation2,
      });
    });
  });

  describe('selectors', () => {
    const mockState = {
      selectedConversation: {
        selectedConversations: {
          [mockConversation.id]: mockConversation,
          [mockConversation2.id]: mockConversation2,
        },
      },
    } as RootState;

    it('selectSelectedConversations should return array of selected conversations', () => {
      const conversations = selectSelectedConversations(mockState);
      expect(conversations).toEqual([mockConversation, mockConversation2]);
    });
  });
});
