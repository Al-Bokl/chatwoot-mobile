import { createAsyncThunk } from '@reduxjs/toolkit';
import { InboxService } from './inboxService';
import { describeApiError } from '@/utils/errorUtils';
import type { InboxResponse } from './inboxTypes';

export const inboxActions = {
  fetchInboxes: createAsyncThunk<InboxResponse, void>(
    'inboxes/fetchInboxes',
    async (_, { rejectWithValue }) => {
      try {
        const response = await InboxService.index();
        return response;
      } catch (error) {
        // describeApiError keeps raw Axios internals out of the UI and logs.
        return rejectWithValue(describeApiError(error));
      }
    },
  ),
};
