import { createSlice } from '@reduxjs/toolkit';
import { RootState } from '@/store';
import { contactLabelActions } from './contactLabelActions';

interface ContactLabelsState {
  records: { [key: number]: string[] };
}

const initialState: ContactLabelsState = {
  records: {},
};

const contactLabelsSlice = createSlice({
  name: 'contactLabels',
  initialState,
  reducers: {},
  extraReducers: builder => {
    builder.addCase(contactLabelActions.getContactLabels.fulfilled, (state, action) => {
      const { contactId, labels } = action.payload;
      state.records[contactId] = labels;
    });
    builder.addCase(contactLabelActions.updateContactLabels.fulfilled, (state, action) => {
      const { contactId, labels } = action.payload;
      state.records[contactId] = labels;
    });
  },
});

export const selectContactLabels = (state: RootState) => state.contactLabels.records;

// Stable fallback so selectors for contacts without stored labels return the
// same reference on every call; a fresh `[]` per call trips react-redux's
// "returned a different result" re-render warning.
export const EMPTY_CONTACT_LABELS: string[] = [];

export const selectContactLabelsByContactId = (contactId: number) => (state: RootState) =>
  state.contactLabels.records[contactId] ?? EMPTY_CONTACT_LABELS;

export default contactLabelsSlice.reducer;
