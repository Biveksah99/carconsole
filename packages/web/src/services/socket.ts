import { io, Socket } from 'socket.io-client';

let singletonSocket: Socket | null = null;

export function getSocket(): Socket {
  if (!singletonSocket) {
    // Same-origin by default so Vite proxy (dev) and Express static (prod) both work seamlessly
    const url = import.meta.env.VITE_SERVER_URL || window.location.origin;
    singletonSocket = io(url, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 3000,
    });
  }
  return singletonSocket;
}
