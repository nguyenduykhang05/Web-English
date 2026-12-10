import jwt from 'jsonwebtoken';
import type { UserRole } from '@webenglish/shared';
import { env } from '../../../config/env.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { getBookingPolicies } from '../../settings/services/policy.service.js';
import { Session } from '../models/session.model.js';
import {
  assertClassroomOpenWindow,
  assertTwoParticipantClassroomAccess,
} from './classroom.service.js';

export async function generateJaasToken(
  sessionId: string,
  actor: { id: string; role: UserRole; fullName?: string; email?: string },
) {
  const doc = await Session.findById(sessionId);
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Session not found');
  }

  // Strict 2-participant restriction: only assigned teacher or student
  const participantRole = assertTwoParticipantClassroomAccess(doc, actor);

  // Strict time window check: from openBefore to closeAfter
  await assertClassroomOpenWindow(doc);

  const policies = await getBookingPolicies();
  const roomOpenBeforeMs = policies.roomOpenBeforeMinutes * 60_000;
  const roomCloseAfterMs = policies.roomCloseAfterMinutes * 60_000;

  const nbf = Math.floor((doc.startAt.getTime() - roomOpenBeforeMs) / 1000);
  const exp = Math.floor((doc.endAt.getTime() + roomCloseAfterMs) / 1000);

  const roomName = doc.roomCode || `webeng-${String(doc._id)}`;
  const isTeacher = participantRole === 'teacher';

  const payload = {
    aud: 'jitsi',
    iss: 'chat',
    sub: env.JAAS_APP_ID,
    room: roomName,
    nbf,
    exp,
    context: {
      user: {
        id: actor.id,
        name: actor.fullName || (isTeacher ? 'Giảng viên' : 'Học viên'),
        email: actor.email || `${actor.id}@webenglish.local`,
        avatar: '',
        moderator: isTeacher,
      },
      features: {
        recording: env.JAAS_RECORDING_ENABLED,
        livestreaming: false,
        'screen-sharing': true,
      },
    },
  };

  let token: string;
  const hasPrivateKey = Boolean(
    env.JAAS_PRIVATE_KEY && env.JAAS_PRIVATE_KEY.includes('PRIVATE KEY'),
  );

  if (hasPrivateKey) {
    token = jwt.sign(payload, env.JAAS_PRIVATE_KEY, {
      algorithm: 'RS256',
      keyid: env.JAAS_API_KEY_ID,
    });
  } else {
    // Offline/Mock mode according to Rule 6 of AGENTS.md
    token = jwt.sign(payload, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      keyid: env.JAAS_API_KEY_ID,
    });
  }

  return {
    token,
    appId: env.JAAS_APP_ID,
    roomName,
    domain: '8x8.vc',
    isModerator: isTeacher,
    participantRole,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}
