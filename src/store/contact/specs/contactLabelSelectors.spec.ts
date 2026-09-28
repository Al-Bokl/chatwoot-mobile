import { RootState } from '@/store';
import { EMPTY_CONTACT_LABELS, selectContactLabelsByContactId } from '../contactLabelSlice';

describe('Contact Label Selectors', () => {
  const labels = ['billing', 'vip'];

  // Partial state; RootState carries unrelated slices the selector never reads.
  const mockState = {
    contactLabels: {
      records: { 1: labels },
    },
  } as unknown as RootState;

  it('should select the labels stored for a contact', () => {
    expect(selectContactLabelsByContactId(1)(mockState)).toEqual(labels);
  });

  it('should return the same stable reference for a contact without labels', () => {
    const first = selectContactLabelsByContactId(2)(mockState);
    const second = selectContactLabelsByContactId(2)(mockState);
    expect(first).toBe(EMPTY_CONTACT_LABELS);
    expect(second).toBe(first);
  });

  it('should return the stored reference unchanged across calls', () => {
    expect(selectContactLabelsByContactId(1)(mockState)).toBe(labels);
  });
});
