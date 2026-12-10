import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../../../app.js';
import { User } from '../../users/models/user.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { Course } from '../../courses/models/course.model.js';
import { CoursePackage } from '../../courses/models/coursePackage.model.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { Payment } from '../../payments/models/payment.model.js';
import { Invoice } from '../../payments/models/invoice.model.js';
import { SessionLedger } from '../../ledger/models/sessionLedger.model.js';
import { Session } from '../../sessions/models/session.model.js';
import { TeacherPayroll } from '../../payroll/models/teacherPayroll.model.js';
import { Setting } from '../../settings/models/setting.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { QualityAlert } from '../../quality/models/qualityAlert.model.js';

describe('Administration operations and financial integrity', () => {
  const app = createApp();
  let replSet: MongoMemoryReplSet;
  let admin: { id: string; token: string };
  let student: { id: string; token: string };
  let teacher: { id: string; token: string };
  beforeAll(async () => {
    await mongoose.disconnect();
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replSet.getUri());
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  }, 120000);
  afterAll(async () => {
    await mongoose.disconnect();
    await replSet?.stop();
  }, 30000);
  async function actor(role: 'admin' | 'student' | 'teacher', fullName: string) {
    const user = await User.create({
      email: role + '@operations.example.com',
      passwordHash: await bcrypt.hash('12345678', 4),
      fullName,
      role,
      status: 'active',
      timezone: 'Asia/Ho_Chi_Minh',
      locale: 'vi',
    });
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: '12345678' });
    expect(response.status).toBe(200);
    return { id: String(user._id), token: response.body.data.accessToken as string };
  }
  beforeEach(async () => {
    await Promise.all(
      Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})),
    );
    admin = await actor('admin', 'Quản trị đào tạo');
    student = await actor('student', 'Nguyễn Tài Tuấn Nghĩa');
    teacher = await actor('teacher', 'Nguyễn Duy Khang');
    await TeacherProfile.create({
      userId: teacher.id,
      payPerSessionVnd: 180000,
      specialties: ['business'],
      cefrLevels: ['A2', 'B1'],
      timezone: 'Asia/Ho_Chi_Minh',
    });
    await StudentProfile.create({ userId: student.id });
  });
  async function purchase(paid = false) {
    const course = await Course.create({
      slug: 'workplace-' + new mongoose.Types.ObjectId(),
      title: 'Tiếng Anh công việc',
      goalType: 'business',
      description: 'Thực hành giao tiếp công việc với giáo viên.',
      isPublished: true,
    });
    const pkg = await CoursePackage.create({
      courseId: course._id,
      code: 'BUS-' + new mongoose.Types.ObjectId(),
      name: '10 buổi giao tiếp công việc',
      sessionsCount: 10,
      durationMinutes: 60,
      validityDays: 90,
      priceVnd: 1000000,
    });
    const enrollment = await Enrollment.create({
      studentId: student.id,
      courseId: course._id,
      packageId: pkg._id,
      purchasedSessions: 10,
      durationMinutes: 60,
      validityDays: 90,
      status: paid ? 'active' : 'pending_payment',
    });
    const invoice = await Invoice.create({
      invoiceCode: 'INV-' + new mongoose.Types.ObjectId(),
      studentId: student.id,
      enrollmentId: enrollment._id,
      packageId: pkg._id,
      subtotalVnd: 1000000,
      totalVnd: 1000000,
      status: paid ? 'paid' : 'unpaid',
      ...(paid ? { paidAt: new Date() } : {}),
    });
    const payment = await Payment.create({
      invoiceId: invoice._id,
      enrollmentId: enrollment._id,
      studentId: student.id,
      provider: 'manual_bank_transfer',
      amountVnd: 1000000,
      status: paid ? 'confirmed' : 'pending',
    });
    if (paid)
      await SessionLedger.create({
        studentId: student.id,
        enrollmentId: enrollment._id,
        type: 'purchase',
        delta: 10,
        reason: 'Học phí đã đối soát',
      });
    return { invoice, enrollment, payment, pkg };
  }
  it('includes a cross-midnight class consistently in the admin summary and all role calendars', async () => {
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const start = new Date(day + 'T00:00:00+07:00').getTime();
    const dayEnd = new Date(start + 86400000 - 1);
    const lesson = (offsetMinutes: number, roomCode: string) => ({
      studentId: student.id,
      teacherId: teacher.id,
      title: 'Thực hành giao tiếp cùng giáo viên',
      startAt: new Date(start + offsetMinutes * 60000),
      endAt: new Date(start + (offsetMinutes + 60) * 60000),
      durationMinutes: 60,
      status: 'scheduled',
      roomCode,
      joinUrl: 'https://meet.jit.si/' + roomCode,
    });
    const [overlap] = await Session.create([
      lesson(-30, 'cross-midnight'),
      lesson(-60, 'ends-at-midnight'),
      lesson(1440, 'next-day'),
    ]);
    const dashboard = await request(app)
      .get('/api/v1/dashboards/admin')
      .auth(admin.token, { type: 'bearer' });
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.kpis.todaySessionsCount).toBe(1);
    expect(dashboard.body.data.todaySessions.map((session: { id: string }) => session.id)).toEqual([
      String(overlap._id),
    ]);

    for (const person of [admin, teacher, student]) {
      const calendar = await request(app)
        .get('/api/v1/sessions')
        .query({ view: 'all', from: new Date(start).toISOString(), to: dayEnd.toISOString() })
        .auth(person.token, { type: 'bearer' });
      expect(calendar.status).toBe(200);
      expect(calendar.body.data.items.map((session: { id: string }) => session.id)).toEqual([
        String(overlap._id),
      ]);
      expect(calendar.body.data.meta.total).toBe(1);
    }
  });

  it('scopes an admin learner calendar without weakening teacher or student ownership', async () => {
    const other = await User.create({
      email: 'other-learner@operations.example.com',
      fullName: 'Trần Minh Anh',
      role: 'student',
      passwordHash: 'unused-in-this-test',
      status: 'active',
    });
    const start = Date.now() + 86400000;
    const lesson = (studentId: string, offset: number) => ({
      studentId,
      teacherId: teacher.id,
      startAt: new Date(start + offset),
      endAt: new Date(start + offset + 3600000),
      title: 'Luyện giao tiếp theo mục tiêu',
      durationMinutes: 60,
      status: 'scheduled',
      roomCode: 'scope-' + offset,
      joinUrl: 'https://meet.jit.si/scope-' + offset,
    });
    const [own, another] = await Session.create([
      lesson(student.id, 0),
      lesson(String(other._id), 7200000),
    ]);
    const calendar = (token: string, studentId: string) =>
      request(app)
        .get('/api/v1/sessions')
        .query({ studentId, view: 'all' })
        .auth(token, { type: 'bearer' });
    const adminCalendar = await calendar(admin.token, student.id);
    expect(adminCalendar.status).toBe(200);
    expect(adminCalendar.body.data.items.map((item: { id: string }) => item.id)).toEqual([
      String(own._id),
    ]);
    const teacherCalendar = await calendar(teacher.token, String(other._id));
    expect(teacherCalendar.body.data.items.map((item: { id: string }) => item.id)).toEqual([
      String(another._id),
    ]);
    const unrelatedTeacher = await User.create({
      email: 'unrelated-teacher@operations.example.com',
      fullName: 'Lê Hoàng',
      role: 'teacher',
      passwordHash: await bcrypt.hash('12345678', 4),
      status: 'active',
    });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: unrelatedTeacher.email, password: '12345678' });
    expect((await calendar(login.body.data.accessToken, student.id)).body.data.items).toEqual([]);
    expect((await calendar(student.token, String(other._id))).body.data.items).toEqual([]);
  });

  it('rejects a mismatched amount without activating or crediting a package', async () => {
    const { invoice, enrollment, payment } = await purchase();
    const response = await request(app)
      .post('/api/v1/payments/' + payment.id + '/confirm')
      .auth(admin.token, { type: 'bearer' })
      .send({ transactionRef: 'VCB-102938', paidAmountVnd: 900000 });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('PAYMENT_AMOUNT_MISMATCH');
    expect((await Invoice.findById(invoice._id))?.status).toBe('unpaid');
    expect((await Enrollment.findById(enrollment._id))?.status).toBe('pending_payment');
    expect(await SessionLedger.countDocuments({ enrollmentId: enrollment._id })).toBe(0);
  });
  it('does not reuse one bank transaction for two different invoices', async () => {
    const one = await purchase(),
      two = await purchase();
    const confirm = (id: string) =>
      request(app)
        .post('/api/v1/payments/' + id + '/confirm')
        .auth(admin.token, { type: 'bearer' })
        .send({ transactionRef: 'VCB-REAL-204518', paidAmountVnd: 1000000 });
    expect((await confirm(one.payment.id)).status).toBe(200);
    expect((await confirm(two.payment.id)).status).toBe(409);
    expect(await SessionLedger.countDocuments({ type: 'purchase' })).toBe(1);
    const listed = await request(app).get('/api/v1/invoices').auth(admin.token, { type: 'bearer' });
    expect(
      listed.body.data.find((row: { id: string }) => row.id === invoiceId(one.invoice)),
    ).toMatchObject({
      studentName: 'Nguyễn Tài Tuấn Nghĩa',
      studentEmail: 'student@operations.example.com',
      sessionsCount: 10,
    });
  });
  const invoiceId = (invoice: { _id: unknown }) => String(invoice._id);
  it('previews unused tuition, blocks active lessons, then refunds once', async () => {
    const { invoice, enrollment } = await purchase(true);
    await SessionLedger.create({
      studentId: student.id,
      enrollmentId: enrollment._id,
      type: 'booking_debit',
      delta: -4,
      reason: 'Bốn buổi đã sử dụng',
    });
    const start = new Date(Date.now() + 86400000);
    const lesson = await Session.create({
      studentId: student.id,
      teacherId: teacher.id,
      enrollmentId: enrollment._id,
      title: 'Thực hành trình bày tiến độ',
      startAt: start,
      endAt: new Date(start.getTime() + 3600000),
      durationMinutes: 60,
      status: 'scheduled',
      isActive: true,
      roomCode: 'workplace-review',
      meetingProvider: 'manual_link',
      joinUrl: 'https://meet.google.com/example',
    });
    const preview = await request(app)
      .get('/api/v1/invoices/' + invoice.id + '/refund-preview')
      .auth(admin.token, { type: 'bearer' });
    expect(preview.body.data).toMatchObject({
      remainingSessions: 6,
      suggestedRefundVnd: 600000,
      activeSessions: 1,
      canRefund: false,
    });
    const refund = () =>
      request(app)
        .post('/api/v1/invoices/' + invoice.id + '/refund')
        .auth(admin.token, { type: 'bearer' })
        .send({ reason: 'Học viên thay đổi lịch làm việc' });
    expect((await refund()).status).toBe(409);
    await Session.updateOne(
      { _id: lesson._id },
      { $set: { isActive: false, status: 'cancelled_by_admin' } },
    );
    const result = await refund();
    expect(result.status).toBe(200);
    expect(result.body.data).toMatchObject({
      refundAmountVnd: 600000,
      deductedSessions: 6,
      remainingSessions: 0,
    });
    expect((await refund()).status).toBe(409);
    expect(
      await SessionLedger.countDocuments({ enrollmentId: enrollment._id, type: 'refund' }),
    ).toBe(1);
    const dashboard = await request(app)
      .get('/api/v1/dashboards/admin')
      .auth(admin.token, { type: 'bearer' });
    expect(dashboard.body.data.kpis).toMatchObject({
      monthlyReceivedVnd: 1000000,
      monthlyRefundedVnd: 600000,
      monthlyRevenueVnd: 400000,
    });
    expect((await Invoice.findById(invoice._id))?.refundAmountVnd).toBe(600000);
  });
  it('validates the entire settings batch before writing and audits a valid save', async () => {
    await Setting.create({ key: 'policies.cancelFreeHours', value: { hours: 12 } });
    const update = (hours: number) =>
      request(app)
        .put('/api/v1/settings/batch')
        .auth(admin.token, { type: 'bearer' })
        .send({
          updates: [
            { key: 'policies.cancelFreeHours', value: { hours: 24 } },
            { key: 'policies.rescheduleFreeHours', value: { hours } },
          ],
        });
    expect((await update(-1)).status).toBe(400);
    expect((await Setting.findOne({ key: 'policies.cancelFreeHours' }))?.value.hours).toBe(12);
    expect(await AuditLog.countDocuments({ action: 'setting.updated' })).toBe(0);
    expect((await update(24)).status).toBe(200);
    const logs = await request(app)
      .get('/api/v1/settings/audit-logs?entity=Setting')
      .auth(admin.token, { type: 'bearer' });
    expect(logs.body.data.items).toHaveLength(2);
    expect(logs.body.data.items[0].actorName).toBe('Quản trị đào tạo');
    expect(Number.isFinite(Date.parse(logs.body.data.items[0].createdAt))).toBe(true);
  });
  it('serializes concurrent payroll approval and pay without duplicate records', async () => {
    const payroll = await TeacherPayroll.create({
      teacherId: teacher.id,
      month: '2026-11',
      completedSessionsCount: 2,
      ratePerSessionVnd: 180000,
      grossVnd: 360000,
      netVnd: 360000,
      status: 'draft',
    });
    const advance = (action: string) =>
      request(app)
        .post('/api/v1/payrolls/' + payroll.id + '/' + action)
        .auth(admin.token, { type: 'bearer' })
        .send({});
    expect((await advance('pay')).status).toBe(409);
    const approvals = await Promise.all([advance('approve'), advance('approve')]);
    expect(approvals.map((result) => result.status).sort()).toEqual([200, 409]);
    const payments = await Promise.all([advance('pay'), advance('pay')]);
    expect(payments.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await AuditLog.countDocuments({ action: 'payroll.approved' })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'payroll.paid' })).toBe(1);
    expect(
      (
        await request(app)
          .patch('/api/v1/payrolls/' + payroll.id + '/adjustment')
          .auth(admin.token, { type: 'bearer' })
          .send({ bonusVnd: 1000 })
      ).status,
    ).toBe(409);
  });
  it('does not hide an older open quality issue behind recent resolved records', async () => {
    const open = await QualityAlert.create({
      type: 'report_overdue',
      severity: 'high',
      title: 'Thiếu nhận xét buổi học',
      detail: 'Buổi học chưa có nhận xét theo hạn nộp.',
      status: 'open',
      createdAt: new Date(Date.now() - 86400000),
    });
    await QualityAlert.insertMany(
      Array.from({ length: 12 }, (_, index) => ({
        type: 'report_overdue',
        severity: 'medium',
        title: 'Đã xử lý ' + index,
        detail: 'Giáo viên đã bổ sung nhận xét.',
        status: 'resolved',
      })),
    );
    const response = await request(app)
      .get('/api/v1/dashboards/admin')
      .auth(admin.token, { type: 'bearer' });
    expect(response.status).toBe(200);
    expect(response.body.data.kpis.openAlertsCount).toBe(1);
    expect(response.body.data.alerts.map((row: { id: string }) => row.id)).toContain(open.id);
    expect(
      response.body.data.alerts.every((row: { status: string }) => row.status !== 'resolved'),
    ).toBe(true);
  });
  it('preserves purchased entitlements when package terms change and requires a sellable package to publish', async () => {
    const { pkg, enrollment } = await purchase(true);
    const edit = await request(app)
      .patch('/api/v1/courses/packages/' + pkg.id)
      .auth(admin.token, { type: 'bearer' })
      .send({ priceVnd: 1500000, sessionsCount: 15, isActive: false });
    expect(edit.status).toBe(200);
    expect((await Enrollment.findById(enrollment._id))?.purchasedSessions).toBe(10);
    const published = await request(app)
      .patch('/api/v1/courses/' + pkg.courseId)
      .auth(admin.token, { type: 'bearer' })
      .send({ isPublished: true });
    expect(published.status).toBe(409);
  });
  it('denies finance, policy and payroll mutations to learners and teachers', async () => {
    const { invoice } = await purchase(true);
    for (const token of [student.token, teacher.token]) {
      expect(
        (
          await request(app)
            .get('/api/v1/invoices/' + invoice.id + '/refund-preview')
            .auth(token, { type: 'bearer' })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .put('/api/v1/settings/batch')
            .auth(token, { type: 'bearer' })
            .send({ updates: [] })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .post('/api/v1/payrolls/generate')
            .auth(token, { type: 'bearer' })
            .send({ month: '2026-11' })
        ).status,
      ).toBe(403);
    }
  });
});
