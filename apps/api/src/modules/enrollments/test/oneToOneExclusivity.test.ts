import { createServer } from 'http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import { io as createClientSocket, type Socket as ClientSocket } from 'socket.io-client';
import { createApp } from '../../../app.js';
import { runExpiredEnrollmentsJob } from '../../../jobs/sessionJobs.js';
import { attachSocketServer } from '../../../realtime/socket.js';
import { Course } from '../../courses/models/course.model.js';
import { CoursePackage } from '../../courses/models/coursePackage.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Invoice } from '../../payments/models/invoice.model.js';
import { Payment } from '../../payments/models/payment.model.js';
import { SessionLedger } from '../../ledger/models/sessionLedger.model.js';
import { Session } from '../../sessions/models/session.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { Setting } from '../../settings/models/setting.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { User } from '../../users/models/user.model.js';

dayjs.extend(utc);
dayjs.extend(timezone);

interface Actor {
  id: string;
  token: string;
}

describe('Strict 1-on-1 Teacher Exclusivity, Pairing Lifecycle & Classroom Access Security', () => {
  const app = createApp();
  let replSet: MongoMemoryReplSet;

  beforeAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replSet.getUri());
    await Promise.all([Session.ensureIndexes(), TeacherProfile.ensureIndexes()]);
  }, 120_000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) {
      await replSet.stop();
    }
  }, 30_000);

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      StudentProfile.deleteMany({}),
      TeacherProfile.deleteMany({}),
      Course.deleteMany({}),
      CoursePackage.deleteMany({}),
      Enrollment.deleteMany({}),
      Invoice.deleteMany({}),
      Payment.deleteMany({}),
      SessionLedger.deleteMany({}),
      Session.deleteMany({}),
      Setting.deleteMany({}),
      AuditLog.deleteMany({}),
    ]);
  });

  async function seedActor(params: {
    email: string;
    fullName: string;
    role: 'admin' | 'teacher' | 'student';
  }): Promise<Actor> {
    const password = 'Password123!';
    const passwordHash = await bcrypt.hash(password, 8);
    const user = await User.create({
      email: params.email,
      passwordHash,
      fullName: params.fullName,
      role: params.role,
      status: 'active',
      locale: 'vi',
      timezone: 'Asia/Ho_Chi_Minh',
      emailVerifiedAt: new Date(),
    });
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: params.email, password });
    expect(loginRes.status).toBe(200);
    return {
      id: String(user._id),
      token: loginRes.body.data.accessToken as string,
    };
  }

  async function seedCatalog(sessionsCount = 2) {
    const course = await Course.create({
      slug: `ielts-11-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: 'IELTS Intensive 1-1',
      description: 'Speaking 1-1',
      goalType: 'ielts',
      targetCefrRange: ['B1', 'B2'],
      isPublished: true,
    });
    const pkg = await CoursePackage.create({
      courseId: course._id,
      code: `IELTS-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      name: `Gói ${sessionsCount} Buổi`,
      sessionsCount,
      durationMinutes: 45,
      validityDays: 90,
      priceVnd: 2_000_000,
      isActive: true,
    });
    return { course, pkg };
  }

  it('locks 1 teacher to strictly 1 student under concurrent enrollment, blocks outsider slots/trials/mismatched bookings, and unlocks after hold cancel or expiry', async () => {
    const admin = await seedActor({ email: 'adm.11@test.local', fullName: 'Admin', role: 'admin' });
    const teacher1 = await seedActor({ email: 't1.11@test.local', fullName: 'Teacher One', role: 'teacher' });
    const teacher2 = await seedActor({ email: 't2.11@test.local', fullName: 'Teacher Two', role: 'teacher' });
    const studentA = await seedActor({ email: 'sa.11@test.local', fullName: 'Student Alpha', role: 'student' });
    const studentB = await seedActor({ email: 'sb.11@test.local', fullName: 'Student Beta', role: 'student' });

    const allDays = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      startTime: '08:00',
      endTime: '22:00',
    }));
    await TeacherProfile.create([
      { userId: teacher1.id, specialties: ['ielts'], timezone: 'Asia/Ho_Chi_Minh', weeklyAvailability: allDays },
      { userId: teacher2.id, specialties: ['ielts'], timezone: 'Asia/Ho_Chi_Minh', weeklyAvailability: allDays },
    ]);

    const { pkg } = await seedCatalog(1);

    // Concurrent enrollment race by Student A and Student B on Teacher 1 (maxStudents=1 default)
    const [rA, rB] = await Promise.all([
      request(app)
        .post('/api/v1/enrollments')
        .set('Authorization', `Bearer ${studentA.token}`)
        .send({ packageId: String(pkg._id), teacherId: teacher1.id }),
      request(app)
        .post('/api/v1/enrollments')
        .set('Authorization', `Bearer ${studentB.token}`)
        .send({ packageId: String(pkg._id), teacherId: teacher1.id }),
    ]);

    expect([rA.status, rB.status].sort()).toEqual([201, 409]);

    const winner = rA.status === 201 ? studentA : studentB;
    const loser = rA.status === 201 ? studentB : studentA;
    const winnerEnrollmentId = (rA.status === 201 ? rA : rB).body.data.enrollment.id as string;
    const winnerPaymentId = (rA.status === 201 ? rA : rB).body.data.payment.id as string;

    // Loser sees Teacher 1 as occupied in /teachers, excluded from /match-teachers, and gets empty slots with teacherOccupied: true
    const loserTeachers = await request(app)
      .get('/api/v1/teachers')
      .set('Authorization', `Bearer ${loser.token}`);
    expect(loserTeachers.status).toBe(200);
    const t1ForLoser = (loserTeachers.body.data.items as Array<{
      userId: string;
      occupancyStatus: string;
      isAvailableForPairing: boolean;
    }>).find((t) => t.userId === teacher1.id);
    expect(t1ForLoser?.occupancyStatus).toBe('occupied');
    expect(t1ForLoser?.isAvailableForPairing).toBe(false);

    const loserMatch = await request(app)
      .get('/api/v1/enrollments/match-teachers')
      .set('Authorization', `Bearer ${loser.token}`);
    expect(loserMatch.status).toBe(200);
    expect(
      (loserMatch.body.data as Array<{ teacherUserId: string }>).some(
        (m) => m.teacherUserId === teacher1.id,
      ),
    ).toBe(false);

    const futureFrom = dayjs().tz('Asia/Ho_Chi_Minh').add(2, 'day').startOf('day').toISOString();
    const loserSlotsT1 = await request(app)
      .get('/api/v1/sessions/available-slots')
      .set('Authorization', `Bearer ${loser.token}`)
      .query({ teacherId: teacher1.id, from: futureFrom, days: 2, durationMinutes: 45 });
    expect(loserSlotsT1.status).toBe(200);
    expect(loserSlotsT1.body.data.teacherOccupied).toBe(true);
    expect(loserSlotsT1.body.data.slots).toEqual([]);

    // Winner still sees Teacher 1 as paired_with_you & can query slots
    const winnerSlotsT1 = await request(app)
      .get('/api/v1/sessions/available-slots')
      .set('Authorization', `Bearer ${winner.token}`)
      .query({ teacherId: teacher1.id, from: futureFrom, days: 2, durationMinutes: 45 });
    expect(winnerSlotsT1.status).toBe(200);
    expect(winnerSlotsT1.body.data.teacherOccupied).toBe(false);
    expect(winnerSlotsT1.body.data.slots.length).toBeGreaterThan(0);
    const validSlotIso = (winnerSlotsT1.body.data.slots[0] as { startAt: string }).startAt;

    // Loser cannot bypass lock via Trial booking on Teacher 1
    const loserTrial = await request(app)
      .post('/api/v1/sessions')
      .set('Authorization', `Bearer ${loser.token}`)
      .send({
        teacherId: teacher1.id,
        startAt: validSlotIso,
        durationMinutes: 25,
        isTrial: true,
      });
    expect(loserTrial.status).toBe(409);

    // Loser enrolls with Teacher 2 and cannot spend that enrollment on Teacher 1
    const loserEnrollT2 = await request(app)
      .post('/api/v1/enrollments')
      .set('Authorization', `Bearer ${loser.token}`)
      .send({ packageId: String(pkg._id), teacherId: teacher2.id });
    expect(loserEnrollT2.status).toBe(201);
    await request(app)
      .post(`/api/v1/payments/${loserEnrollT2.body.data.payment.id}/confirm`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ transactionRef: 'FT-T2-01' });

    const crossTeacherBook = await request(app)
      .post('/api/v1/sessions')
      .set('Authorization', `Bearer ${loser.token}`)
      .send({
        teacherId: teacher1.id,
        enrollmentId: loserEnrollT2.body.data.enrollment.id,
        startAt: validSlotIso,
        durationMinutes: 45,
      });
    expect(crossTeacherBook.status).toBe(409);

    // Winner cancels pending hold -> Teacher 1 unlocks!
    const cancelHoldRes = await request(app)
      .post(`/api/v1/enrollments/${winnerEnrollmentId}/cancel`)
      .set('Authorization', `Bearer ${winner.token}`);
    expect(cancelHoldRes.status).toBe(200);

    // Confirming a cancelled/voided payment fails cleanly
    const lateConfirm = await request(app)
      .post(`/api/v1/payments/${winnerPaymentId}/confirm`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ transactionRef: 'FT-VOID-01' });
    expect(lateConfirm.status).toBe(409);

    // Now Winner re-enrolls, payment expires -> runExpiredEnrollmentsJob releases Teacher 1
    const holdRes = await request(app)
      .post('/api/v1/enrollments')
      .set('Authorization', `Bearer ${winner.token}`)
      .send({ packageId: String(pkg._id), teacherId: teacher1.id });
    expect(holdRes.status).toBe(201);
    await Enrollment.updateOne(
      { _id: holdRes.body.data.enrollment.id },
      { $set: { paymentHoldExpiresAt: new Date(Date.now() - 60_000) } },
    );
    const expJob = await runExpiredEnrollmentsJob(new Date());
    expect(expJob.releasedHoldCount).toBe(1);

    // Teacher 1 is available again; Winner buys 1-session pack, books, completes -> unlocks Teacher 1 for another student!
    const finalEnroll = await request(app)
      .post('/api/v1/enrollments')
      .set('Authorization', `Bearer ${winner.token}`)
      .send({ packageId: String(pkg._id), teacherId: teacher1.id });
    expect(finalEnroll.status).toBe(201);
    const confirmFinal = await request(app)
      .post(`/api/v1/payments/${finalEnroll.body.data.payment.id}/confirm`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ transactionRef: 'FT-T1-OK' });
    expect(confirmFinal.status).toBe(200);

    const bookWinner = await request(app)
      .post('/api/v1/sessions')
      .set('Authorization', `Bearer ${winner.token}`)
      .send({
        teacherId: teacher1.id,
        enrollmentId: finalEnroll.body.data.enrollment.id,
        startAt: validSlotIso,
        durationMinutes: 45,
      });
    expect(bookWinner.status).toBe(201);
    const bookedSessionId = bookWinner.body.data.sessions[0].id as string;

    // Move session into active window & complete it -> remainingSessions = 0 -> enrollment auto-completes -> Teacher 1 unlocked!
    await Session.updateOne(
      { _id: bookedSessionId },
      {
        $set: {
          status: 'in_progress',
          teacherJoinedAt: new Date(),
          studentJoinedAt: new Date(),
          startedAt: new Date(),
          startAt: new Date(Date.now() - 2 * 60_000),
          endAt: new Date(Date.now() + 43 * 60_000),
        },
      },
    );
    const endRes = await request(app)
      .post(`/api/v1/sessions/${bookedSessionId}/end`)
      .set('Authorization', `Bearer ${teacher1.token}`);
    expect(endRes.status).toBe(200);

    const finishedEnr = await Enrollment.findById(finalEnroll.body.data.enrollment.id).lean();
    expect(finishedEnr?.status).toBe('completed');

    const freshStudent = await seedActor({ email: 'sc.11@test.local', fullName: 'Student Charlie', role: 'student' });
    const charlieEnrollT1 = await request(app)
      .post('/api/v1/enrollments')
      .set('Authorization', `Bearer ${freshStudent.token}`)
      .send({ packageId: String(pkg._id), teacherId: teacher1.id });
    expect(charlieEnrollT1.status).toBe(201);
  });

  it('blocks outsider student/teacher/admin from classroom API and blocks cross-room Socket.IO events', async () => {
    const admin = await seedActor({ email: 'adm.rm@test.local', fullName: 'Admin Room', role: 'admin' });
    const teacher = await seedActor({ email: 't.rm@test.local', fullName: 'Teacher Room', role: 'teacher' });
    const student = await seedActor({ email: 's.rm@test.local', fullName: 'Student Room', role: 'student' });
    const outsiderStudent = await seedActor({ email: 'out.s@test.local', fullName: 'Outsider Student', role: 'student' });
    const outsiderTeacher = await seedActor({ email: 'out.t@test.local', fullName: 'Outsider Teacher', role: 'teacher' });

    const { course, pkg } = await seedCatalog(4);
    const enr = await Enrollment.create({
      studentId: student.id,
      teacherId: teacher.id,
      courseId: course._id,
      packageId: pkg._id,
      status: 'active',
      purchasedSessions: 4,
      durationMinutes: 45,
      validityDays: 90,
      activatedAt: new Date(),
      expiresAt: new Date(Date.now() + 90 * 86_400_000),
    });

    const liveSes = await Session.create({
      studentId: student.id,
      teacherId: teacher.id,
      enrollmentId: enr._id,
      courseId: course._id,
      isTrial: false,
      title: 'Private 1-1 Session',
      startAt: new Date(Date.now() - 2 * 60_000),
      endAt: new Date(Date.now() + 43 * 60_000),
      durationMinutes: 45,
      status: 'scheduled',
      isActive: true,
      meetingProvider: 'jitsi',
      roomCode: 'priv-101',
      joinUrl: 'https://meet.jit.si/priv-101',
    });
    const sessionId = String(liveSes._id);

    // Outsider student, outsider teacher & admin cannot join the 2-person classroom
    for (const tok of [outsiderStudent.token, outsiderTeacher.token, admin.token]) {
      const joinAttempt = await request(app)
        .post(`/api/v1/sessions/${sessionId}/join`)
        .set('Authorization', `Bearer ${tok}`);
      expect(joinAttempt.status).toBe(403);
    }

    const httpServer = createServer(app);
    const ioServer = attachSocketServer(httpServer);
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    let outsiderSocket: ClientSocket | undefined;
    let studentSocket: ClientSocket | undefined;
    try {
      outsiderSocket = createClientSocket(baseUrl, {
        auth: { token: outsiderStudent.token },
        transports: ['websocket'],
      });
      studentSocket = createClientSocket(baseUrl, {
        auth: { token: student.token },
        transports: ['websocket'],
      });
      await Promise.all([
        new Promise<void>((resolve) => outsiderSocket!.on('connect', resolve)),
        new Promise<void>((resolve) => studentSocket!.on('connect', resolve)),
      ]);

      // Outsider fails socket classroom:join
      const outsiderJoinAck = await new Promise<{ ok: boolean }>((resolve) =>
        outsiderSocket!.emit('classroom:join', { sessionId }, resolve),
      );
      expect(outsiderJoinAck.ok).toBe(false);

      // Student cannot emit notes/chat/quick-note BEFORE joining classroom:join
      const preJoinNoteAck = await new Promise<{ ok: boolean }>((resolve) =>
        studentSocket!.emit('classroom:notes:update', { sessionId, content: 'hack' }, resolve),
      );
      expect(preJoinNoteAck.ok).toBe(false);

      // Assigned student succeeds after classroom:join
      const validJoinAck = await new Promise<{ ok: boolean }>((resolve) =>
        studentSocket!.emit('classroom:join', { sessionId }, resolve),
      );
      expect(validJoinAck.ok).toBe(true);
    } finally {
      outsiderSocket?.disconnect();
      studentSocket?.disconnect();
      await new Promise<void>((resolve) => ioServer.close(() => resolve()));
      httpServer.close();
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
    }
  });
});
