import type { RootState } from '@/store';
import { labelAdapter } from './labelSlice';
import { createSelector } from '@reduxjs/toolkit';

export const selectLabelsState = (state: RootState) => state.labels;

// The adapter's selectAll builds a fresh array per call; every conversation row
// subscribes to it, so a fresh reference re-rendered ALL rows on every store
// dispatch. Memoizing on the slice reference keeps the array stable while the
// label slice is unchanged.
export const selectAllLabels = createSelector(selectLabelsState, state =>
  labelAdapter.getSelectors().selectAll(state),
);

export const filterLabels = createSelector(
  [selectAllLabels, (state: RootState, searchTerm: string) => searchTerm],
  (labels, searchTerm) => {
    return searchTerm
      ? labels.filter(label => label?.title?.toLowerCase().includes(searchTerm.toLowerCase()))
      : labels;
  },
);
