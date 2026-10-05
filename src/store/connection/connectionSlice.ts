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
  // Real device reachability (NetInfo), independent of the websocket: a socket
  // can die (or stay down) without the cable lib noticing, so true offline is
  // only visible at the network level. Defaults to true (online) so nothing is
  // flagged offline before the first NetInfo event lands.
  isOnline: boolean;
}

const initialState: ConnectionState = {
  isConnected: false,
  reconnectCount: 0,
  isOnline: true,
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
    // Dispatched from the NetInfo event listener (see AppTabs): payload is the
    // reachability verdict (isConnected && isInternetReachable !== false).
    setIsOnline: (state, action: { payload: boolean }) => {
      state.isOnline = action.payload;
    },
  },
});

export const { cableConnected, cableDisconnected, setIsOnline } = connectionSlice.actions;

export const selectReconnectCount = (state: { connection: ConnectionState }) =>
  state.connection.reconnectCount;

export const selectIsConnected = (state: { connection: ConnectionState }) =>
  state.connection.isConnected;

export const selectIsOnline = (state: { connection: ConnectionState }) => state.connection.isOnline;

export default connectionSlice.reducer;
