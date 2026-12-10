import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import { Payment } from '../../payments/models/payment.model.js';
import { releaseExpiredEnrollmentHolds } from '../../enrollments/services/exclusivity.helper.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import mongoose from 'mongoose';
import { Homework } from '../../curriculum/models/homework.model.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { GrammarNode } from '../../grammar/models/grammarNode.model.js';
import { UserGrammarProgress } from '../../grammar/models/userGrammarProgress.model.js';
import { LearningPath } from '../../learningPaths/models/learningPath.model.js';
import { getStudentBalance } from '../../ledger/services/ledger.service.js';
import { Invoice } from '../../payments/models/invoice.model.js';
import { listPayrolls } from '../../payroll/services/payroll.service.js';
import { PracticeMediaLesson } from '../../practice/models/practiceMediaLesson.model.js';
import { UserVocabProgress } from '../../practice/models/userVocabProgress.model.js';
import {
  getTeacherQualityMetrics,
  listQualityAlerts,
} from '../../quality/services/quality.service.js';
import { ProgressSnapshot } from '../../reports/models/progressSnapshot.model.js';
import { SessionReport } from '../../reports/models/sessionReport.model.js';
import { SessionReview } from '../../reports/models/sessionReview.model.js';
import { Session } from '../../sessions/models/session.model.js';
import { ensureLiveDemoSessionWindow } from '../../sessions/services/session.service.js';
import { getBookingPolicies } from '../../settings/services/policy.service.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { User } from '../../users/models/user.model.js';
import { TeacherApplication } from '../../teachers/models/teacherApplication.model.js';
import { PlacementSubmission } from '../../learningPaths/models/placementSubmission.model.js';
import {
  estimateRemaining,
  loadLearningContext,
  measuredSkills,
} from '../../learningPaths/services/learningEvidence.service.js';
import { GOAL_SKILLS, SKILL_NAMES } from '../../learningPaths/services/personalization.helper.js';

export async function getStudentDashboard(studentId: string) {
  await ensureLiveDemoSessionWindow();
  const [remainingSessions, upcoming, completedSessions, profile, snapshots, reports] =
    await Promise.all([
      getStudentBalance(studentId),
      Session.find({
        studentId,
        status: { $in: ['in_progress', 'scheduled'] },
        isActive: true,
      })
        .sort({ startAt: 1 })
        .limit(5)
        .lean(),
      Session.find({ studentId, status: 'completed' })
        .sort({ endedAt: -1 })
        .limit(10)
        .select('_id title startAt endedAt endAt teacherId')
        .lean(),
      StudentProfile.findOne({ userId: studentId }).select('currentCefr skillScores goal weaknesses').lean(),
      ProgressSnapshot.find({ studentId }).sort({ capturedAt: 1 }).limit(12).lean(),
      SessionReport.find({ studentId }).sort({ submittedAt: -1 }).limit(5).lean(),
    ]);

  const completedIds = completedSessions.map((s) => s._id);
  const teacherIds = Array.from(
    new Set([
      ...upcoming.map((s) => String(s.teacherId)),
      ...completedSessions.map((s) => String(s.teacherId)),
    ]),
  );
  const [existingReviews, teachers] = await Promise.all([
    SessionReview.find({ sessionId: { $in: completedIds } })
      .select('sessionId')
      .lean(),
    teacherIds.length > 0
      ? User.find({ _id: { $in: teacherIds } }).select('fullName').lean()
      : Promise.resolve([]),
  ]);
  const teacherNameMap = new Map(teachers.map((t) => [String(t._id), t.fullName]));
  const reviewedSet = new Set(existingReviews.map((r) => String(r.sessionId)));
  const policies = await getBookingPolicies();
  const reviewCutoff = Date.now() - policies.reviewWindowDays * 86_400_000;

  const pendingReviewSessions = completedSessions.filter((s) => {
    const ended = (s.endedAt ?? s.endAt).getTime();
    return !reviewedSet.has(String(s._id)) && ended >= reviewCutoff;
  });

  const context = await loadLearningContext(studentId);
  const observed = measuredSkills(context);
  const resolvedCefr = context.evidence.some((item) => item.eligible && item.level)
    ? profile?.currentCefr ?? null
    : null;
  const targetCefrForQuery = resolvedCefr ?? 'A1';

  const [grammarNodes, grammarProgress, dueVocabCount, mediaMatch, latestPath] = await Promise.all([
    GrammarNode.find({ cefrLevel: targetCefrForQuery }).sort({ order: 1 }).limit(12).select('slug titleVi cefrLevel').lean(),
    UserGrammarProgress.find({ studentId, cefrLevel: targetCefrForQuery }).select('nodeSlug starsEarned').lean(),
    UserVocabProgress.countDocuments({ studentId, dueAt: { $lte: new Date() } }),
    PracticeMediaLesson.findOne({ cefrLevel: targetCefrForQuery, isPublished: true })
      .sort({ createdAt: -1 })
      .select('slug titleVi cefrLevel')
      .lean(),
    LearningPath.findOne({ studentId }).sort({ createdAt: -1 }).lean(),
  ]);

  const masteredSlugs = new Set(
    grammarProgress.filter((p) => (p.starsEarned ?? 0) >= 2).map((p) => p.nodeSlug),
  );
  const nextGrammar = grammarNodes.find((n) => !masteredSlugs.has(n.slug)) ?? grammarNodes[0];

  const weakestSkillKeys = [...observed]
    .sort((a, b) => (profile?.skillScores?.[a] ?? 0) - (profile?.skillScores?.[b] ?? 0))
    .slice(0, 2);
  const weakestLabels = [
    ...weakestSkillKeys.map((k) => SKILL_NAMES[k] ?? k),
    ...(profile?.weaknesses ?? []).slice(0, 2),
  ].slice(0, 3);

  const dailyTasks: {
    id: string;
    kind: 'grammar' | 'vocab' | 'audio';
    title: string;
    reason: string;
    href: string;
  }[] = [];

  if (dueVocabCount > 0) {
    dailyTasks.push({
      id: 'daily-vocab',
      kind: 'vocab',
      title: `Ôn ${dueVocabCount} thẻ từ vựng đến hạn`,
      reason: 'Củng cố từ vựng đã lưu từ các buổi học 1-1',
      href: '/student/vocab',
    });
  }
  if (nextGrammar) {
    dailyTasks.push({
      id: `daily-grammar-${nextGrammar.slug}`,
      kind: 'grammar',
      title: `Ngữ pháp ${nextGrammar.cefrLevel}: ${nextGrammar.titleVi}`,
      reason:
        weakestSkillKeys.includes('grammar')
          ? 'Ưu tiên củng cố kỹ năng Ngữ pháp đang yếu'
          : `Bám sát trình độ ${nextGrammar.cefrLevel} hiện tại của bạn`,
      href: `/student/vocab?tab=grammar&level=${nextGrammar.cefrLevel}`,
    });
  }
  if (mediaMatch) {
    dailyTasks.push({
      id: `daily-audio-${mediaMatch.slug}`,
      kind: 'audio',
      title: `Luyện nghe & nói: ${mediaMatch.titleVi.replace(/\s*\(VOA[^)]*\)/gi, '').trim()}`,
      reason: `Bài thực hành đúng bậc ${mediaMatch.cefrLevel}`,
      href: '/student/lab?tab=media',
    });
  }

  let paceForecast: {
    paceStatus: string;
    estimatedRemainingSessions: number;
    sessionsPerWeek: number;
    projectedDateIso: string | null;
    gainPerLesson: number | null;
  } | null = null;
  if (latestPath) {
    const goalSkills = GOAL_SKILLS[latestPath.goalType] ?? GOAL_SKILLS.other;
    const est = estimateRemaining(context, latestPath.targetCefr, goalSkills);
    const spw = Math.max(1, latestPath.sessionsPerWeek || 2);
    const remainingForGoal = Math.max(0, est.sessions);
    const weeksNeeded = remainingForGoal / spw;
    const projectedDateIso =
      remainingForGoal > 0
        ? new Date(Date.now() + Math.ceil(weeksNeeded * 7) * 86_400_000).toISOString()
        : null;
    paceForecast = {
      paceStatus: latestPath.paceStatus,
      estimatedRemainingSessions: remainingForGoal,
      sessionsPerWeek: spw,
      projectedDateIso,
      gainPerLesson: est.gainPerLesson ?? null,
    };
  }

  return {
    remainingSessions,
    currentCefr: resolvedCefr,
    goal: profile?.goal,
    skillScores: Object.fromEntries(['listening', 'speaking', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation']
      .map((skill) => [skill, observed.includes(skill as typeof observed[number]) ? profile?.skillScores[skill as typeof observed[number]] ?? 0 : 0])),
    measuredSkills: observed,
    personalizedPlan: {
      weakestSkills: weakestLabels,
      dailyTasks,
      paceForecast,
    },
    upcomingSessions: upcoming.map((s) => ({
      id: String(s._id),
      title: s.title,
      teacherId: String(s.teacherId),
      teacherName: teacherNameMap.get(String(s.teacherId)),
      startAt: s.startAt,
      endAt: s.endAt,
      startedAt: s.startedAt,
      teacherJoinedAt: s.teacherJoinedAt,
      studentJoinedAt: s.studentJoinedAt,
      durationMinutes: s.durationMinutes,
      status: s.status,
      meetingProvider: s.meetingProvider,
      joinUrl: s.joinUrl,
      roomCode: s.roomCode,
    })),
    pendingReviewSessions: pendingReviewSessions.map((s) => ({
      id: String(s._id),
      title: s.title,
      teacherName: teacherNameMap.get(String(s.teacherId)),
      startAt: s.startAt,
    })),
    recentReports: reports.map((r) => ({
      id: String(r._id),
      sessionId: String(r.sessionId),
      summary: r.summary,
      submittedAt: r.submittedAt,
    })),
    progressSnapshots: snapshots.filter((snapshot) => snapshot.rawRatings && snapshot.masteryEligible !== false).map((sp) => ({
      id: String(sp._id),
      overallScore: sp.overallScore,
      cefrLevel: sp.cefrLevel,
      capturedAt: sp.capturedAt,
    })),
  };
}

export async function getTeacherDashboard(teacherId: string) {
  await ensureLiveDemoSessionWindow();
  const teacherObjectId = new mongoose.Types.ObjectId(teacherId);
  const currentMonth = dayjs().format('YYYY-MM');

  const [upcoming, completed, metrics, payrolls, ungradedHomeworkCount, assignedStudentIds] =
    await Promise.all([
      Session.find({
        teacherId: teacherObjectId,
        status: { $in: ['in_progress', 'scheduled'] },
        isActive: true,
      })
        .sort({ startAt: 1 })
        .limit(10)
        .lean(),
      Session.find({ teacherId: teacherObjectId, status: 'completed' })
        .sort({ endedAt: -1 })
        .limit(30)
        .select('_id title studentId startAt endAt endedAt')
        .lean(),
      getTeacherQualityMetrics(teacherId),
      listPayrolls({ id: teacherId, role: 'teacher' }, { month: currentMonth }),
      Homework.countDocuments({ teacherId: teacherObjectId, status: 'submitted' }),
      Enrollment.distinct('studentId', {
        teacherId: teacherObjectId,
        status: { $in: ['active', 'paused', 'completed'] },
      }),
    ]);

  const studentIdsForLookup = Array.from(
    new Set([...upcoming.map((s) => String(s.studentId)), ...completed.map((s) => String(s.studentId))]),
  );
  const completedIds = completed.map((s) => s._id);
  const [submittedReports, studentUsers, assignedPaths] = await Promise.all([
    SessionReport.find({ sessionId: { $in: completedIds } })
      .select('sessionId')
      .lean(),
    studentIdsForLookup.length > 0
      ? User.find({ _id: { $in: studentIdsForLookup } })
          .select('fullName')
          .lean()
      : Promise.resolve([]),
    assignedStudentIds.length > 0
      ? LearningPath.find({ studentId: { $in: assignedStudentIds } })
          .select('milestones.status')
          .lean()
      : Promise.resolve([]),
  ]);

  const studentNameMap = new Map(studentUsers.map((u) => [String(u._id), u.fullName]));
  const submittedSet = new Set(submittedReports.map((r) => String(r.sessionId)));
  const proposedMilestonesCount = assignedPaths.reduce(
    (sum, p) => sum + p.milestones.filter((m) => m.status === 'proposed').length,
    0,
  );

  const policies = await getBookingPolicies();
  const pendingReports = completed
    .filter((s) => !submittedSet.has(String(s._id)))
    .map((s) => {
      const base = s.endedAt ?? s.endAt;
      const dueAt = new Date(base.getTime() + policies.reportDueHours * 3_600_000);
      return {
        sessionId: String(s._id),
        title: s.title,
        studentId: String(s.studentId),
        studentName: studentNameMap.get(String(s.studentId)),
        startAt: s.startAt,
        dueAt,
        overdue: Date.now() > dueAt.getTime(),
      };
    });

  return {
    metrics,
    upcomingSessions: upcoming.map((s) => ({
      id: String(s._id),
      title: s.title,
      studentId: String(s.studentId),
      studentName: studentNameMap.get(String(s.studentId)),
      startAt: s.startAt,
      endAt: s.endAt,
      startedAt: s.startedAt,
      teacherJoinedAt: s.teacherJoinedAt,
      studentJoinedAt: s.studentJoinedAt,
      durationMinutes: s.durationMinutes,
      status: s.status,
      meetingProvider: s.meetingProvider,
      joinUrl: s.joinUrl,
      roomCode: s.roomCode,
    })),
    pendingReports,
    ungradedHomeworkCount,
    proposedMilestonesCount,
    currentMonthPayroll: payrolls[0] ?? null,
  };
}

export async function getAdminDashboard() {
  dayjs.extend(utc);
  dayjs.extend(timezone);
  await releaseExpiredEnrollmentHolds();
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
  const monthStart = dayjs(now).tz('Asia/Ho_Chi_Minh').startOf('month').toDate();
  const refundsMonth = await AuditLog.aggregate<{ total: number }>([
    { $match: { action: 'invoice.refunded', createdAt: { $gte: monthStart, $lte: now }, 'after.refundAmountVnd': { $type: 'number' } } },
    { $group: { _id: null, total: { $sum: '$after.refundAmountVnd' } } },
  ]);
  const dayStart = dayjs(now).tz('Asia/Ho_Chi_Minh').startOf('day').toDate();
  const dayEnd = dayjs(now).tz('Asia/Ho_Chi_Minh').endOf('day').toDate();
  const todaySessionFilter = { startAt: { $lte: dayEnd }, endAt: { $gt: dayStart } };
  const [todaySessions, todaySessionsCount, pendingPaymentProofCount] = await Promise.all([
    Session.find(todaySessionFilter).sort({ startAt: 1 }).limit(8).lean(),
    Session.countDocuments(todaySessionFilter),
    Payment.countDocuments({ status: 'pending', 'paymentMeta.proofSubmittedAt': { $exists: true } }),
  ]);
  const participants = await User.find({ _id: { $in: todaySessions.flatMap(session => [session.studentId, session.teacherId]) } }).select('fullName').lean();
  const participantNames = new Map(participants.map(user => [String(user._id), user.fullName]));
  const teacherIds = await User.distinct('_id', { role: 'teacher', status: 'active' });
  const [pendingTeacherProfilesCount, unassignedPlacementsCount] = await Promise.all([
    TeacherApplication.countDocuments({ teacherId: { $in: teacherIds }, status: 'pending' }),
    PlacementSubmission.countDocuments({ status: 'submitted' }),
  ]);

  const [
    activeStudentsCount,
    activeTeachersCount,
    completed30d,
    paidInvoicesMonth,
    unpaidInvoicesCount,
    alertsSummary,
    recentCompletedSessions,
  ] = await Promise.all([
    User.countDocuments({ role: 'student', status: 'active' }),
    User.countDocuments({ role: 'teacher', status: 'active' }),
    Session.countDocuments({ status: 'completed', startAt: { $gte: thirtyDaysAgo } }),
    Invoice.aggregate<{ total: number }>([
      { $match: { status: { $in: ['paid', 'refunded'] }, paidAt: { $gte: monthStart, $lte: now } } },
      { $group: { _id: null, total: { $sum: '$totalVnd' } } },
    ]),
    Invoice.countDocuments({ status: 'unpaid' }),
    listQualityAlerts({ limit: 10, activeOnly: true }),
    Session.find({ status: 'completed', startAt: { $gte: thirtyDaysAgo } })
      .select('startAt')
      .lean(),
  ]);

  // Bucket 30d completed sessions into 4 weekly bins
  const weekBuckets = [0, 0, 0, 0];
  for (const s of recentCompletedSessions) {
    const daysAgo = Math.floor((now.getTime() - s.startAt.getTime()) / 86_400_000);
    const idx = Math.min(3, Math.max(0, 3 - Math.floor(daysAgo / 7)));
    weekBuckets[idx] += 1;
  }

  // Operational business & teaching quality analytics (conversion, renewal, retention, teacher ranking)
  const [trialStudentIds, paidEnrollmentCounts, activeEnrolledStudentIds, recentAttendedStudentIds, teachersList] =
    await Promise.all([
      Session.distinct('studentId', { isTrial: true, status: 'completed' }),
      Enrollment.aggregate<{ _id: unknown; count: number }>([
        { $match: { status: { $in: ['active', 'completed', 'paused'] } } },
        { $group: { _id: '$studentId', count: { $sum: 1 } } },
      ]),
      Enrollment.distinct('studentId', { status: 'active' }),
      Session.distinct('studentId', { status: 'completed', startAt: { $gte: thirtyDaysAgo } }),
      User.find({ _id: { $in: teacherIds } }).select('fullName').limit(10).lean(),
    ]);

  const paidStudentSet = new Set(paidEnrollmentCounts.map((r) => String(r._id)));
  const convertedTrials = trialStudentIds.filter((sid) => paidStudentSet.has(String(sid))).length;
  const trialConversionRate =
    trialStudentIds.length > 0 ? Math.round((convertedTrials / trialStudentIds.length) * 100) : null;

  const renewedStudents = paidEnrollmentCounts.filter((r) => r.count >= 2).length;
  const renewalRate =
    paidEnrollmentCounts.length > 0
      ? Math.round((renewedStudents / paidEnrollmentCounts.length) * 100)
      : null;

  const recentAttendedSet = new Set(recentAttendedStudentIds.map((sid) => String(sid)));
  const retainedActive = activeEnrolledStudentIds.filter((sid) =>
    recentAttendedSet.has(String(sid)),
  ).length;
  const activeRetentionRate =
    activeEnrolledStudentIds.length > 0
      ? Math.round((retainedActive / activeEnrolledStudentIds.length) * 100)
      : null;

  const teacherQualityRanking = await Promise.all(
    teachersList.map(async (t) => {
      const tid = String(t._id);
      const [metrics, noShowCount] = await Promise.all([
        getTeacherQualityMetrics(tid),
        Session.countDocuments({
          teacherId: tid,
          status: 'no_show_teacher',
          startAt: { $gte: thirtyDaysAgo },
        }),
      ]);
      return {
        teacherId: tid,
        teacherName: t.fullName,
        completedSessions: metrics.completedSessions,
        ratingAvg: metrics.ratingAvg,
        onTimeReportRate: metrics.onTimeReportRate,
        noShowCount,
      };
    }),
  );
  teacherQualityRanking.sort(
    (a, b) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0) || b.completedSessions - a.completedSessions,
  );

  return {
    kpis: {
      activeStudentsCount,
      activeTeachersCount,
      completedSessions30d: completed30d,
      monthlyRevenueVnd: (paidInvoicesMonth[0]?.total ?? 0) - (refundsMonth[0]?.total ?? 0),
      monthlyReceivedVnd: paidInvoicesMonth[0]?.total ?? 0,
      monthlyRefundedVnd: refundsMonth[0]?.total ?? 0,
      pendingInvoicesCount: unpaidInvoicesCount,
      openAlertsCount: alertsSummary.openCount,
      pendingTeacherProfilesCount,
      unassignedPlacementsCount,
      pendingPaymentProofCount,
      todaySessionsCount,
    },
    analytics: {
      trialConversionRate,
      renewalRate,
      activeRetentionRate,
      teacherQualityRanking,
    },
    weeklyThroughput: weekBuckets.map((count, i) => ({
      week: `Tuần ${i + 1}`,
      sessions: count,
    })),
    alerts: alertsSummary.items,
    todaySessions: todaySessions.map(session => ({ id: String(session._id), title: session.title, startAt: session.startAt, endAt: session.endAt, status: session.status, studentName: participantNames.get(String(session.studentId)), teacherName: participantNames.get(String(session.teacherId)) })),
    capturedAt: now,
  };
}
