import type {
  CefrLevel,
  GoalType,
  StudentLifecycle,
  UpdateStudentProfileInput,
  UserRole,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { getStudentBalance } from '../../ledger/services/ledger.service.js';
import { SessionLedger } from '../../ledger/models/sessionLedger.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { buildCsvDocument } from '../../../utils/csv.js';
import { User } from '../../users/models/user.model.js';
import { StudentProfile, type IStudentProfile } from '../models/studentProfile.model.js';
import { PlacementSubmission } from '../../learningPaths/models/placementSubmission.model.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { env } from '../../../config/env.js';
import { Course } from '../../courses/models/course.model.js';
import { CoursePackage } from '../../courses/models/coursePackage.model.js';
import { getEnrollmentBalance } from '../../ledger/services/ledger.service.js';
import { LearningPath } from '../../learningPaths/models/learningPath.model.js';
import { SessionReport } from '../../reports/models/sessionReport.model.js';
import { Session } from '../../sessions/models/session.model.js';
import { applyStudentSkillUpdate } from '../../reports/services/skillMastery.helper.js';
import { hasExplicitGoalTarget } from '../../learningPaths/services/personalization.helper.js';
import { loadLearningContext, measuredSkills } from '../../learningPaths/services/learningEvidence.service.js';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function assertCanAccessStudent(
  studentUserId: string,
  actor: { id: string; role: UserRole },
) {
  if (actor.role === 'admin') return;
  if (actor.role === 'student' && actor.id === studentUserId) return;
  if (actor.role === 'teacher') {
    const assigned = await Enrollment.exists({
      studentId: studentUserId,
      teacherId: actor.id,
      status: { $in: ['active', 'paused', 'completed'] },
    });
    if (assigned) return;
  }
  throw new AppError(403, 'FORBIDDEN', 'Access denied to this student profile');
}

type StudentProfileShape = Pick<
  IStudentProfile,
  | '_id'
  | 'userId'
  | 'occupation'
  | 'isMinor'
  | 'guardian'
  | 'goal'
  | 'currentCefr'
  | 'skillScores'
  | 'favoriteTopics'
  | 'preferredSlots'
  | 'weaknesses'
  | 'lifecycleStatus'
  | 'leadSource'
  | 'consents'
  | 'internalNotes'
>;

async function formatStudentProfile(
  profile: StudentProfileShape,
  viewerRole: UserRole,
  remainingSessions: number,
  user?: { email: string; fullName: string; phone?: string; timezone: string; locale: string } | null,
) {
  const context = await loadLearningContext(String(profile.userId));
  const observed = measuredSkills(context);
  const base = {
    id: String(profile._id),
    userId: String(profile.userId),
    user: user ?? undefined,
    occupation: profile.occupation,
    isMinor: profile.isMinor,
    guardian: profile.guardian,
    goal: profile.goal,
    currentCefr: context.evidence.some((item) => item.eligible && item.level) ? profile.currentCefr ?? null : null,
    measuredSkills: observed,
    skillScores: Object.fromEntries(Object.entries(profile.skillScores).map(([skill, score]) => [skill, observed.includes(skill as typeof observed[number]) ? score : 0])),
    favoriteTopics: profile.favoriteTopics,
    preferredSlots: profile.preferredSlots,
    weaknesses: profile.weaknesses,
    lifecycleStatus: profile.lifecycleStatus,
    leadSource: profile.leadSource,
    consents: profile.consents,
    remainingSessions,
  };

  if (viewerRole === 'student') {
    return base;
  }
  return {
    ...base,
    internalNotes: profile.internalNotes,
  };
}

export async function getStudentProfile(
  studentUserId: string,
  actor: { id: string; role: UserRole },
) {
  await assertCanAccessStudent(studentUserId, actor);

  const user = await User.findById(studentUserId).select('email fullName phone timezone locale role').lean();
  if (!user || user.role !== 'student') {
    throw new AppError(404, 'NOT_FOUND', 'Student not found');
  }

  let profile = await StudentProfile.findOne({ userId: studentUserId }).lean();
  if (!profile) {
    await StudentProfile.create({ userId: studentUserId });
    profile = await StudentProfile.findOne({ userId: studentUserId }).lean();
  }
  if (!profile) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Failed to initialize student profile');
  }

  const remainingSessions = await getStudentBalance(studentUserId);
  return formatStudentProfile(profile, actor.role, remainingSessions, {
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    timezone: user.timezone,
    locale: user.locale,
  });
}

export async function updateStudentProfile(
  studentUserId: string,
  input: UpdateStudentProfileInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  await assertCanAccessStudent(studentUserId, actor);

  if (actor.role === 'student' && (input.lifecycleStatus !== undefined || input.internalNotes !== undefined ||
      input.currentCefr !== undefined || input.skillScores !== undefined || input.weaknesses !== undefined)) {
    throw new AppError(403, 'FORBIDDEN', 'Students cannot edit verified academic results, lifecycle status or internal notes');
  }

  const user = await User.findById(studentUserId).select('email fullName phone timezone locale role').lean();
  if (!user || user.role !== 'student') {
    throw new AppError(404, 'NOT_FOUND', 'Student not found');
  }

  let existing = await StudentProfile.findOne({ userId: studentUserId });
  if (!existing) {
    existing = await StudentProfile.create({ userId: studentUserId });
  }

  const before = {
    currentCefr: existing.currentCefr,
    lifecycleStatus: existing.lifecycleStatus,
    goalType: existing.goal?.goalType,
  };
  const previousObjective = JSON.stringify([existing.goal?.goalType, existing.goal?.targetScore]);

  if (input.occupation !== undefined) existing.occupation = input.occupation;
  if (input.isMinor !== undefined) existing.isMinor = input.isMinor;
  if (input.guardian !== undefined) existing.guardian = input.guardian;
  if (input.goal !== undefined) {
    existing.goal = {
      goalType: input.goal.goalType,
      targetScore: input.goal.targetScore,
      deadline: input.goal.deadline ? new Date(input.goal.deadline) : undefined,
      description: input.goal.description,
    };
  }
  if (input.currentCefr !== undefined) existing.currentCefr = input.currentCefr;
  if (input.skillScores !== undefined) {
    existing.skillScores = { ...existing.skillScores, ...input.skillScores };
  }
  if (input.favoriteTopics !== undefined) existing.favoriteTopics = input.favoriteTopics;
  if (input.preferredSlots !== undefined) existing.preferredSlots = input.preferredSlots;
  if (input.weaknesses !== undefined) existing.weaknesses = input.weaknesses;
  if (input.lifecycleStatus !== undefined) existing.lifecycleStatus = input.lifecycleStatus;
  if (input.leadSource !== undefined) existing.leadSource = input.leadSource;
  if (input.internalNotes !== undefined) existing.internalNotes = input.internalNotes;
  if (input.consents !== undefined) {
    existing.consents = {
      dataPrivacyAccepted: input.consents.dataPrivacyAccepted,
      aiProcessingAccepted: input.consents.aiProcessingAccepted,
      acceptedAt: new Date(),
    };
  }

  await existing.save();
  if (actor.role !== 'student' && (input.currentCefr !== undefined || input.skillScores !== undefined)) {
    await applyStudentSkillUpdate({ studentId: studentUserId, ratings: input.skillScores ?? {},
      alpha: 1, mode: 'replace', source: 'manual', cefrOverride: input.currentCefr, cefrAuthority: 'teacher',
      evidenceType: 'manual', evidenceKey: `staff-evaluation:${randomUUID()}` });
  }
  if (input.goal && existing.currentCefr && hasExplicitGoalTarget(input.goal.goalType, input.goal.targetScore) && previousObjective !== JSON.stringify([existing.goal?.goalType, existing.goal?.targetScore])) {
    const { generatePersonalizedPath } = await import('../../learningPaths/services/learningPath.service.js');
    const context = await loadLearningContext(studentUserId);
    if (context.evidence.some((item) => item.eligible && item.level))
      await generatePersonalizedPath({ studentId: studentUserId, goalType: input.goal.goalType }, actor, { objectiveChanged: true });
  }

  await AuditLog.create({
    actorId: actor.id,
    action: 'student.profile_updated',
    entity: 'StudentProfile',
    entityId: studentUserId,
    before,
    after: {
      currentCefr: existing.currentCefr,
      lifecycleStatus: existing.lifecycleStatus,
      goalType: existing.goal?.goalType,
    },
    ip: actor.ip,
  });

  const remainingSessions = await getStudentBalance(studentUserId);
  return formatStudentProfile(existing.toObject(), actor.role, remainingSessions, {
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    timezone: user.timezone,
    locale: user.locale,
  });
}

export async function listStudents(
  query: {
    lifecycleStatus?: StudentLifecycle;
    currentCefr?: CefrLevel;
    goalType?: GoalType;
    q?: string;
    page?: number;
    limit?: number;
  },
  actor: { id: string; role: UserRole },
) {
  if (actor.role === 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Students cannot list all student profiles');
  }

  const page = Math.max(1, Number(query.page ?? 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit ?? 20)));

  const userFilter: Record<string, unknown> = { role: 'student' };
  if (actor.role === 'teacher') {
    const teacherEnrollments = await Enrollment.find({
      teacherId: actor.id,
      status: { $in: ['active', 'paused', 'completed'] },
    })
      .select('studentId')
      .lean();
    const placements = await PlacementSubmission.find({ assignedTeacherId: actor.id,
      status: 'graded' }).select('studentId').lean();
    const assignedIds = [...new Set([...teacherEnrollments, ...placements].map((e) => e.studentId))];
    userFilter._id = { $in: assignedIds };
  }

  if (query.q && query.q.trim()) {
    const pattern = new RegExp(escapeRegex(query.q.trim()), 'i');
    userFilter.$or = [{ fullName: pattern }, { email: pattern }, { phone: pattern }];
  }

  const matchedUsers = await User.find(userFilter).select('email fullName phone timezone locale').lean();
  const matchedUserIds = matchedUsers.map((u) => u._id);
  const userMap = new Map(matchedUsers.map((u) => [String(u._id), u]));

  const profileFilter: Record<string, unknown> = { userId: { $in: matchedUserIds } };
  if (query.lifecycleStatus) profileFilter.lifecycleStatus = query.lifecycleStatus;
  if (query.currentCefr) profileFilter.currentCefr = query.currentCefr;
  if (query.goalType) profileFilter['goal.goalType'] = query.goalType;

  const [profiles, total] = await Promise.all([
    StudentProfile.find(profileFilter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    StudentProfile.countDocuments(profileFilter),
  ]);

  const items = await Promise.all(
    profiles.map(async (p) => {
      const uid = String(p.userId);
      const balance = await getStudentBalance(uid);
      const u = userMap.get(uid);
      return formatStudentProfile(
        p,
        actor.role,
        balance,
        u
          ? {
              email: u.email,
              fullName: u.fullName,
              phone: u.phone,
              timezone: u.timezone,
              locale: u.locale,
            }
          : null,
      );
    }),
  );

  return { items, meta: { page, limit, total } };
}

export async function getStudentTimeline(
  studentUserId: string,
  actor: { id: string; role: UserRole },
) {
  await assertCanAccessStudent(studentUserId, actor);

  const [audits, ledger, enrollments] = await Promise.all([
    AuditLog.find({ entityId: studentUserId }).sort({ createdAt: -1 }).limit(30).lean(),
    SessionLedger.find({ studentId: studentUserId }).sort({ createdAt: -1 }).limit(30).lean(),
    Enrollment.find({ studentId: studentUserId }).sort({ createdAt: -1 }).limit(15).lean(),
  ]);

  return {
    audits: audits.map((a) => ({
      id: String(a._id),
      action: a.action,
      entity: a.entity,
      after: a.after,
    })),
    ledger: ledger.map((l) => ({
      id: String(l._id),
      type: l.type,
      delta: l.delta,
      reason: l.reason,
    })),
    enrollments: enrollments.map((e) => ({
      id: String(e._id),
      status: e.status,
      purchasedSessions: e.purchasedSessions,
      activatedAt: e.activatedAt,
    })),
  };
}

export async function exportStudentsCsv(actor: { id: string; role: UserRole }): Promise<string> {
  if (actor.role !== 'admin') {
    throw new AppError(403, 'FORBIDDEN', 'Only admins can export student directory');
  }
  const res = await listStudents({ page: 1, limit: 500 }, actor);
  const header = ['StudentId', 'FullName', 'Email', 'CEFR', 'Goal', 'Lifecycle', 'RemainingSessions'];
  const rows = res.items.map((item) => [
    item.userId,
    item.user?.fullName ?? '',
    item.user?.email ?? '',
    item.currentCefr,
    item.goal?.goalType ?? '',
    item.lifecycleStatus,
    item.remainingSessions,
  ]);

  return buildCsvDocument(header, rows);
}

/**
 * Generates or rotates a read-only parent/guardian share token for a student's progress report.
 */
export async function generateGuardianAccessLink(
  studentUserId: string,
  rotate: boolean,
  actor: { id: string; role: UserRole; ip?: string },
) {
  if (actor.role !== 'admin' && !(actor.role === 'student' && actor.id === studentUserId)) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tạo liên kết phụ huynh cho học viên này');
  }

  let profile = await StudentProfile.findOne({ userId: studentUserId });
  if (!profile) {
    profile = await StudentProfile.create({ userId: studentUserId });
  }

  if (rotate || !profile.guardianAccessToken) {
    profile.guardianAccessToken = randomBytes(24).toString('hex');
    await profile.save();
    await AuditLog.create({
      actorId: actor.id,
      action: 'student.guardian_link_generated',
      entity: 'StudentProfile',
      entityId: String(profile._id),
      after: { studentUserId, rotated: rotate },
      ip: actor.ip,
    });
  }

  return {
    token: profile.guardianAccessToken,
    shareUrl: `${env.WEB_URL}/parent/${profile.guardianAccessToken}`,
  };
}

/**
 * Public read-only parent/guardian dashboard view gated by unguessable 48-hex-char token.
 */
export async function getPublicParentReportByToken(token: string) {
  const clean = token.trim();
  if (!/^[a-f0-9]{32,128}$/i.test(clean)) {
    throw new AppError(404, 'NOT_FOUND', 'Liên kết báo cáo phụ huynh không hợp lệ');
  }

  const profile = await StudentProfile.findOne({ guardianAccessToken: clean })
    .select('userId currentCefr skillScores weaknesses goal isMinor guardian')
    .lean();
  if (!profile) {
    throw new AppError(404, 'NOT_FOUND', 'Liên kết báo cáo phụ huynh không tồn tại hoặc đã bị đổi');
  }

  const studentId = String(profile.userId);
  const [studentUser, path, enrollments, sessions, reports] = await Promise.all([
    User.findById(studentId).select('fullName timezone').lean(),
    LearningPath.findOne({ studentId }).sort({ createdAt: -1 }).lean(),
    Enrollment.find({ studentId, status: { $in: ['active', 'paused', 'completed'] } })
      .sort({ createdAt: -1 })
      .limit(6)
      .lean(),
    Session.find({ studentId }).sort({ startAt: -1 }).limit(100).lean(),
    SessionReport.find({ studentId }).sort({ submittedAt: -1 }).limit(8).lean(),
  ]);

  if (!studentUser) {
    throw new AppError(404, 'NOT_FOUND', 'Student not found');
  }

  const teacherIds = Array.from(
    new Set([
      ...enrollments.map((e) => (e.teacherId ? String(e.teacherId) : '')),
      ...sessions.map((s) => String(s.teacherId)),
      ...reports.map((r) => String(r.teacherId)),
    ].filter(Boolean)),
  );
  const courseIds = Array.from(new Set(enrollments.map((e) => String(e.courseId))));
  const packageIds = Array.from(new Set(enrollments.map((e) => String(e.packageId))));

  const [teachers, courses, packages] = await Promise.all([
    teacherIds.length > 0 ? User.find({ _id: { $in: teacherIds } }).select('fullName').lean() : Promise.resolve([]),
    courseIds.length > 0 ? Course.find({ _id: { $in: courseIds } }).select('title').lean() : Promise.resolve([]),
    packageIds.length > 0 ? CoursePackage.find({ _id: { $in: packageIds } }).select('name').lean() : Promise.resolve([]),
  ]);
  const teacherMap = new Map(teachers.map((t) => [String(t._id), t.fullName]));
  const courseMap = new Map(courses.map((c) => [String(c._id), c.title]));
  const packageMap = new Map(packages.map((p) => [String(p._id), p.name]));

  const context = await loadLearningContext(studentId);
  const observed = measuredSkills(context);

  const now = new Date();
  const upcomingSessions = sessions
    .filter((s) => (s.status === 'scheduled' || s.status === 'in_progress') && s.isActive && s.endAt > now)
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .slice(0, 6)
    .map((s) => ({
      id: String(s._id),
      title: s.title,
      teacherName: teacherMap.get(String(s.teacherId)) ?? 'Giảng viên 1-1',
      startAt: s.startAt,
      endAt: s.endAt,
      durationMinutes: s.durationMinutes,
      status: s.status,
    }));

  const completedCount = sessions.filter((s) => s.status === 'completed').length;
  const missedCount = sessions.filter(
    (s) => s.status === 'no_show_student' || s.status.startsWith('cancelled_by_student'),
  ).length;
  const scheduledCount = sessions.filter((s) => s.status === 'scheduled' || s.status === 'in_progress').length;
  const totalStudyMinutes = sessions
    .filter((s) => s.status === 'completed')
    .reduce((sum, s) => sum + (s.durationMinutes || 45), 0);

  const enrollmentSummaries = await Promise.all(
    enrollments.map(async (e) => ({
      id: String(e._id),
      courseTitle: courseMap.get(String(e.courseId)) ?? 'Khóa học 1-1',
      packageName: packageMap.get(String(e.packageId)) ?? 'Gói 1-1',
      teacherName: e.teacherId ? teacherMap.get(String(e.teacherId)) : undefined,
      status: e.status,
      purchasedSessions: e.purchasedSessions,
      remainingSessions: await getEnrollmentBalance(String(e._id)),
      expiresAt: e.expiresAt,
    })),
  );

  return {
    studentName: studentUser.fullName,
    timezone: studentUser.timezone || 'Asia/Ho_Chi_Minh',
    guardianName: profile.guardian?.fullName,
    currentCefr: context.evidence.some((i) => i.eligible && i.level) ? profile.currentCefr ?? null : null,
    targetCefr: path?.targetCefr ?? null,
    goal: profile.goal,
    paceStatus: path?.paceStatus ?? null,
    measuredSkills: observed,
    skillScores: Object.fromEntries(
      ['listening', 'speaking', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'].map(
        (skill) => [
          skill,
          observed.includes(skill as typeof observed[number])
            ? profile.skillScores[skill as typeof observed[number]] ?? 0
            : 0,
        ],
      ),
    ),
    weaknesses: profile.weaknesses ?? [],
    attendance: {
      completed: completedCount,
      missed: missedCount,
      scheduled: scheduledCount,
      totalStudyMinutes,
    },
    upcomingSessions,
    enrollments: enrollmentSummaries,
    recentReports: reports.map((r) => ({
      id: String(r._id),
      sessionId: String(r.sessionId),
      teacherName: teacherMap.get(String(r.teacherId)) ?? 'Giảng viên 1-1',
      summary: r.summary,
      strengths: r.strengths,
      weaknesses: r.weaknesses,
      nextFocus: r.nextFocus,
      homeworkSuggestion: r.homeworkSuggestion,
      submittedAt: r.submittedAt,
    })),
  };
}
