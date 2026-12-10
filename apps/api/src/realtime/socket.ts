import { createHmac } from 'crypto';
import type { Server as HttpServer } from 'http';
import { Server, type Socket } from 'socket.io';
import type { UserRole } from '@webenglish/shared';
import {
  CreateQuickNoteSchema,
  SessionChatMessageSchema,
  UpdateSharedNotesSchema,
} from '@webenglish/shared';
import { env } from '../config/env.js';
import { loadAuthenticatedUser } from '../middleware/auth.js';
import {
  addClassroomChatMessage,
  addClassroomQuickNote,
  joinClassroom,
  recordClassroomLeave,
  updateClassroomSharedNotes,
} from '../modules/sessions/services/classroom.service.js';
import { setSocketServer } from './bus.js';

interface SocketUserData {
  id: string;
  role: UserRole;
  fullName: string;
  activeSessionId?: string;
  micOn?: boolean;
  camOn?: boolean;
  sharingScreen?: boolean;
  handRaised?: boolean;
}

function getSocketUser(socket: Socket): SocketUserData | undefined {
  return (socket.data as { user?: SocketUserData }).user;
}

function extractToken(socket: Socket): string | undefined {
  const authToken = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, '').trim();
  }
  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return undefined;
}

interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/**
 * Generates short-lived HMAC-SHA1 TURN REST credentials compatible with coturn (`use-auth-secret`)
 * alongside configured STUN servers.
 */
function buildIceServersForUser(userId: string): IceServerConfig[] {
  const servers: IceServerConfig[] = [];
  const stunUrls = env.STUN_URLS.split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  if (stunUrls.length > 0) {
    servers.push({ urls: stunUrls });
  }

  const turnUrls = env.TURN_URLS.split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  if (turnUrls.length > 0 && env.TURN_SECRET) {
    const ttlSeconds = 3600;
    const username = `${Math.floor(Date.now() / 1000) + ttlSeconds}:${userId}`;
    const credential = createHmac('sha1', env.TURN_SECRET)
      .update(username)
      .digest('base64');
    servers.push({ urls: turnUrls, username, credential });
  }
  return servers;
}

export function attachSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN,
      credentials: true,
    },
  });

  setSocketServer(io);

  io.use(async (socket, next) => {
    const token = extractToken(socket);
    if (!token) {
      return next(new Error('UNAUTHORIZED'));
    }
    const auth = await loadAuthenticatedUser(token);
    if (!auth.ok) {
      return next(new Error(auth.code));
    }
    (socket.data as { user: SocketUserData }).user = {
      id: auth.user.id,
      role: auth.user.role,
      fullName: auth.user.fullName,
      micOn: true,
      camOn: true,
      sharingScreen: false,
      handRaised: false,
    };
    return next();
  });

  async function collectRoomParticipants(room: string) {
    const socketsInRoom = await io.in(room).fetchSockets();
    const participantMap = new Map<
      string,
      {
        userId: string;
        role: UserRole;
        fullName: string;
        micOn: boolean;
        camOn: boolean;
        sharingScreen: boolean;
        handRaised: boolean;
      }
    >();
    for (const s of socketsInRoom) {
      const p = (s.data as { user?: SocketUserData }).user;
      if (p) {
        participantMap.set(p.id, {
          userId: p.id,
          role: p.role,
          fullName: p.fullName,
          micOn: p.micOn ?? true,
          camOn: p.camOn ?? true,
          sharingScreen: p.sharingScreen ?? false,
          handRaised: p.handRaised ?? false,
        });
      }
    }
    return Array.from(participantMap.values());
  }

  async function emitToOtherUsersInRoom(
    room: string,
    excludeUserId: string,
    event: string,
    payload: unknown,
  ) {
    const socketsInRoom = await io.in(room).fetchSockets();
    for (const s of socketsInRoom) {
      const targetUser = (s.data as { user?: SocketUserData }).user;
      if (targetUser && targetUser.id !== excludeUserId) {
        s.emit(event, payload);
      }
    }
  }

  io.on('connection', (socket) => {
    const user = getSocketUser(socket);
    if (!user) {
      socket.disconnect(true);
      return;
    }

    void socket.join(`user:${user.id}`);

    socket.on(
      'classroom:join',
      async (
        payload: { sessionId?: string; micOn?: boolean; camOn?: boolean },
        ack?: (res: Record<string, unknown>) => void,
      ) => {
        try {
          if (!payload?.sessionId) {
            ack?.({ ok: false, error: 'VALIDATION_ERROR' });
            return;
          }
          if (typeof payload.micOn === 'boolean') user.micOn = payload.micOn;
          if (typeof payload.camOn === 'boolean') user.camOn = payload.camOn;

          const state = await joinClassroom(payload.sessionId, {
            id: user.id,
            role: user.role,
          });
          const room = `classroom:${payload.sessionId}`;
          const currentParticipants = await collectRoomParticipants(room);
          const alreadyInRoom = currentParticipants.some((p) => p.userId === user.id);
          if (!alreadyInRoom && currentParticipants.length >= 2) {
            ack?.({ ok: false, code: 'ROOM_FULL', error: 'room-full', message: 'Classroom is limited to 2 participants' });
            return;
          }

          user.activeSessionId = payload.sessionId;
          await socket.join(room);

          const participants = await collectRoomParticipants(room);
          const iceServers = buildIceServersForUser(user.id);
          const rtcRole = user.role === 'teacher' ? 'caller' : 'callee';

          socket.emit('classroom:state', { ...state, participants, iceServers, rtcRole });
          io.to(room).emit('classroom:participants', {
            sessionId: payload.sessionId,
            participants,
          });
          if (!alreadyInRoom) {
            await emitToOtherUsersInRoom(room, user.id, 'classroom:participant-joined', {
              userId: user.id,
              role: user.role,
              fullName: user.fullName,
              micOn: user.micOn ?? true,
              camOn: user.camOn ?? true,
              sharingScreen: user.sharingScreen ?? false,
              handRaised: user.handRaised ?? false,
            });
          }
          io.to(`user:${state.studentId}`)
            .to(`user:${state.teacherId}`)
            .emit('classroom:presence-changed', {
              sessionId: payload.sessionId,
              status: state.status,
              startedAt: state.startedAt,
              teacherJoinedAt: state.teacherJoinedAt,
              studentJoinedAt: state.studentJoinedAt,
              participants,
            });
          ack?.({ ok: true, state: { ...state, participants, iceServers, rtcRole } });
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Unable to join classroom';
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code: unknown }).code)
              : 'FORBIDDEN';
          ack?.({ ok: false, code, message });
        }
      },
    );

    socket.on(
      'classroom:notes:update',
      async (
        payload: { sessionId?: string; content?: string },
        ack?: (res: Record<string, unknown>) => void,
      ) => {
        try {
          if (
            !payload?.sessionId ||
            typeof payload.content !== 'string' ||
            user.activeSessionId !== payload.sessionId
          ) {
            ack?.({ ok: false, error: 'FORBIDDEN' });
            return;
          }
          const parsed = UpdateSharedNotesSchema.parse({ content: payload.content });
          const updated = await updateClassroomSharedNotes(payload.sessionId, parsed.content, {
            id: user.id,
            role: user.role,
          });
          io.to(`classroom:${payload.sessionId}`).emit('classroom:notes:updated', {
            sessionId: payload.sessionId,
            sharedNotes: updated.sharedNotes,
            updatedBy: user.id,
          });
          ack?.({ ok: true });
        } catch (err) {
          ack?.({ ok: false, message: err instanceof Error ? err.message : 'Failed to update notes' });
        }
      },
    );

    socket.on(
      'classroom:quick-note:add',
      async (
        payload: { sessionId?: string; kind?: string; term?: string; correction?: string; contextNote?: string },
        ack?: (res: Record<string, unknown>) => void,
      ) => {
        try {
          if (!payload?.sessionId || user.activeSessionId !== payload.sessionId) {
            ack?.({ ok: false, error: 'FORBIDDEN' });
            return;
          }
          const parsed = CreateQuickNoteSchema.parse(payload);
          const note = await addClassroomQuickNote(payload.sessionId, parsed, {
            id: user.id,
            role: user.role,
          });
          io.to(`classroom:${payload.sessionId}`).emit('classroom:quick-note:added', {
            sessionId: payload.sessionId,
            note,
          });
          ack?.({ ok: true, note });
        } catch (err) {
          ack?.({ ok: false, message: err instanceof Error ? err.message : 'Failed to add quick note' });
        }
      },
    );

    socket.on(
      'classroom:chat:send',
      async (
        payload: { sessionId?: string; text?: string },
        ack?: (res: Record<string, unknown>) => void,
      ) => {
        try {
          if (
            !payload?.sessionId ||
            typeof payload.text !== 'string' ||
            user.activeSessionId !== payload.sessionId
          ) {
            ack?.({ ok: false, error: 'FORBIDDEN' });
            return;
          }
          const parsed = SessionChatMessageSchema.parse({ text: payload.text });
          const msg = await addClassroomChatMessage(payload.sessionId, parsed.text, {
            id: user.id,
            role: user.role,
            fullName: user.fullName,
          });
          io.to(`classroom:${payload.sessionId}`).emit('classroom:chat:message', {
            sessionId: payload.sessionId,
            message: msg,
          });
          ack?.({ ok: true, message: msg });
        } catch (err) {
          ack?.({ ok: false, message: err instanceof Error ? err.message : 'Failed to send chat' });
        }
      },
    );

    socket.on(
      'classroom:media-state',
      async (payload: {
        sessionId?: string;
        micOn?: boolean;
        camOn?: boolean;
        sharingScreen?: boolean;
        handRaised?: boolean;
      }) => {
        if (!payload?.sessionId || user.activeSessionId !== payload.sessionId) return;
        user.micOn = Boolean(payload.micOn);
        user.camOn = Boolean(payload.camOn);
        user.sharingScreen = Boolean(payload.sharingScreen);
        if (typeof payload.handRaised === 'boolean') {
          user.handRaised = payload.handRaised;
        }
        const room = `classroom:${payload.sessionId}`;
        io.to(room).emit('classroom:participant-media', {
          userId: user.id,
          role: user.role,
          fullName: user.fullName,
          micOn: user.micOn,
          camOn: user.camOn,
          sharingScreen: user.sharingScreen,
          handRaised: user.handRaised ?? false,
        });
        const participants = await collectRoomParticipants(room);
        io.to(room).emit('classroom:participants', {
          sessionId: payload.sessionId,
          participants,
        });
      },
    );

    socket.on(
      'classroom:webrtc:signal',
      async (payload: { sessionId?: string; signal?: Record<string, unknown> }) => {
        if (!payload?.sessionId || !payload.signal || user.activeSessionId !== payload.sessionId) {
          return;
        }
        // Blind relay strictly to the opposite participant (never echo to another tab of the same user)
        await emitToOtherUsersInRoom(
          `classroom:${payload.sessionId}`,
          user.id,
          'classroom:webrtc:signal',
          {
            sessionId: payload.sessionId,
            fromUserId: user.id,
            fromRole: user.role,
            fromName: user.fullName,
            signal: payload.signal,
          },
        );
      },
    );

    socket.on(
      'classroom:ping',
      (
        payload: { clientTimestamp?: number },
        ack?: (data: { clientTimestamp?: number; serverTimestamp: number }) => void,
      ) => {
        ack?.({
          clientTimestamp: payload?.clientTimestamp,
          serverTimestamp: Date.now(),
        });
      },
    );

    socket.on('classroom:webrtc:bye', async (payload: { sessionId?: string }) => {
      if (!payload?.sessionId || user.activeSessionId !== payload.sessionId) return;
      await emitToOtherUsersInRoom(
        `classroom:${payload.sessionId}`,
        user.id,
        'classroom:webrtc:bye',
        {
          sessionId: payload.sessionId,
          fromUserId: user.id,
          fromRole: user.role,
          fromName: user.fullName,
        },
      );
    });

    socket.on(
      'classroom:reaction',
      async (payload: { sessionId?: string; emoji?: string; handRaised?: boolean }) => {
        if (!payload?.sessionId || user.activeSessionId !== payload.sessionId) return;
        if (typeof payload.handRaised === 'boolean') {
          user.handRaised = payload.handRaised;
        }
        const room = `classroom:${payload.sessionId}`;
        io.to(room).emit('classroom:reaction', {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sessionId: payload.sessionId,
          userId: user.id,
          role: user.role,
          fullName: user.fullName,
          emoji: payload.emoji,
          handRaised: user.handRaised ?? false,
        });
        const participants = await collectRoomParticipants(room);
        io.to(room).emit('classroom:participants', {
          sessionId: payload.sessionId,
          participants,
        });
      },
    );

    socket.on(
      'classroom:typing',
      (payload: { sessionId?: string; target?: 'notes' | 'chat'; isTyping?: boolean }) => {
        if (!payload?.sessionId || user.activeSessionId !== payload.sessionId) return;
        socket.to(`classroom:${payload.sessionId}`).emit('classroom:typing', {
          sessionId: payload.sessionId,
          userId: user.id,
          fullName: user.fullName,
          target: payload.target ?? 'notes',
          isTyping: Boolean(payload.isTyping),
        });
      },
    );

    socket.on(
      'classroom:provider-mode',
      (payload: {
        sessionId?: string;
        providerMode?: 'jitsi' | 'manual_link';
        jitsiEmbedOpen?: boolean;
      }) => {
        if (!payload?.sessionId || user.activeSessionId !== payload.sessionId) return;
        if (user.role !== 'teacher' && user.role !== 'admin') return;
        socket.to(`classroom:${payload.sessionId}`).emit('classroom:provider-mode', {
          sessionId: payload.sessionId,
          providerMode: payload.providerMode === 'manual_link' ? 'manual_link' : 'jitsi',
          jitsiEmbedOpen: Boolean(payload.jitsiEmbedOpen),
          updatedBy: user.fullName,
        });
      },
    );

    socket.on(
      'classroom:whiteboard:stroke',
      (payload: { sessionId?: string; stroke?: Record<string, unknown> }) => {
        if (!payload?.sessionId || !payload.stroke || user.activeSessionId !== payload.sessionId) {
          return;
        }
        socket.to(`classroom:${payload.sessionId}`).emit('classroom:whiteboard:stroke', {
          sessionId: payload.sessionId,
          userId: user.id,
          stroke: payload.stroke,
        });
      },
    );

    socket.on('classroom:whiteboard:clear', (payload: { sessionId?: string }) => {
      if (!payload?.sessionId || user.activeSessionId !== payload.sessionId) return;
      socket.to(`classroom:${payload.sessionId}`).emit('classroom:whiteboard:clear', {
        sessionId: payload.sessionId,
        userId: user.id,
      });
    });

    socket.on('disconnect', async () => {
      if (user.activeSessionId) {
        const room = `classroom:${user.activeSessionId}`;
        const participants = await collectRoomParticipants(room);
        const stillInRoom = participants.some((p) => p.userId === user.id);
        if (!stillInRoom) {
          void recordClassroomLeave(user.activeSessionId, { id: user.id, role: user.role }).catch(
            () => undefined,
          );
          await emitToOtherUsersInRoom(room, user.id, 'classroom:participant-left', {
            userId: user.id,
            role: user.role,
            fullName: user.fullName,
          });
        }
        io.to(room).emit('classroom:participants', {
          sessionId: user.activeSessionId,
          participants,
        });
      }
    });
  });

  return io;
}
