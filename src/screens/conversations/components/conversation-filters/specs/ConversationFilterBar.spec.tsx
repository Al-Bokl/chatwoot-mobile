import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ConversationFilterBar, ConversationFilterOptions } from '../ConversationFilterBar';
import { defaultFilterState } from '@/store/conversation/conversationFilterSlice';
import { useAppDispatch, useAppSelector } from '@/hooks';

const mockFilterBarRender = jest.fn();

jest.mock('@/hooks', () => ({
  useAppDispatch: jest.fn(),
  useAppSelector: jest.fn(),
}));

jest.mock('@/components-next', () => ({
  FilterBar: (props: unknown) => {
    mockFilterBarRender(props);
    return null;
  },
}));

describe('ConversationFilterBar', () => {
  const mockDispatch = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useAppDispatch as unknown as jest.Mock).mockReturnValue(mockDispatch);
  });

  it('omits sort_by from base ConversationFilterOptions', () => {
    const filterTypes = ConversationFilterOptions.map(option => option.type);
    expect(filterTypes).toContain('assignee_type');
    expect(filterTypes).toContain('status');
    expect(filterTypes).not.toContain('sort_by');
  });

  it('renders filter buttons without any Sort By or Latest dropdown for super admin', () => {
    (useAppSelector as unknown as jest.Mock).mockImplementation(selector => {
      const dummyState = {
        inboxes: { ids: [1], entities: { 1: { id: 1, name: 'Support Inbox' } } },
        conversationFilter: { filters: defaultFilterState },
        auth: {
          user: {
            id: 1,
            type: 'SuperAdmin',
            account_id: 1,
            accounts: [{ id: 1, role: 'administrator' }],
          },
        },
      };
      if (typeof selector === 'function') {
        const result = selector(dummyState);
        if (result !== undefined) {
          return result;
        }
      }
      return defaultFilterState;
    });

    act(() => {
      renderer.create(<ConversationFilterBar />);
    });

    expect(mockFilterBarRender).toHaveBeenCalled();
    const lastProps = mockFilterBarRender.mock.calls[0][0];
    const filterTypes = lastProps.allFilters.map((f: { type: string }) => f.type);

    expect(filterTypes).toEqual(['assignee_type', 'status', 'inbox_id']);
    expect(filterTypes).not.toContain('sort_by');
  });

  it('renders filter buttons without any Sort By or Latest dropdown for regular agent', () => {
    (useAppSelector as unknown as jest.Mock).mockImplementation(selector => {
      const dummyState = {
        inboxes: { ids: [1], entities: { 1: { id: 1, name: 'Support Inbox' } } },
        conversationFilter: { filters: defaultFilterState },
        auth: {
          user: {
            id: 2,
            type: 'User',
            account_id: 1,
            accounts: [{ id: 1, role: 'agent' }],
          },
        },
      };
      if (typeof selector === 'function') {
        const result = selector(dummyState);
        if (result !== undefined) {
          return result;
        }
      }
      return defaultFilterState;
    });

    act(() => {
      renderer.create(<ConversationFilterBar />);
    });

    expect(mockFilterBarRender).toHaveBeenCalled();
    const lastProps = mockFilterBarRender.mock.calls[0][0];
    const filterTypes = lastProps.allFilters.map((f: { type: string }) => f.type);

    expect(filterTypes).toEqual(['status', 'inbox_id']);
    expect(filterTypes).not.toContain('sort_by');
  });
});
