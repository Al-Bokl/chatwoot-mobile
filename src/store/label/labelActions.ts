import { createAsyncThunk } from '@reduxjs/toolkit';
import { LabelService } from './labelService';
import type { LabelResponse } from './labelTypes';

export const labelActions = {
  fetchLabels: createAsyncThunk<LabelResponse, void>(
    'labels/fetchLabels',
    async (_, { rejectWithValue }) => {
      try {
        const response = await LabelService.index();
        return response;
      } catch (error) {
        // The rejection is handed to the slice via rejectWithValue; console.error here
        // would pop the LogBox modal for expected drops (stale-account cancellation).
        const message = error instanceof Error ? error.message : '';
        return rejectWithValue(message);
      }
    },
  ),
};
