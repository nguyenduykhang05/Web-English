import { randomInt } from 'crypto';
import type { ClientSession } from 'mongoose';
import type {
  ConfirmManualPaymentInput,
  CreateEnrollmentInput,
  FreezeEnrollmentInput,
  RefundInvoiceInput,
  UserRole,
} from '@webenglish/shared';
import { withTransaction } from '../../../config/db.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { emitToAll } from '../../../realtime/bus.js';
import { Coupon } from '../../courses/models/coupon.model.js';
import { Course } from '../../courses/models/course.model.js';
import { CoursePackage } from '../../courses/models/coursePackage.model.js';
import { evaluateCouponDiscount } from '../../courses/services/course.service.js';
import { appendLedgerEntry, getEnrollmentBalance } from '../../ledger/services/ledger.service.js';
import { Invoice, type IInvoice } from '../../payments/models/invoice.model.js';
import { Payment, type IPayment } from '../../payments/models/payment.model.js';
import { getPaymentProvider, verifyVnpaySignature } from '../../payments/payment.provider.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { getBookingPolicies } from '../../settings/services/policy.service.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { User } from '../../users/models/user.model.js';
import { Enrollment, type IEnrollment } from '../models/enrollment.model.js';
import { getTeacherOccupancyMap, releaseExpiredEnrollmentHolds } from './exclusivity.helper.js';

function generateInvoiceCode(): string {
  const year = new Date().getUTCFullYear();
  const suffix = String(randomInt(1000, 9999));
  const tsTail = String(Date.now()).slice(-3);
  return `WE-INV-${year}-${suffix}${tsTail}`;
}

export async function createEnrollmentWithInvoice(
  input: CreateEnrollmentInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  const targetStudentId =
    actor.role === 'admin' && input.studentId ? input.studentId : actor.id;

  if (actor.role === 'teacher') {
    throw new AppError(403, 'FORBIDDEN', 'Teachers cannot create student enrollments');
  }

  await releaseExpiredEnrollmentHolds();

  const [studentUser, pkg, teacherUser, policies] = await Promise.all([
    User.findById(targetStudentId).select('fullName role').lean(),
    CoursePackage.findOne({ _id: input.packageId, isActive: true }).lean(),
    User.findOne({ _id: input.teacherId, role: 'teacher', status: 'active' })
      .select('fullName timezone')
      .lean(),
    getBookingPolicies(),
  ]);

  if (!studentUser || studentUser.role !== 'student') {
    throw new AppError(404, 'NOT_FOUND', 'Student account not found');
  }
  if (!pkg) {
    throw new AppError(404, 'NOT_FOUND', 'Course package not found or inactive');
  }
  if (!teacherUser) {
    throw new AppError(404, 'NOT_FOUND', 'Assigned teacher not found or inactive');
  }
  const reviewedProfile = await TeacherProfile.findOne({ userId: input.teacherId }).select('reviewStatus').lean();
  if (reviewedProfile?.reviewStatus && reviewedProfile.reviewStatus !== 'approved')
    throw new AppError(409, 'TEACHER_NOT_APPROVED', 'Giảng viên chưa được duyệt hồ sơ chuyên môn');

  // Ensure profile lock documents exist before entering transactional write-conflict guard
  await Promise.all([
    TeacherProfile.updateOne(
      { userId: input.teacherId },
      {
        $setOnInsert: {
          userId: input.teacherId,
          timezone: teacherUser.timezone ?? 'Asia/Ho_Chi_Minh',
          maxStudents: policies.defaultMaxStudentsPerTeacher,
        },
      },
      { upsert: true },
    ).catch((err: unknown) => {
      if ((err as { code?: number } | null)?.code !== 11000) throw err;
    }),
    StudentProfile.updateOne(
      { userId: targetStudentId },
      { $setOnInsert: { userId: targetStudentId, lifecycleStatus: 'lead' } },
      { upsert: true },
    ).catch((err: unknown) => {
      if ((err as { code?: number } | null)?.code !== 11000) throw err;
    }),
  ]);

  const subtotalVnd = pkg.priceVnd;
  let discountVnd = 0;
  let normalizedCoupon: string | undefined;

  if (input.couponCode) {
    const evaluated = await evaluateCouponDiscount(input.couponCode, subtotalVnd);
    discountVnd = evaluated.discountVnd;
    normalizedCoupon = evaluated.code;
  }

  const totalVnd = Math.max(0, subtotalVnd - discountVnd);
  const invoiceCode = generateInvoiceCode();
  const paymentMeta = await getPaymentProvider(input.paymentMethod).initiatePayment({
    invoiceCode,
    amountVnd: totalVnd,
    studentName: studentUser.fullName,
    clientIp: actor.ip,
  });

  const holdUntil = new Date(Date.now() + policies.enrollmentHoldMinutes * 60_000);

  const created = await withTransaction(async (session) => {
    const opts = session ? { session } : undefined;

    await Promise.all([
      TeacherProfile.findOneAndUpdate(
        { userId: input.teacherId },
        { $inc: { bookingLockSeq: 1 } },
        opts,
      ),
      StudentProfile.findOneAndUpdate(
        { userId: targetStudentId },
        { $inc: { bookingLockSeq: 1 } },
        opts,
      ),
    ]);

    const occupancyMap = await getTeacherOccupancyMap({
      teacherIds: [input.teacherId],
      viewerStudentId: targetStudentId,
      defaultMaxStudents: policies.defaultMaxStudentsPerTeacher,
      dbSession: session,
    });
    const occupancy = occupancyMap.get(input.teacherId);
    if (occupancy && !occupancy.isAvailableForPairing) {
      throw new AppError(
        409,
        'TEACHER_OCCUPIED',
        'Giảng viên này đã kín lịch 1-1 với học viên khác. Vui lòng chọn giảng viên đang còn trống.',
      );
    }

    const [enrollment] = await Enrollment.create(
      [
        {
          studentId: targetStudentId,
          teacherId: input.teacherId,
          courseId: pkg.courseId,
          packageId: pkg._id,
          couponCode: normalizedCoupon,
          status: 'pending_payment',
          purchasedSessions: pkg.sessionsCount,
          durationMinutes: pkg.durationMinutes,
          validityDays: pkg.validityDays,
          paymentHoldExpiresAt: holdUntil,
          notes: input.notes,
        },
      ],
      opts,
    );

    const [invoice] = await Invoice.create(
      [
        {
          invoiceCode,
          enrollmentId: enrollment._id,
          studentId: targetStudentId,
          packageId: pkg._id,
          subtotalVnd,
          discountVnd,
          totalVnd,
          couponCode: normalizedCoupon,
          status: 'unpaid',
        },
      ],
      opts,
    );

    const [payment] = await Payment.create(
      [
        {
          invoiceId: invoice._id,
          enrollmentId: enrollment._id,
          studentId: targetStudentId,
          provider: paymentMeta.provider,
          amountVnd: totalVnd,
          status: 'pending',
          paymentMeta: {
            bankName: paymentMeta.bankName,
            accountNumber: paymentMeta.accountNumber,
            accountHolder: paymentMeta.accountHolder,
            transferNote: paymentMeta.transferNote,
            vietQrImageUrl: paymentMeta.vietQrImageUrl,
            checkoutUrl: paymentMeta.checkoutUrl,
          },
        },
      ],
      opts,
    );

    await AuditLog.create(
      [
        {
          actorId: actor.id,
          action: 'enrollment.created',
          entity: 'Enrollment',
          entityId: String(enrollment._id),
          after: {
            studentId: targetStudentId,
            teacherId: input.teacherId,
            packageCode: pkg.code,
            invoiceCode,
            totalVnd,
            paymentHoldExpiresAt: holdUntil,
          },
          ip: actor.ip,
        },
      ],
      opts,
    );

    return {
      enrollment: {
        id: String(enrollment._id),
        status: enrollment.status,
        purchasedSessions: enrollment.purchasedSessions,
        durationMinutes: enrollment.durationMinutes,
        teacherId: enrollment.teacherId ? String(enrollment.teacherId) : undefined,
        teacherName: teacherUser.fullName,
        paymentHoldExpiresAt: holdUntil,
        remainingSessions: 0,
      },
      invoice: {
        id: String(invoice._id),
        invoiceCode: invoice.invoiceCode,
        subtotalVnd: invoice.subtotalVnd,
        discountVnd: invoice.discountVnd,
        totalVnd: invoice.totalVnd,
        status: invoice.status,
      },
      payment: {
        id: String(payment._id),
        provider: payment.provider,
        amountVnd: payment.amountVnd,
        status: payment.status,
        paymentMeta: payment.paymentMeta,
      },
    };
  });

  emitToAll('teachers:availability-updated', { teacherId: input.teacherId });
  return created;
}

async function finalizeConfirmedPaymentInSession(params: {
  payment: IPayment;
  invoice: IInvoice;
  enrollment: IEnrollment;
  session: ClientSession | null;
  confirmedBy?: string;
  transactionRef?: string;
  notes?: string;
  auditAction: string;
  ip?: string;
}) {
  const { payment, invoice, enrollment, session } = params;
  if (invoice.status === 'void' || enrollment.status === 'churned') {
    throw new AppError(409, 'ENROLLMENT_CANCELLED', 'Hoá đơn giữ chỗ đã huỷ hoặc quá hạn thanh toán');
  }
  if (enrollment.teacherId) {
    const policies = await getBookingPolicies();
    const tid = String(enrollment.teacherId);
    await TeacherProfile.findOneAndUpdate(
      { userId: tid },
      { $inc: { bookingLockSeq: 1 } },
      session ? { session } : undefined,
    );
    const occupancy = (
      await getTeacherOccupancyMap({
        teacherIds: [tid],
        viewerStudentId: String(enrollment.studentId),
        defaultMaxStudents: policies.defaultMaxStudentsPerTeacher,
        dbSession: session,
      })
    ).get(tid);
    if (occupancy && !occupancy.isAvailableForPairing) {
      throw new AppError(
        409,
        'TEACHER_OCCUPIED',
        'Giảng viên của đơn này đã được ghép cho học viên khác do hết hạn giữ chỗ.',
      );
    }
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + enrollment.validityDays * 24 * 60 * 60 * 1000);

  payment.status = 'confirmed';
  if (params.confirmedBy) {
    payment.confirmedBy = params.confirmedBy as unknown as typeof payment.confirmedBy;
  }
  payment.confirmedAt = now;
  if (params.transactionRef) payment.transactionRef = params.transactionRef;
  if (params.notes) payment.notes = params.notes;
  await payment.save({ session: session ?? undefined });

  invoice.status = 'paid';
  invoice.paidAt = now;
  await invoice.save({ session: session ?? undefined });

  enrollment.status = 'active';
  enrollment.activatedAt = now;
  enrollment.expiresAt = expiresAt;
  enrollment.paymentHoldExpiresAt = undefined;
  await enrollment.save({ session: session ?? undefined });

  // Single Source of Truth: append credit to SessionLedger (never mutate any balance counter)
  await appendLedgerEntry(
    {
      studentId: enrollment.studentId,
      enrollmentId: enrollment._id,
      type: 'purchase',
      delta: enrollment.purchasedSessions,
      reason: `Kích hoạt gói học qua hoá đơn ${invoice.invoiceCode}`,
      referenceType: 'Invoice',
      referenceId: String(invoice._id),
      actorId: params.confirmedBy,
    },
    session,
  );

  if (enrollment.couponCode) {
    await Coupon.updateOne(
      { code: enrollment.couponCode },
      { $inc: { usedCount: 1 } },
      session ? { session } : undefined,
    );
  }

  await StudentProfile.findOneAndUpdate(
    { userId: enrollment.studentId },
    { $set: { lifecycleStatus: 'active' } },
    { upsert: true, session: session ?? undefined },
  );

  await AuditLog.create(
    [
      {
        actorId: params.confirmedBy,
        action: params.auditAction,
        entity: 'Payment',
        entityId: String(payment._id),
        after: {
          invoiceCode: invoice.invoiceCode,
          enrollmentId: String(enrollment._id),
          creditedSessions: enrollment.purchasedSessions,
          provider: payment.provider,
        },
        ip: params.ip,
      },
    ],
    session ? { session } : undefined,
  );

  return getEnrollmentBalance(String(enrollment._id), session);
}

export async function confirmManualPayment(
  paymentId: string,
  input: ConfirmManualPaymentInput,
  adminActor: { id: string; ip?: string },
) {
  const result = await withTransaction(async (session) => {
    const payment = await Payment.findById(paymentId).session(session);
    if (!payment) {
      throw new AppError(404, 'NOT_FOUND', 'Payment not found');
    }
    if (payment.status === 'confirmed') {
      throw new AppError(409, 'ALREADY_CONFIRMED', 'Payment is already confirmed');
    }

    const invoice = await Invoice.findById(payment.invoiceId).session(session);
    const enrollment = await Enrollment.findById(payment.enrollmentId).session(session);
    if (!invoice || !enrollment) {
      throw new AppError(404, 'NOT_FOUND', 'Related invoice or enrollment missing');
    }

    const balance = await finalizeConfirmedPaymentInSession({
      payment,
      invoice,
      enrollment,
      session,
      confirmedBy: adminActor.id,
      transactionRef: input.transactionRef,
      notes: input.notes,
      auditAction: 'payment.confirmed',
      ip: adminActor.ip,
    });

    return {
      paymentId: String(payment._id),
      paymentStatus: payment.status,
      invoiceStatus: invoice.status,
      enrollmentId: String(enrollment._id),
      enrollmentStatus: enrollment.status,
      teacherId: enrollment.teacherId ? String(enrollment.teacherId) : undefined,
      remainingSessions: balance,
    };
  });

  emitToAll('teachers:availability-updated', { teacherId: result.teacherId });
  return result;
}

export async function handleVnpayIpn(rawParams: Record<string, unknown>, ip?: string) {
  if (!verifyVnpaySignature(rawParams)) {
    return { RspCode: '97', Message: 'Invalid Checksum' };
  }

  const txnRef = typeof rawParams.vnp_TxnRef === 'string' ? rawParams.vnp_TxnRef : '';
  const vnpAmount = Number(rawParams.vnp_Amount ?? 0);
  const responseCode = typeof rawParams.vnp_ResponseCode === 'string' ? rawParams.vnp_ResponseCode : '';
  const txStatus = typeof rawParams.vnp_TransactionStatus === 'string' ? rawParams.vnp_TransactionStatus : '';
  const vnpTransactionNo =
    typeof rawParams.vnp_TransactionNo === 'string' ? rawParams.vnp_TransactionNo : undefined;

  return withTransaction(async (session) => {
    const invoice = await Invoice.findOne({ invoiceCode: txnRef }).session(session);
    if (!invoice) {
      return { RspCode: '01', Message: 'Order not found' };
    }
    if (Math.round(invoice.totalVnd * 100) !== Math.round(vnpAmount)) {
      return { RspCode: '04', Message: 'Invalid Amount' };
    }

    const [payment, enrollment] = await Promise.all([
      Payment.findOne({ invoiceId: invoice._id }).session(session),
      Enrollment.findById(invoice.enrollmentId).session(session),
    ]);
    if (!payment || !enrollment) {
      return { RspCode: '01', Message: 'Order not found' };
    }
    if (payment.status === 'confirmed') {
      return { RspCode: '02', Message: 'Order already confirmed' };
    }

    if (responseCode === '00' && txStatus === '00') {
      await finalizeConfirmedPaymentInSession({
        payment,
        invoice,
        enrollment,
        session,
        transactionRef: vnpTransactionNo ?? `VNPAY-${txnRef}`,
        notes: 'VNPay Sandbox IPN Verified',
        auditAction: 'payment.vnpay_confirmed',
        ip,
      });
      emitToAll('teachers:availability-updated', {
        teacherId: enrollment.teacherId ? String(enrollment.teacherId) : undefined,
      });
      return { RspCode: '00', Message: 'Confirm Success' };
    }

    payment.status = 'failed';
    payment.notes = `VNPay error code: ${responseCode}`;
    await payment.save({ session: session ?? undefined });
    return { RspCode: '00', Message: 'Recorded Failed Payment' };
  });
}

export async function listEnrollmentsForActor(actor: { id: string; role: UserRole }) {
  await releaseExpiredEnrollmentHolds();

  const filter: Record<string, unknown> = {};
  if (actor.role === 'student') filter.studentId = actor.id;
  if (actor.role === 'teacher') filter.teacherId = actor.id;

  const list = await Enrollment.find(filter).sort({ createdAt: -1 }).lean();
  const teacherIds = Array.from(
    new Set(list.map((e) => (e.teacherId ? String(e.teacherId) : '')).filter(Boolean)),
  );
  const courseIds = Array.from(new Set(list.map((e) => String(e.courseId))));
  const packageIds = Array.from(new Set(list.map((e) => String(e.packageId))));

  const [teachers, courses, packages] = await Promise.all([
    teacherIds.length > 0 ? User.find({ _id: { $in: teacherIds } }).select('fullName').lean() : Promise.resolve([]),
    courseIds.length > 0 ? Course.find({ _id: { $in: courseIds } }).select('title').lean() : Promise.resolve([]),
    packageIds.length > 0
      ? CoursePackage.find({ _id: { $in: packageIds } }).select('name').lean()
      : Promise.resolve([]),
  ]);
  const teacherMap = new Map(teachers.map((t) => [String(t._id), t.fullName]));
  const courseMap = new Map(courses.map((c) => [String(c._id), c.title]));
  const packageMap = new Map(packages.map((p) => [String(p._id), p.name]));

  return Promise.all(
    list.map(async (e) => ({
      id: String(e._id),
      studentId: String(e.studentId),
      teacherId: e.teacherId ? String(e.teacherId) : undefined,
      teacherName: e.teacherId ? teacherMap.get(String(e.teacherId)) : undefined,
      courseId: String(e.courseId),
      courseTitle: courseMap.get(String(e.courseId)),
      packageId: String(e.packageId),
      packageName: packageMap.get(String(e.packageId)),
      status: e.status,
      purchasedSessions: e.purchasedSessions,
      durationMinutes: e.durationMinutes,
      remainingSessions: await getEnrollmentBalance(String(e._id)),
      activatedAt: e.activatedAt,
      expiresAt: e.expiresAt,
      paymentHoldExpiresAt: e.paymentHoldExpiresAt,
    })),
  );
}

export async function listInvoicesAndPayments(actor: { id: string; role: UserRole }) {
  if (actor.role === 'teacher') {
    throw new AppError(403, 'FORBIDDEN', 'Teachers cannot view invoices or payments');
  }

  await releaseExpiredEnrollmentHolds();

  const filter = actor.role === 'student' ? { studentId: actor.id } : {};
  const [invoices, payments] = await Promise.all([
    Invoice.find(filter).sort({ createdAt: -1 }).lean(),
    Payment.find(filter).sort({ createdAt: -1 }).lean(),
  ]);

  const enrollmentIds = Array.from(new Set(invoices.map((i) => String(i.enrollmentId))));
  const packageIds = Array.from(new Set(invoices.map((i) => String(i.packageId))));

  const [enrollments, packages] = await Promise.all([
    enrollmentIds.length > 0
      ? Enrollment.find({ _id: { $in: enrollmentIds } })
          .select('teacherId status paymentHoldExpiresAt')
          .lean()
      : Promise.resolve([]),
    packageIds.length > 0
      ? CoursePackage.find({ _id: { $in: packageIds } })
          .select('name sessionsCount')
          .lean()
      : Promise.resolve([]),
  ]);

  const teacherIds = Array.from(
    new Set(enrollments.map((e) => (e.teacherId ? String(e.teacherId) : '')).filter(Boolean)),
  );
  const teachers =
    teacherIds.length > 0
      ? await User.find({ _id: { $in: teacherIds } }).select('fullName').lean()
      : [];

  const paymentMap = new Map(payments.map((p) => [String(p.invoiceId), p]));
  const enrollmentMap = new Map(enrollments.map((e) => [String(e._id), e]));
  const packageMap = new Map(packages.map((p) => [String(p._id), p]));
  const teacherMap = new Map(teachers.map((t) => [String(t._id), t.fullName]));

  return invoices.map((inv) => {
    const p = paymentMap.get(String(inv._id));
    const enr = enrollmentMap.get(String(inv.enrollmentId));
    const pkg = packageMap.get(String(inv.packageId));
    const teacherId = enr?.teacherId ? String(enr.teacherId) : undefined;
    return {
      id: String(inv._id),
      invoiceCode: inv.invoiceCode,
      enrollmentId: String(inv.enrollmentId),
      studentId: String(inv.studentId),
      teacherId,
      teacherName: teacherId ? teacherMap.get(teacherId) : undefined,
      packageName: pkg?.name,
      sessionsCount: pkg?.sessionsCount,
      enrollmentStatus: enr?.status,
      paymentHoldExpiresAt: enr?.paymentHoldExpiresAt,
      subtotalVnd: inv.subtotalVnd,
      discountVnd: inv.discountVnd,
      totalVnd: inv.totalVnd,
      status: inv.status,
      paidAt: inv.paidAt,
      payment: p
        ? {
            id: String(p._id),
            provider: p.provider,
            status: p.status,
            amountVnd: p.amountVnd,
            paymentMeta: p.paymentMeta,
            confirmedAt: p.confirmedAt,
          }
        : undefined,
    };
  });
}

export async function refundInvoiceOrEnrollment(
  invoiceId: string,
  input: RefundInvoiceInput,
  adminActor: { id: string; ip?: string },
) {
  const refundResult = await withTransaction(async (session) => {
    const invoice = await Invoice.findById(invoiceId).session(session);
    if (!invoice) {
      throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
    }
    if (invoice.status === 'refunded') {
      throw new AppError(409, 'ALREADY_REFUNDED', 'Invoice has already been refunded');
    }
    if (invoice.status !== 'paid') {
      throw new AppError(409, 'INVALID_STATE', 'Only paid invoices can be refunded');
    }

    const refundAmountVnd = input.refundAmountVnd ?? invoice.totalVnd;
    if (refundAmountVnd > invoice.totalVnd) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Refund amount cannot exceed invoice total');
    }

    const [payment, enrollment] = await Promise.all([
      Payment.findOne({ invoiceId: invoice._id }).session(session),
      Enrollment.findById(invoice.enrollmentId).session(session),
    ]);

    if (!enrollment) {
      throw new AppError(404, 'NOT_FOUND', 'Related enrollment not found');
    }

    const remainingSessions = await getEnrollmentBalance(String(enrollment._id), session);
    if (remainingSessions > 0) {
      await appendLedgerEntry(
        {
          studentId: invoice.studentId,
          enrollmentId: enrollment._id,
          type: 'refund',
          delta: -remainingSessions,
          reason: `Hoàn tiền hoá đơn ${invoice.invoiceCode}: ${input.reason}`,
          referenceType: 'Invoice',
          referenceId: String(invoice._id),
          actorId: adminActor.id,
        },
        session,
      );
    }

    invoice.status = 'refunded';
    await invoice.save({ session: session ?? undefined });

    if (payment) {
      payment.status = 'refunded';
      payment.notes = `${payment.notes ? `${payment.notes} | ` : ''}Refund: ${input.reason}`;
      await payment.save({ session: session ?? undefined });
    }

    enrollment.status = 'churned';
    enrollment.cancelledAt = new Date();
    enrollment.cancelReason = input.reason;
    await enrollment.save({ session: session ?? undefined });

    await AuditLog.create(
      [
        {
          actorId: adminActor.id,
          action: 'invoice.refunded',
          entity: 'Invoice',
          entityId: String(invoice._id),
          after: {
            invoiceCode: invoice.invoiceCode,
            refundAmountVnd,
            deductedSessions: remainingSessions,
            reason: input.reason,
          },
          ip: adminActor.ip,
        },
      ],
      session ? { session } : undefined,
    );

    const newBalance = await getEnrollmentBalance(String(enrollment._id), session);
    return {
      invoiceId: String(invoice._id),
      invoiceStatus: invoice.status,
      enrollmentStatus: enrollment.status,
      refundAmountVnd,
      deductedSessions: remainingSessions,
      remainingSessions: newBalance,
      teacherId: enrollment.teacherId ? String(enrollment.teacherId) : undefined,
    };
  });

  emitToAll('teachers:availability-updated', { teacherId: refundResult.teacherId });
  return refundResult;
}

const MAX_FREEZE_DAYS_TOTAL = 30;

export async function freezeEnrollment(
  enrollmentId: string,
  input: FreezeEnrollmentInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  return withTransaction(async (session) => {
    const enrollment = await Enrollment.findById(enrollmentId).session(session);
    if (!enrollment) {
      throw new AppError(404, 'NOT_FOUND', 'Enrollment not found');
    }
    if (actor.role === 'teacher') {
      throw new AppError(403, 'FORBIDDEN', 'Teachers cannot freeze student enrollments');
    }
    if (actor.role === 'student' && String(enrollment.studentId) !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Access denied to freeze another student enrollment');
    }
    if (enrollment.status !== 'active') {
      throw new AppError(409, 'INVALID_STATE', 'Only active enrollments can be frozen');
    }

    const nextFrozenTotal = (enrollment.frozenDaysTotal ?? 0) + input.days;
    if (nextFrozenTotal > MAX_FREEZE_DAYS_TOTAL) {
      throw new AppError(
        400,
        'FREEZE_LIMIT_EXCEEDED',
        `Enrollment freeze duration cannot exceed ${MAX_FREEZE_DAYS_TOTAL} cumulative days`,
      );
    }

    const now = new Date();
    const extendMs = input.days * 86_400_000;
    enrollment.status = 'paused';
    enrollment.frozenDaysTotal = nextFrozenTotal;
    enrollment.freezeUntil = new Date(now.getTime() + extendMs);
    enrollment.expiresAt = new Date((enrollment.expiresAt ?? now).getTime() + extendMs);
    await enrollment.save({ session: session ?? undefined });

    await AuditLog.create(
      [
        {
          actorId: actor.id,
          action: 'enrollment.frozen',
          entity: 'Enrollment',
          entityId: String(enrollment._id),
          after: {
            days: input.days,
            frozenDaysTotal: nextFrozenTotal,
            freezeUntil: enrollment.freezeUntil,
            expiresAt: enrollment.expiresAt,
            reason: input.reason,
          },
          ip: actor.ip,
        },
      ],
      session ? { session } : undefined,
    );

    return {
      id: String(enrollment._id),
      status: enrollment.status,
      freezeUntil: enrollment.freezeUntil,
      expiresAt: enrollment.expiresAt,
      frozenDaysTotal: enrollment.frozenDaysTotal,
    };
  });
}

export async function unfreezeEnrollment(
  enrollmentId: string,
  actor: { id: string; role: UserRole; ip?: string },
) {
  return withTransaction(async (session) => {
    const enrollment = await Enrollment.findById(enrollmentId).session(session);
    if (!enrollment) {
      throw new AppError(404, 'NOT_FOUND', 'Enrollment not found');
    }
    if (actor.role === 'teacher') {
      throw new AppError(403, 'FORBIDDEN', 'Teachers cannot unfreeze student enrollments');
    }
    if (actor.role === 'student' && String(enrollment.studentId) !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Access denied to unfreeze another student enrollment');
    }
    if (enrollment.status !== 'paused') {
      throw new AppError(409, 'INVALID_STATE', 'Only paused enrollments can be unfrozen');
    }

    enrollment.status = 'active';
    enrollment.freezeUntil = undefined;
    await enrollment.save({ session: session ?? undefined });

    await AuditLog.create(
      [
        {
          actorId: actor.id,
          action: 'enrollment.unfrozen',
          entity: 'Enrollment',
          entityId: String(enrollment._id),
          after: { status: enrollment.status },
          ip: actor.ip,
        },
      ],
      session ? { session } : undefined,
    );

    return {
      id: String(enrollment._id),
      status: enrollment.status,
      expiresAt: enrollment.expiresAt,
    };
  });
}

export async function cancelPendingEnrollment(
  enrollmentId: string,
  actor: { id: string; role: UserRole; ip?: string },
) {
  const result = await withTransaction(async (session) => {
    const enrollment = await Enrollment.findById(enrollmentId).session(session);
    if (!enrollment) {
      throw new AppError(404, 'NOT_FOUND', 'Enrollment not found');
    }
    if (actor.role === 'teacher') {
      throw new AppError(403, 'FORBIDDEN', 'Teachers cannot cancel student enrollments');
    }
    if (actor.role === 'student' && String(enrollment.studentId) !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Access denied to cancel another student enrollment');
    }
    if (enrollment.status !== 'pending_payment') {
      throw new AppError(409, 'INVALID_STATE', 'Only pending payment enrollments can be cancelled');
    }

    const now = new Date();
    enrollment.status = 'churned';
    enrollment.cancelledAt = now;
    enrollment.cancelReason = 'Huỷ đơn giữ chỗ chưa thanh toán';
    await enrollment.save({ session: session ?? undefined });

    const sessionOpt = session ? { session } : undefined;
    await Promise.all([
      Invoice.updateMany(
        { enrollmentId: enrollment._id, status: 'unpaid' },
        { $set: { status: 'void' } },
        sessionOpt,
      ),
      Payment.updateMany(
        { enrollmentId: enrollment._id, status: 'pending' },
        { $set: { status: 'failed', notes: 'Người dùng huỷ đơn giữ chỗ' } },
        sessionOpt,
      ),
      AuditLog.create(
        [
          {
            actorId: actor.id,
            action: 'enrollment.cancelled',
            entity: 'Enrollment',
            entityId: String(enrollment._id),
            after: {
              teacherId: enrollment.teacherId ? String(enrollment.teacherId) : undefined,
              status: enrollment.status,
            },
            ip: actor.ip,
          },
        ],
        sessionOpt,
      ),
    ]);

    return {
      id: String(enrollment._id),
      status: enrollment.status,
      teacherId: enrollment.teacherId ? String(enrollment.teacherId) : undefined,
    };
  });

  emitToAll('teachers:availability-updated', { teacherId: result.teacherId });
  return result;
}
