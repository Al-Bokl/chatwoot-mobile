import { cannedResponseActions } from '../cannedResponseActions';
import cannedResponseReducer from '../cannedResponseSlice';

/**
 * Regression guard for the slice-name misconfiguration found in the 2026-10
 * dead-code audit: the slice was declared with `name: 'dashboardApps'`
 * (copy-pasted from the since-deleted dashboard-apps slice) while being
 * registered in reducers.ts under the `cannedResponses` key. Nothing broke at
 * runtime (extraReducers use action creators and persistence is keyed by the
 * reducer key), but every generated action type carried the wrong prefix,
 * making type-string matching and debugging treacherous. The generated action
 * types are the observable surface, so they are pinned here.
 */
describe('cannedResponseSlice', () => {
  it('generates action types prefixed with its own registration name', () => {
    expect(cannedResponseActions.index.pending.type).toBe('cannedResponses/index/pending');
    expect(cannedResponseActions.index.fulfilled.type).toBe('cannedResponses/index/fulfilled');
    expect(cannedResponseActions.index.rejected.type).toBe('cannedResponses/index/rejected');
  });

  it('reduces its pending state', () => {
    const state = cannedResponseReducer(undefined, {
      type: cannedResponseActions.index.pending.type,
    });
    expect(state.isLoading).toBe(true);
  });
});
