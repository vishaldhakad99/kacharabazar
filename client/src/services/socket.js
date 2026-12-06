import { io } from 'socket.io-client';

let socket = null;

export const getSocket = () => {
  if (!socket) {
    const isLocalHost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    const envUrl = import.meta.env.VITE_SOCKET_URL || '';
    const isEnvLocal = /^http:\/\/(localhost|127\.0\.0\.1)/i.test(envUrl);

    // Avoid dialing http://localhost from HTTPS deployments (e.g., Vercel serverless)
    if (!isLocalHost && (!envUrl || isEnvLocal)) {
      socket = { connected: false, on: () => {}, off: () => {}, emit: () => {} };
      return socket;
    }

    const socketUrl = envUrl || 'http://localhost:5000';
    socket = io(socketUrl, {
      withCredentials: true,
      autoConnect: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
    });

    socket.on('connect', () => {
      // Socket connected
    });

    socket.on('connect_error', () => {
      // Reconnecting silently
    });
  }
  return socket;
};

export const joinWardRoom = (wardId) => {
  const s = getSocket();
  if (s && wardId) {
    s.emit('join:ward', wardId);
  }
};

export const leaveWardRoom = (wardId) => {
  const s = getSocket();
  if (s && wardId) {
    s.emit('leave:ward', wardId);
  }
};
