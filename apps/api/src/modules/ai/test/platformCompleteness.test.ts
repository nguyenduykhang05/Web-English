import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../../../app.js';
import { User } from '../../users/models/user.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { Course } from '../../courses/models/course.model.js';
import { CoursePackage } from '../../courses/models/coursePackage.model.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { Invoice } from '../../payments/models/invoice.model.js';
import { Payment } from '../../payments/models/payment.model.js';
import { SessionLedger } from '../../ledger/models/sessionLedger.model.js';
import { Session } from '../../sessions/models/session.model.js';
import { SessionReport } from '../../reports/models/sessionReport.model.js';
import { SessionReview } from '../../reports/models/sessionReview.model.js';
import { PlacementTest } from '../../learningPaths/models/placementTest.model.js';
import { PlacementSubmission } from '../../learningPaths/models/placementSubmission.model.js';
import { Notification } from '../../notifications/models/notification.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { AILog } from '../models/aiLog.model.js';
import { runRenewalRemindersJob } from '../../../jobs/sessionJobs.js';

interface Actor {
  id: string;
  token: string;
}

describe('Platform 100% Completeness — Ops, Automation, Parent Portal, Personalized Plan & AI Exam', () => {
  const app = createApp();
  let replSet: MongoMemoryReplSet;
  const originalBankSecret = process.env.BANK_WEBHOOK_SECRET;

  beforeAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replSet.getUri());
    await Promise.all([
      Session.ensureIndexes(),
      Invoice.ensureIndexes(),
      Notification.ensureIndexes(),
      AILog.ensureIndexes(),
    ]);
  }, 120_000);

  afterAll(async () => {
    if (originalBankSecret === undefined) {
      delete process.env.BANK_WEBHOOK_SECRET;
    } else {
      process.env.BANK_WEBHOOK_SECRET = originalBankSecret;
    }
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
      SessionReport.deleteMany({}),
      SessionReview.deleteMany({}),
      PlacementTest.deleteMany({}),
      PlacementSubmission.deleteMany({}),
      Notification.deleteMany({}),
      AuditLog.deleteMany({}),
      AILog.deleteMany({}),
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

  it('supports substitute teacher reassignment, enrollment teacher transfer, recording/materials, and course syllabusUnits', async () => {
    const admin = await seedActor({ email: 'admin.ops@test.local', fullName: 'Admin Ops', role: 'admin' });
    const teacherA = await seedActor({ email: 'ta.ops@test.local', fullName: 'Teacher Alpha', role: 'teacher' });
    const teacherB = await seedActor({ email: 'tb.ops@test.local', fullName: 'Teacher Beta', role: 'teacher' });
    const student = await seedActor({ email: 'st.ops@test.local', fullName: 'Student Ops', role: 'student' });

    await Promise.all([
      TeacherProfile.create({ userId: teacherA.id, reviewStatus: 'approved', specialties: ['ielts'], cefrLevels: ['A2', 'B1', 'B2'], timezone: 'Asia/Ho_Chi_Minh' }),
      TeacherProfile.create({ userId: teacherB.id, reviewStatus: 'approved', specialties: ['ielts'], cefrLevels: ['A2', 'B1', 'B2'], timezone: 'Asia/Ho_Chi_Minh' }),
      StudentProfile.create({
        userId: student.id,
        currentCefr: 'A2',
        goal: { goalType: 'ielts', targetScore: '6.5' },
        consents: { dataPrivacyAccepted: true, aiProcessingAccepted: true },
      }),
    ]);

    // 1. Course with syllabusUnits
    const courseRes = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        slug: 'ielts-syllabus-test',
        title: 'IELTS Structured 1-1',
        description: 'Structured course with per-session syllabus',
        goalType: 'ielts',
        targetCefrRange: ['A2', 'B1'],
        isPublished: true,
        syllabusUnits: [
          { unitNumber: 1, title: 'Buổi 1: Phát âm nền & giới thiệu', skillFocus: 'speaking', summary: 'Âm cuối & Part 1', materialUrl: 'https://example.com/u1.pdf', homeworkHint: 'Ghi âm 1 phút' },
          { unitNumber: 2, title: 'Buổi 2: Thì quá khứ & kể chuyện', skillFocus: 'grammar', summary: 'Past simple & Part 2' },
        ],
      });
    expect(courseRes.status).toBe(201);
    expect(courseRes.body.data.syllabusUnits).toHaveLength(2);
    expect(courseRes.body.data.syllabusUnits[0].title).toContain('Buổi 1');

    // 2. Active enrollment + 2 future sessions
    const pkg = await CoursePackage.create({
      courseId: courseRes.body.data.id,
      code: 'OPS-PKG-6',
      name: 'Gói 6 buổi',
      sessionsCount: 6,
      durationMinutes: 45,
      priceVnd: 2400000,
      validityDays: 90,
      isActive: true,
    });
    const enrollment = await Enrollment.create({
      studentId: student.id,
      courseId: courseRes.body.data.id,
      packageId: pkg._id,
      teacherId: teacherA.id,
      purchasedSessions: 6,
      status: 'active',
      activatedAt: new Date(),
      expiresAt: new Date(Date.now() + 30 * 86_400_000),
    });

    const slot1Start = new Date(Date.now() + 26 * 3_600_000);
    const slot1End = new Date(slot1Start.getTime() + 45 * 60_000);
    const slot2Start = new Date(Date.now() + 50 * 3_600_000);
    const slot2End = new Date(slot2Start.getTime() + 45 * 60_000);

    const s1 = await Session.create({
      enrollmentId: enrollment._id,
      studentId: student.id,
      teacherId: teacherA.id,
      title: '1-1 IELTS Buổi 1',
      startAt: slot1Start,
      endAt: slot1End,
      durationMinutes: 45,
      status: 'scheduled',
      isActive: true,
      roomCode: 'room-ops-1',
      joinUrl: 'https://meet.jit.si/room-ops-1',
    });
    const s2 = await Session.create({
      enrollmentId: enrollment._id,
      studentId: student.id,
      teacherId: teacherA.id,
      title: '1-1 IELTS Buổi 2',
      startAt: slot2Start,
      endAt: slot2End,
      durationMinutes: 45,
      status: 'scheduled',
      isActive: true,
      roomCode: 'room-ops-2',
      joinUrl: 'https://meet.jit.si/room-ops-2',
    });

    // 3. Reassign single session to substitute teacherB
    const reassignRes = await request(app)
      .post(`/api/v1/sessions/${String(s1._id)}/reassign-teacher`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ teacherId: teacherB.id, reason: 'GV nghỉ ốm đột xuất' });
    expect(reassignRes.status).toBe(200);
    expect(reassignRes.body.data.teacherId).toBe(teacherB.id);

    // 4. Update recording URL & classroom materials by assigned teacherB
    const recRes = await request(app)
      .patch(`/api/v1/sessions/${String(s1._id)}/recording`)
      .set('Authorization', `Bearer ${teacherB.token}`)
      .send({
        recordingUrl: 'https://recordings.example.com/session-1.mp4',
        recordingNote: 'Xem lại phút 12 phần phát âm âm cuối',
      });
    expect(recRes.status).toBe(200);
    expect(recRes.body.data.recordingUrl).toBe('https://recordings.example.com/session-1.mp4');

    const matRes = await request(app)
      .patch(`/api/v1/sessions/${String(s1._id)}/materials`)
      .set('Authorization', `Bearer ${teacherB.token}`)
      .send({
        materials: [
          { title: 'Slide IELTS Part 1', url: 'https://docs.example.com/slide1', kind: 'slide' },
          { title: 'Audio mẫu shadowing', url: 'https://audio.example.com/a1.mp3', kind: 'audio' },
        ],
      });
    expect(matRes.status).toBe(200);
    expect(matRes.body.data.materials).toHaveLength(2);

    // 5. Reassign whole enrollment to teacherB and transfer future sessions (s2)
    const enrReassignRes = await request(app)
      .post(`/api/v1/enrollments/${String(enrollment._id)}/reassign-teacher`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ teacherId: teacherB.id, transferFutureSessions: true, reason: 'Học viên yêu cầu đổi GV' });
    expect(enrReassignRes.status).toBe(200);
    expect(enrReassignRes.body.data.teacherId).toBe(teacherB.id);
    expect(enrReassignRes.body.data.transferredSessions).toBe(1);

    const updatedS2 = await Session.findById(s2._id).lean();
    expect(String(updatedS2?.teacherId)).toBe(teacherB.id);
  });

  it('auto-confirms bank transfer via webhook idempotently and triggers renewal reminders job', async () => {
    process.env.BANK_WEBHOOK_SECRET = 'test-bank-secret-2026';

    const student = await seedActor({ email: 'st.bank@test.local', fullName: 'Student Bank', role: 'student' });
    const teacher = await seedActor({ email: 't.bank@test.local', fullName: 'Teacher Bank', role: 'teacher' });

    await Promise.all([
      StudentProfile.create({
        userId: student.id,
        currentCefr: 'A1',
        goal: { goalType: 'communication' },
        guardian: { fullName: 'Phụ huynh An', phone: '0901112233', email: 'parent.bank@test.local' },
      }),
      TeacherProfile.create({ userId: teacher.id, reviewStatus: 'approved', specialties: ['communication'], cefrLevels: ['A1', 'A2'] }),
    ]);

    const course = await Course.create({
      slug: 'comm-bank-test',
      title: 'Giao tiếp 1-1',
      description: 'Test bank webhook',
      goalType: 'communication',
      targetCefrRange: ['A1', 'A2'],
      isPublished: true,
    });
    const pkg = await CoursePackage.create({
      courseId: course._id,
      code: 'BANK-PKG-2',
      name: 'Gói 2 buổi',
      sessionsCount: 2,
      durationMinutes: 45,
      priceVnd: 800000,
      validityDays: 5,
      isActive: true,
    });

    const createEnr = await request(app)
      .post('/api/v1/enrollments')
      .set('Authorization', `Bearer ${student.token}`)
      .send({
        courseId: String(course._id),
        packageId: String(pkg._id),
        teacherId: teacher.id,
      });
    expect(createEnr.status).toBe(201);
    const invoiceCode = createEnr.body.data.invoice.invoiceCode as string;

    // Wrong secret -> 401
    const badRes = await request(app)
      .post('/api/v1/payments/bank-webhook')
      .set('x-webhook-secret', 'wrong-secret')
      .send({ content: `TT ${invoiceCode}`, transferAmount: 800000 });
    expect(badRes.status).toBe(401);

    // Valid webhook -> activates enrollment + credits 2 sessions
    const okRes = await request(app)
      .post('/api/v1/payments/bank-webhook')
      .set('x-webhook-secret', 'test-bank-secret-2026')
      .send({ content: `CHUYEN KHOAN ${invoiceCode} HOC PHI`, transferAmount: 800000, referenceCode: 'FT26001' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.alreadyPaid).toBe(false);
    expect(okRes.body.data.enrollmentStatus).toBe('active');
    expect(okRes.body.data.remainingSessions).toBe(2);

    // Duplicate webhook -> idempotent
    const dupRes = await request(app)
      .post('/api/v1/payments/bank-webhook')
      .set('x-webhook-secret', 'test-bank-secret-2026')
      .send({ content: invoiceCode, transferAmount: 800000, referenceCode: 'FT26001' });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.data.alreadyPaid).toBe(true);

    // Renewal reminder job triggers both <= 2 sessions and expiring within 7 days
    const jobResult = await runRenewalRemindersJob();
    expect(jobResult.checked).toBe(1);
    expect(jobResult.remindedCount).toBe(2);

    // Re-running job is idempotent
    const jobAgain = await runRenewalRemindersJob();
    expect(jobAgain.remindedCount).toBe(0);
  });

  it('serves parent portal token, progress digest, AI placement generator + instantDiagnostic, personalizedPlan & admin KPI analytics', async () => {
    const admin = await seedActor({ email: 'admin.ai@test.local', fullName: 'Admin KPI', role: 'admin' });
    const teacher = await seedActor({ email: 't.ai2@test.local', fullName: 'Teacher KPI', role: 'teacher' });
    const student = await seedActor({ email: 'st.ai2@test.local', fullName: 'Bé Minh Khôi', role: 'student' });

    await Promise.all([
      StudentProfile.create({
        userId: student.id,
        currentCefr: 'A1',
        goal: { goalType: 'kids' },
        consents: { dataPrivacyAccepted: true, aiProcessingAccepted: true },
        guardian: { fullName: 'Mẹ Lan', phone: '0908889999', email: 'me.lan@test.local' },
      }),
      TeacherProfile.create({
        userId: teacher.id,
        reviewStatus: 'approved',
        specialties: ['kids'],
        cefrLevels: ['A1', 'A2'],
        ratingAvg: 4.9,
        reviewsCount: 12,
      }),
    ]);

    // 1. Parent Portal link & public access (no auth header)
    const linkRes = await request(app)
      .post('/api/v1/students/me/guardian-link')
      .set('Authorization', `Bearer ${student.token}`)
      .send({});
    expect(linkRes.status).toBe(200);
    const parentToken = linkRes.body.data.token as string;
    expect(parentToken.length).toBeGreaterThanOrEqual(24);

    const parentReportRes = await request(app).get(`/api/v1/students/parent-report/${parentToken}`);
    expect(parentReportRes.status).toBe(200);
    expect(parentReportRes.body.data.studentName).toBe('Bé Minh Khôi');
    expect(parentReportRes.body.data.guardianName).toBe('Mẹ Lan');

    // 2. Progress digest GET & send POST
    const digestRes = await request(app)
      .get('/api/v1/reports/students/me/digest?days=30')
      .set('Authorization', `Bearer ${student.token}`);
    expect(digestRes.status).toBe(200);
    expect(digestRes.body.data.periodDays).toBe(30);

    const sendDigestRes = await request(app)
      .post('/api/v1/reports/students/me/digest/send')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ days: 30 });
    expect(sendDigestRes.status).toBe(200);
    expect(sendDigestRes.body.data.sent).toBe(true);

    // 3. AI status + AI placement exam generator + submission -> instantDiagnostic
    const statusRes = await request(app)
      .get('/api/v1/ai/status')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data).toHaveProperty('provider');
    expect(statusRes.body.data.fallbackAvailable).toBe(true);

    const genExamRes = await request(app)
      .post('/api/v1/ai/generate-placement-exam')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ targetGoal: 'kids' });
    expect(genExamRes.status).toBe(201);
    const testId = genExamRes.body.data.testId as string;
    expect(genExamRes.body.data.questionsCount).toBeGreaterThanOrEqual(6);

    const confirmRes = await request(app)
      .post('/api/v1/learning-paths/placement-submissions/confirm')
      .set('Authorization', `Bearer ${student.token}`)
      .send({
        testId,
        targetGoal: 'kids',
        answers: {
          kq1: 'is',
          kq2: 'cats',
          kq3: 'go',
          kq4: 'Blue',
          kq5: 'played',
          kq6: 'speak',
          kq7: 'Nine',
          kq8: 'Saturday morning',
          kq9: 'Her brother',
          kq10: 'My name is Khoi. I am nine years old and I like reading books.',
        },
      });
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.data.instantDiagnostic).toBeDefined();
    expect(confirmRes.body.data.instantDiagnostic.autoScorePercent).toBeGreaterThanOrEqual(70);
    expect(Array.isArray(confirmRes.body.data.instantDiagnostic.strengths)).toBe(true);
    expect(Array.isArray(confirmRes.body.data.instantDiagnostic.weaknesses)).toBe(true);
    expect(confirmRes.body.data.instantDiagnostic.recommendedTrack).toBe('kids');

    // 4. Student dashboard personalizedPlan & Admin dashboard analytics
    const stDash = await request(app)
      .get('/api/v1/dashboards/student')
      .set('Authorization', `Bearer ${student.token}`);
    expect(stDash.status).toBe(200);
    expect(stDash.body.data.personalizedPlan).toBeDefined();
    expect(Array.isArray(stDash.body.data.personalizedPlan.dailyTasks)).toBe(true);

    const adminDash = await request(app)
      .get('/api/v1/dashboards/admin')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminDash.status).toBe(200);
    expect(adminDash.body.data.analytics).toBeDefined();
    expect(Array.isArray(adminDash.body.data.analytics.teacherQualityRanking)).toBe(true);
  });
});
