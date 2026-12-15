import type { AppSocketServer } from '../types/socket.js';

let socketServer: AppSocketServer | undefined;

export function registerSocketServer(io: AppSocketServer): void {
  socketServer = io;
}

export function getSocketServer(): AppSocketServer | undefined {
  return socketServer;
}
