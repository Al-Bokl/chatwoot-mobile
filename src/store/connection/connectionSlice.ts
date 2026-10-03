import { createSlice } from '@reduxjs/toolkit';

/**
 * Tracks the ActionCable connection so the UI can (a) show that realtime updates
 * are unavailable and (b) reconcile state missed during an outage: the reconnect
 * transition is the trigger for a lightweight page-1 refetch on the list screens.
 */
export interface ConnectionState {
  isConnected: boolean;
  // Bumped on every connected→ transition so consumers can detect reconnects
  // (false → true) without comparing previous state in a render body.
  reconnectCount: number;
}

const initialState: ConnectionState = {
  isConnected: false,
  reconnectCount: 0,
};

const connectionSlice = createSlice({
  name: 'connection',
  initialState,
  reducers: {
    cableConnected: state => {
      if (!state.isConnected) {
        state.isConnected = true;
        // Not a reconnect on the very first connect of a session.
        if (state.reconnectCount > 0) {
          state.reconnectCount += 1;
        } else {
          state.reconnectCount = 1;
        }
      }
    },
    cableDisconnected: state => {
      state.isConnected = false;
    },
  },
});

export const { cableConnected, cableDisconnected } = connectionSlice.actions;

export const selectReconnectCount = (state: { connection: ConnectionState }) =>
  state.connection.reconnectCount;

export const selectIsConnected = (state: { connection: ConnectionState }) =>
  state.connection.isConnected;

export default connectionSlice.reducer;
