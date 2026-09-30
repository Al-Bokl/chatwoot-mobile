import reducer, {
  togglePrivateMessage,
  resetSentMessage,
  selectIsPrivateMessage,
} from '../sendMessageSlice';

describe('sendMessageSlice privacy state', () => {
  it('starts in public mode', () => {
    expect(
      selectIsPrivateMessage({ sendMessage: reducer(undefined, { type: 'INIT' }) } as never),
    ).toBe(false);
  });

  it('public message: the flag stays false when never toggled', () => {
    let state = reducer(undefined, { type: 'INIT' });
    state = reducer(state, resetSentMessage());

    expect(state.isPrivateMessage).toBe(false);
  });

  it('private note: toggling on marks the composer private', () => {
    const state = reducer(undefined, togglePrivateMessage(true));

    expect(state.isPrivateMessage).toBe(true);
  });

  it('successful private-note send: resetSentMessage leaves the flag for the component to clear', () => {
    // The composer clears the flag itself only when the send thunk fulfilled —
    // this documents that resetSentMessage alone does NOT touch privacy, so a
    // failed send cannot silently flip the next message to public.
    let state = reducer(undefined, togglePrivateMessage(true));
    state = reducer(state, resetSentMessage());

    expect(state.isPrivateMessage).toBe(true);
  });

  it('composer reset after success: toggling off returns to public for the next message', () => {
    let state = reducer(undefined, togglePrivateMessage(true));
    state = reducer(state, togglePrivateMessage(false));

    expect(state.isPrivateMessage).toBe(false);
  });

  it('failed send: flag unchanged (no reducer path clears it except an explicit toggle)', () => {
    let state = reducer(undefined, togglePrivateMessage(true));
    state = reducer(state, { type: 'conversations/sendMessage/rejected' } as never);

    expect(state.isPrivateMessage).toBe(true);
  });
});
