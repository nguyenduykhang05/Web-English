import type { Server } from 'socket.io';

let ioInstance: Server | null = null;

export function setSocketServer(io: Server | null): void {
  ioInstance = io;
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  ioInstance?.to(`user:${userId}`).emit(event, payload);
}

export function emitToClassroom(sessionId: string, event: string, payload: unknown): void {
  ioInstance?.to(`classroom:${sessionId}`).emit(event, payload);
}

export function emitToAll(event: string, payload: unknown): void {
  ioInstance?.emit(event, payload);
}

