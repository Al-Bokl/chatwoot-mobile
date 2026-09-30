import { describeApiError } from '@/utils/errorUtils';
import { createAsyncThunk } from '@reduxjs/toolkit';
import { CustomAttributeService } from './customAttributeService';
import type { CustomAttributeResponse } from './customAttributeTypes';

export const customAttributeActions = {
  index: createAsyncThunk<CustomAttributeResponse, void>(
    'customAttributes/index',
    async (_, { rejectWithValue }) => {
      try {
        const response = await CustomAttributeService.index();
        return response;
      } catch (error) {
        return rejectWithValue({ message: describeApiError(error) });
      }
    },
  ),
};
