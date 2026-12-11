import { io } from 'socket.io-client';
import { SOCKET_URL } from '../constants';
import { useAuthStore } from '../store/authStore';

let socket = null;

/** Single authenticated Socket.IO connection; reconnects with the latest access token. */
export function getSocket() {
  const token = useAuthStore.getState().accessToken;
  if (!token) return null;
  if (socket) return socket;
  socket = io(SOCKET_URL, {
    auth: (cb) => cb({ token: useAuthStore.getState().accessToken }),
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
  return socket;
}

export function disconnectSocket() {
  if (socket) { socket.disconnect(); socket = null; }
}

useAuthStore.subscribe((s, prev) => {
  if (!s.accessToken && prev.accessToken) disconnectSocket();
});
