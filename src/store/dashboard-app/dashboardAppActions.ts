import { describeApiError } from '@/utils/errorUtils';
import { createAsyncThunk } from '@reduxjs/toolkit';
import { DashboardAppService } from './dashboardAppService';
import type { DashboardAppResponse } from './dashboardAppTypes';

export const dashboardAppActions = {
  index: createAsyncThunk<DashboardAppResponse, void>(
    'dashboardApps/index',
    async (_, { rejectWithValue }) => {
      try {
        const response = await DashboardAppService.index();
        return response;
      } catch (error) {
        return rejectWithValue({ message: describeApiError(error) });
      }
    },
  ),
};
