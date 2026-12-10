import type { ClientSession } from 'mongoose';
import { emitToAll } from '../../../realtime/bus.js';
import { Invoice } from '../../payments/models/invoice.model.js';
import { Payment } from '../../payments/models/payment.model.js';
import { Session } from '../../sessions/models/session.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { Enrollment } from '../models/enrollment.model.js';

export type TeacherOccupancyStatus = 'available' | 'paired_with_you' | 'occupied';

export interface TeacherOccupancyInfo {
  teacherId: string;
  maxStudents: number;
  activeStudentsCount: number;
  otherStudentsCount: number;
  isPairedWithViewer: boolean;
  isAvailableForPairing: boolean;
  occupancyStatus: TeacherOccupancyStatus;
}

/**
 * Releases expired pending_payment enrollments whose hold window has elapsed,
 * voiding their unpaid invoices and freeing the locked 1-on-1 teacher capacity.
 */
export async function releaseExpiredEnrollmentHolds(
  now = new Date(),
  dbSession?: ClientSession | null,
): Promise<number> {
  const expired = await Enrollment.find({
    status: 'pending_payment',
    paymentHoldExpiresAt: { $lte: now },
  })
    .select('_id studentId teacherId')
    .session(dbSession ?? null)
    .lean();

  if (expired.length === 0) return 0;

  let releasedCount = 0;
  const sessionOpt = dbSession ? { session: dbSession } : undefined;

  for (const stub of expired) {
    const updated = await Enrollment.findOneAndUpdate(
      {
        _id: stub._id,
        status: 'pending_payment',
        paymentHoldExpiresAt: { $lte: now },
      },
      {
        $set: {
          status: 'churned',
          cancelledAt: now,
          cancelReason: 'Hết thời gian giữ chỗ thanh toán 1-1',
        },
      },
      { ...sessionOpt, new: true },
    );

    if (!updated) continue;
    releasedCount += 1;

    await Promise.all([
      Invoice.updateMany(
        { enrollmentId: updated._id, status: 'unpaid' },
        { $set: { status: 'void' } },
        sessionOpt,
      ),
      Payment.updateMany(
        { enrollmentId: updated._id, status: 'pending' },
        { $set: { status: 'failed', notes: 'Hết thời gian giữ chỗ thanh toán' } },
        sessionOpt,
      ),
      AuditLog.create(
        [
          {
            action: 'enrollment.hold_expired',
            entity: 'Enrollment',
            entityId: String(updated._id),
            after: {
              teacherId: updated.teacherId ? String(updated.teacherId) : undefined,
              studentId: String(updated.studentId),
            },
          },
        ],
        sessionOpt,
      ),
    ]);
  }

  if (releasedCount > 0 && !dbSession) {
    emitToAll('teachers:availability-updated', { releasedCount });
  }

  return releasedCount;
}

/**
 * Computes real-time 1-on-1 teacher pairing occupancy across active/paused enrollments,
 * non-expired pending_payment holds, and active standalone trials (when maxStudents === 1).
 */
export async function getTeacherOccupancyMap(params: {
  teacherIds: string[];
  viewerStudentId?: string;
  defaultMaxStudents: number;
  profileMaxMap?: Map<string, number>;
  dbSession?: ClientSession | null;
  now?: Date;
}): Promise<Map<string, TeacherOccupancyInfo>> {
  const {
    teacherIds,
    viewerStudentId,
    defaultMaxStudents,
    profileMaxMap,
    dbSession = null,
    now = new Date(),
  } = params;

  const result = new Map<string, TeacherOccupancyInfo>();
  if (teacherIds.length === 0) return result;

  let resolvedMaxMap = profileMaxMap;
  if (!resolvedMaxMap) {
    const profiles = await TeacherProfile.find({ userId: { $in: teacherIds } })
      .select('userId maxStudents')
      .session(dbSession)
      .lean();
    resolvedMaxMap = new Map(profiles.map((p) => [String(p.userId), p.maxStudents]));
  }

  const [occupyingEnrollments, activeTrials] = await Promise.all([
    Enrollment.find({
      teacherId: { $in: teacherIds },
      $or: [
        {
          status: { $in: ['active', 'paused'] },
          $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
        },
        {
          status: 'pending_payment',
          $or: [
            { paymentHoldExpiresAt: { $exists: false } },
            { paymentHoldExpiresAt: { $gt: now } },
          ],
        },
      ],
    })
      .select('teacherId studentId')
      .session(dbSession)
      .lean(),
    Session.find({
      teacherId: { $in: teacherIds },
      isTrial: true,
      isActive: true,
    })
      .select('teacherId studentId')
      .session(dbSession)
      .lean(),
  ]);

  const enrollmentSetByTeacher = new Map<string, Set<string>>();
  const trialSetByTeacher = new Map<string, Set<string>>();
  for (const tid of teacherIds) {
    enrollmentSetByTeacher.set(tid, new Set<string>());
    trialSetByTeacher.set(tid, new Set<string>());
  }

  for (const enr of occupyingEnrollments) {
    if (!enr.teacherId) continue;
    enrollmentSetByTeacher.get(String(enr.teacherId))?.add(String(enr.studentId));
  }
  for (const tr of activeTrials) {
    trialSetByTeacher.get(String(tr.teacherId))?.add(String(tr.studentId));
  }

  for (const tid of teacherIds) {
    const maxStudents = Math.max(1, resolvedMaxMap.get(tid) ?? defaultMaxStudents);
    const occupiedSet = new Set<string>(enrollmentSetByTeacher.get(tid) ?? []);
    // Standalone trials only reserve a whole-teacher roster seat when the teacher is explicitly capped at maxStudents === 1.
    // Under normal slot-based 1-on-1 scheduling (maxStudents > 1), trials lock only their exact time slot via Session overlap checks.
    if (maxStudents === 1) {
      for (const sid of trialSetByTeacher.get(tid) ?? []) {
        occupiedSet.add(sid);
      }
    }
    const activeStudentsCount = occupiedSet.size;
    const isPairedWithViewer = Boolean(viewerStudentId && occupiedSet.has(viewerStudentId));
    const otherStudentsCount = isPairedWithViewer
      ? Math.max(0, activeStudentsCount - 1)
      : activeStudentsCount;
    const isAvailableForPairing = otherStudentsCount < maxStudents;
    const occupancyStatus: TeacherOccupancyStatus = isPairedWithViewer
      ? 'paired_with_you'
      : isAvailableForPairing
        ? 'available'
        : 'occupied';

    result.set(tid, {
      teacherId: tid,
      maxStudents,
      activeStudentsCount,
      otherStudentsCount,
      isPairedWithViewer,
      isAvailableForPairing,
      occupancyStatus,
    });
  }

  return result;
}
