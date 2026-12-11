import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import { withTransaction } from '../../../config/db.js';
import { env } from '../../../config/env.js';
import type {
  CreateSessionReportInput,
  CreateSessionReviewInput,
  SkillKey,
  UserRole,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import { Homework } from '../../curriculum/models/homework.model.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { UserVocabProgress } from '../../practice/models/userVocabProgress.model.js';
import { createQualityAlertIdempotent } from '../../quality/services/quality.service.js';
import { Session } from '../../sessions/models/session.model.js';
import { assertSessionAccess } from '../../sessions/services/session.service.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { getBookingPolicies } from '../../settings/services/policy.service.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { User } from '../../users/models/user.model.js';
import { ProgressSnapshot } from '../models/progressSnapshot.model.js';
import { SessionReport } from '../models/sessionReport.model.js';
import { SessionReview } from '../models/sessionReview.model.js';
import { applyStudentSkillUpdate } from './skillMastery.helper.js';
import { proposePathRecalculation } from '../../learningPaths/services/pathRevision.service.js';
import { LearningPath } from '../../learningPaths/models/learningPath.model.js';
import { loadLearningContext, measuredSkills } from '../../learningPaths/services/learningEvidence.service.js';

dayjs.extend(utc);
dayjs.extend(timezone);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSessionReportEmailContent(params: {
  studentName: string;
  teacherName: string;
  sessionTitle: string;
  localTimeLabel: string;
  summary: string;
  strengths: string[];
  weaknesses: string[];
  nextFocus?: string;
  homeworkSuggestion?: string;
  vocabItems: { term: string; correction: string; contextNote?: string }[];
}): { text: string; html: string } {
  const strengthsLine = params.strengths.length > 0 ? params.strengths.join('; ') : 'Tiếp tục duy trì tinh thần học tập tích cực';
  const weaknessesLine = params.weaknesses.length > 0 ? params.weaknesses.join('; ') : 'Không ghi nhận lỗi lớn';
  const progressUrl = `${env.WEB_URL}/student/progress`;

  const textLines = [
    `Xin chào ${params.studentName},`,
    `Giáo viên ${params.teacherName} vừa gửi báo cáo buổi học "${params.sessionTitle}" (${params.localTimeLabel}).`,
    '',
    `Tóm tắt: ${params.summary}`,
    `Điểm mạnh: ${strengthsLine}`,
    `Cần cải thiện: ${weaknessesLine}`,
    ...(params.nextFocus ? [`Trọng tâm buổi tới: ${params.nextFocus}`] : []),
    ...(params.homeworkSuggestion ? [`Gợi ý luyện tập: ${params.homeworkSuggestion}`] : []),
    ...(params.vocabItems.length > 0
      ? [
          `Ghi chú từ vựng / sửa lỗi (${params.vocabItems.length}):`,
          ...params.vocabItems.slice(0, 8).map((v) => `  - ${v.term} -> ${v.correction}`),
        ]
      : []),
    '',
    `Xem chi tiết tiến độ: ${progressUrl}`,
  ];

  const html = `
<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;color:#111827;line-height:1.6;">
  <div style="padding:18px 22px;background:#0D8575;color:#ffffff;border-radius:10px 10px 0 0;">
    <p style="margin:0;font-size:12px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.9;">WebEnglish 1-1 · Báo cáo sau buổi học</p>
    <h2 style="margin:6px 0 0;font-size:19px;">${escapeHtml(params.sessionTitle)}</h2>
  </div>
  <div style="padding:20px 22px;border:1px solid #E2E5EB;border-top:0;border-radius:0 0 10px 10px;background:#ffffff;">
    <p style="margin:0 0 12px;">Xin chào <strong>${escapeHtml(params.studentName)}</strong>,</p>
    <p style="margin:0 0 14px;color:#4B5563;">Giáo viên <strong>${escapeHtml(params.teacherName)}</strong> vừa gửi nhận xét cho buổi học lúc <strong>${escapeHtml(params.localTimeLabel)}</strong>.</p>
    <div style="padding:12px 14px;background:#F4F5F7;border-radius:8px;margin-bottom:14px;">
      <strong style="display:block;margin-bottom:4px;">Tóm tắt buổi học</strong>
      <span>${escapeHtml(params.summary)}</span>
    </div>
    <p style="margin:0 0 8px;"><strong>Điểm mạnh:</strong> ${escapeHtml(strengthsLine)}</p>
    <p style="margin:0 0 8px;"><strong>Cần cải thiện:</strong> ${escapeHtml(weaknessesLine)}</p>
    ${params.nextFocus ? `<p style="margin:0 0 8px;"><strong>Trọng tâm buổi tới:</strong> ${escapeHtml(params.nextFocus)}</p>` : ''}
    ${params.homeworkSuggestion ? `<p style="margin:0 0 12px;"><strong>Gợi ý bài tập:</strong> ${escapeHtml(params.homeworkSuggestion)}</p>` : ''}
    ${
      params.vocabItems.length > 0
        ? `<div style="margin:12px 0;padding-top:10px;border-top:1px solid #E2E5EB;">
            <strong>Ghi chú từ vựng &amp; sửa lỗi (${params.vocabItems.length})</strong>
            <ul style="margin:6px 0 0;padding-left:18px;color:#374151;">
              ${params.vocabItems
                .slice(0, 8)
                .map((v) => `<li><strong>${escapeHtml(v.term)}</strong> → ${escapeHtml(v.correction)}</li>`)
                .join('')}
            </ul>
          </div>`
        : ''
    }
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(progressUrl)}" style="display:inline-block;padding:10px 18px;background:#0D8575;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Xem hồ sơ tiến bộ</a>
    </p>
  </div>
</div>`.trim();

  return { text: textLines.join('\n'), html };
}

export async function submitOrUpdateSessionReport(
  sessionId: string,
  input: CreateSessionReportInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  const session = await Session.findById(sessionId).lean();
  if (!session) {
    throw new AppError(404, 'NOT_FOUND', 'Session not found');
  }
  if (actor.role === 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Students cannot write teacher session reports');
  }
  if (actor.role === 'teacher' && String(session.teacherId) !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'You are not the assigned teacher for this session');
  }
  if (session.status !== 'completed') {
    throw new AppError(409, 'INVALID_STATE', 'Reports can only be submitted after session completion');
  }
  const expected = new Set((session.learningGoals ?? []).map((g) => g.code));
  const outcomes = input.goalOutcomes ?? [];
  if (expected.size && (outcomes.length !== expected.size || new Set(outcomes.map((g) => g.code)).size !== expected.size
      || outcomes.some((g) => !expected.has(g.code)))) {
    throw new AppError(400, 'GOAL_EVALUATION_REQUIRED', 'Hãy đánh giá đủ từng mục tiêu đã đăng ký của buổi học');
  }

  const policies = await getBookingPolicies();
  const now = new Date();
  const baseEndedAt = session.endedAt ?? session.endAt;
  const dueAt = new Date(baseEndedAt.getTime() + policies.reportDueHours * 3_600_000);

  const { report, progressUpdate, wasExisting, vocabItems } = await withTransaction(async (dbSession) => {
    const existing = await SessionReport.findOne({ sessionId }).session(dbSession);
    const previousRatings = existing?.skillRatings ? JSON.stringify(existing.skillRatings) : undefined;
    const priorRatings = existing?.skillRatings ? JSON.parse(JSON.stringify(existing.skillRatings)) as typeof existing.skillRatings : undefined;
    const previousOutcomes = existing?.goalOutcomes?.map((g) => ({ code: g.code, status: g.status })) ?? [];
    if (existing) {
      const hoursSinceSubmitted = (now.getTime() - existing.submittedAt.getTime()) / 3_600_000;
      if (actor.role !== 'admin' && hoursSinceSubmitted > policies.reportEditWindowHours) {
        throw new AppError(
          403,
          'REPORT_EDIT_EXPIRED',
          `Reports can only be edited within ${policies.reportEditWindowHours} hours after submission`,
        );
      }
    }

    const vocabItems =
      input.vocabItems && input.vocabItems.length > 0
        ? input.vocabItems
        : session.quickNotes.map((q) => ({
            term: q.term,
            correction: q.correction,
            contextNote: q.contextNote,
          }));

    let report;
    if (existing) {
      existing.summary = input.summary;
      existing.strengths = input.strengths;
      existing.weaknesses = input.weaknesses;
      existing.nextFocus = input.nextFocus;
      existing.homeworkSuggestion = input.homeworkSuggestion;
      if (input.skillRatings) existing.skillRatings = input.skillRatings;
      if (input.engagementRating !== undefined) existing.engagementRating = input.engagementRating;
      existing.vocabItems = vocabItems;
      existing.lastEditedAt = now;
      existing.goalOutcomes = outcomes;
      report = await existing.save({ session: dbSession });
    } else {
      report = await new SessionReport({
        sessionId,
        teacherId: session.teacherId,
        studentId: session.studentId,
        summary: input.summary,
        strengths: input.strengths,
        weaknesses: input.weaknesses,
        nextFocus: input.nextFocus,
        homeworkSuggestion: input.homeworkSuggestion,
        skillRatings: input.skillRatings,
        engagementRating: input.engagementRating,
        vocabItems,
        submittedAt: now,
        dueAt,
        submittedOnTime: now <= dueAt,
        goalOutcomes: outcomes,
      }).save({ session: dbSession });
    }

    let progressUpdate: Awaited<ReturnType<typeof applyStudentSkillUpdate>> | undefined;
    for (const goal of (session.learningGoals ?? []).filter((item) => item.code.startsWith('stage:'))) {
        const stageId = goal.code.slice('stage:'.length);
        const path = await LearningPath.findOne({ studentId: session.studentId, 'milestones.id': stageId }).session(dbSession);
        const stage = path?.milestones.find((item) => item.id === stageId);
        if (path && stage && (stage.status === 'pending' || stage.status === 'in_progress')) {
          const observations = await SessionReport.find({ studentId: session.studentId,
            goalOutcomes: { $elemMatch: { code: goal.code, status: { $ne: 'not_observed' } } } }).session(dbSession).lean();
          const attended = await Session.find({ _id: { $in: observations.map((r) => r.sessionId) }, status: 'completed' }).select('_id').session(dbSession).lean();
          const validIds = new Set(attended.map((s) => String(s._id)));
          const counted = observations.filter((r) => validIds.has(String(r.sessionId)));
          if (stage.legacyCompletedSessions === undefined) {
            const others = counted.filter((r) => String(r._id) !== String(report._id)).length;
            const wasObserved = existing && previousOutcomes.some((g) => g.code === goal.code && g.status !== 'not_observed') ? 1 : 0;
            stage.legacyCompletedSessions = Math.max(0, stage.completedSessions - others - wasObserved);
          }
          const total = stage.legacyCompletedSessions + counted.length;
          if (stage.completedSessions !== total) {
            stage.completedSessions = total; stage.status = total > 0 ? 'in_progress' : 'pending';
            path.revision = (path.revision ?? 0) + 1;
            await path.save({ session: dbSession });
          }
        }
    }
    if (input.skillRatings && Object.keys(input.skillRatings).length > 0) {
      // Re-saving an unchanged report must not repeatedly blend the same scores.
      const unchanged = existing && previousRatings === JSON.stringify(input.skillRatings);
      if (!unchanged) {
        progressUpdate = await applyStudentSkillUpdate({
          studentId: String(session.studentId),
          sessionId,
          ratings: input.skillRatings,
          alpha: policies.skillEmaAlpha,
          source: 'report',
          priorRatings,
          observedAt: session.endAt,
          mode: 'ema',
          session: dbSession,
        });
      }
    }
    return { report, progressUpdate, wasExisting: Boolean(existing), vocabItems };
  });
  if (outcomes.length || progressUpdate) {
    const observed = outcomes.filter((g) => g.status !== 'not_observed');
    const progress = observed.length ? observed.reduce((sum, g) => sum + (g.status === 'achieved' ? 100 : g.status === 'partial' ? 50 : 0), 0) / observed.length : undefined;
    const evidenceKey = createHash('sha256').update(JSON.stringify({ ratings: input.skillRatings, outcomes })).digest('hex').slice(0, 16);
    await proposePathRecalculation(String(session.studentId), `report:${sessionId}:${evidenceKey}`,
      `Đánh giá buổi học: ${input.summary}`, progress);
  }

  await AuditLog.create({
    actorId: actor.id,
    action: wasExisting ? 'session_report.updated' : 'session_report.submitted',
    entity: 'SessionReport',
    entityId: String(report._id),
    after: {
      sessionId,
      submittedOnTime: report.submittedOnTime,
      vocabCount: vocabItems.length,
    },
    ip: actor.ip,
  });

  if (!wasExisting) {
    const [studentUser, teacherUser, studentProfile] = await Promise.all([
      User.findById(session.studentId).select('fullName timezone').lean(),
      User.findById(session.teacherId).select('fullName').lean(),
      StudentProfile.findOne({ userId: session.studentId }).select('isMinor guardian').lean(),
    ]);
    const studentTz = studentUser?.timezone || 'Asia/Ho_Chi_Minh';
    const localTimeLabel = dayjs(session.startAt).tz(studentTz).format('HH:mm DD/MM/YYYY');
    const emailPayload = buildSessionReportEmailContent({
      studentName: studentUser?.fullName ?? 'Học viên',
      teacherName: teacherUser?.fullName ?? 'Giáo viên 1-1',
      sessionTitle: session.title,
      localTimeLabel,
      summary: input.summary,
      strengths: input.strengths,
      weaknesses: input.weaknesses,
      nextFocus: input.nextFocus,
      homeworkSuggestion: input.homeworkSuggestion,
      vocabItems,
    });
    const ccEmails = studentProfile?.guardian?.email ? [studentProfile.guardian.email] : undefined;

    await notifyUser({
      userId: String(session.studentId),
      type: 'system',
      title: `Nhận xét buổi học: ${session.title}`,
      body: emailPayload.text,
      html: emailPayload.html,
      ccEmails,
      dedupeKey: `report:${sessionId}`,
      referenceType: 'Session',
      referenceId: sessionId,
      sendEmail: true,
    });
  }

  return {
    id: String(report._id),
    sessionId: String(report.sessionId),
    summary: report.summary,
    strengths: report.strengths,
    weaknesses: report.weaknesses,
    nextFocus: report.nextFocus,
    homeworkSuggestion: report.homeworkSuggestion,
    skillRatings: report.skillRatings,
    engagementRating: report.engagementRating,
    vocabItems: report.vocabItems,
    goalOutcomes: report.goalOutcomes,
    submittedAt: report.submittedAt,
    dueAt: report.dueAt,
    submittedOnTime: report.submittedOnTime,
    progressUpdate,
  };
}

export async function getSessionReport(
  sessionId: string,
  actor: { id: string; role: UserRole },
) {
  const session = await Session.findById(sessionId).select('studentId teacherId').lean();
  if (!session) throw new AppError(404, 'NOT_FOUND', 'Session not found');
  assertSessionAccess(session, actor);

  const [report, review] = await Promise.all([
    SessionReport.findOne({ sessionId }).lean(),
    SessionReview.findOne({ sessionId }).lean(),
  ]);

  return { report, review };
}

export async function submitSessionReview(
  sessionId: string,
  input: CreateSessionReviewInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  if (actor.role !== 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Only the student of the session can submit a review');
  }

  const session = await Session.findById(sessionId).lean();
  if (!session) throw new AppError(404, 'NOT_FOUND', 'Session not found');
  if (String(session.studentId) !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied to review another student session');
  }
  if (session.status !== 'completed' && session.status !== 'in_progress') {
    throw new AppError(
      409,
      'INVALID_STATE',
      'Reviews are accepted only for active or completed sessions',
    );
  }

  const existing = await SessionReview.exists({ sessionId });
  if (existing) {
    throw new AppError(409, 'ALREADY_REVIEWED', 'You have already reviewed this session');
  }

  const policies = await getBookingPolicies();
  const now = new Date();
  const endedAt = session.endedAt ?? (session.status === 'in_progress' ? now : session.endAt);
  const daysElapsed = (now.getTime() - endedAt.getTime()) / 86_400_000;
  if (daysElapsed > policies.reviewWindowDays) {
    throw new AppError(
      400,
      'REVIEW_WINDOW_EXPIRED',
      `Session reviews must be submitted within ${policies.reviewWindowDays} days`,
    );
  }

  const review = await SessionReview.create({
    sessionId,
    studentId: session.studentId,
    teacherId: session.teacherId,
    rating: input.rating,
    comment: input.comment,
    tags: input.tags,
    submittedAt: now,
  });

  // Recompute teacher aggregate rating directly from reviews collection
  const agg = await SessionReview.aggregate<{ avg: number; count: number }>([
    { $match: { teacherId: new mongoose.Types.ObjectId(String(session.teacherId)) } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  const ratingAvg = agg[0] ? Number(agg[0].avg.toFixed(2)) : input.rating;
  const reviewsCount = agg[0]?.count ?? 1;

  await TeacherProfile.updateOne(
    { userId: session.teacherId },
    { $set: { ratingAvg, reviewsCount } },
  );

  if (input.rating <= policies.lowRatingAlertThreshold) {
    await createQualityAlertIdempotent({
      type: 'low_rating',
      severity: 'high',
      title: `Đánh giá thấp (${input.rating}/5 sao)`,
      detail: `Học viên đánh giá ${input.rating}/5 cho buổi học ${sessionId}. Ghi chú: ${input.comment ?? 'Không có'}`,
      teacherId: String(session.teacherId),
      studentId: String(session.studentId),
      sessionId,
      dedupeKey: `alert:low_rating:${sessionId}`,
    });
  }

  await AuditLog.create({
    actorId: actor.id,
    action: 'session_review.submitted',
    entity: 'SessionReview',
    entityId: String(review._id),
    after: { sessionId, rating: input.rating, teacherRatingAvg: ratingAvg },
    ip: actor.ip,
  });

  return {
    id: String(review._id),
    rating: review.rating,
    comment: review.comment,
    tags: review.tags,
    teacherRatingAvg: ratingAvg,
    teacherReviewsCount: reviewsCount,
  };
}

export async function listStudentProgress(
  studentId: string,
  actor: { id: string; role: UserRole },
) {
  if (actor.role === 'student' && actor.id !== studentId) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied to another student progress');
  }
  if (actor.role === 'teacher') {
    const [hasEnrollment, hasSession] = await Promise.all([
      Enrollment.exists({ studentId, teacherId: actor.id }),
      Session.exists({ studentId, teacherId: actor.id }),
    ]);
    if (!hasEnrollment && !hasSession) {
      throw new AppError(403, 'FORBIDDEN', 'Teacher is not assigned to this student');
    }
  }

  const [profile, snapshots, recentReports] = await Promise.all([
    StudentProfile.findOne({ userId: studentId }).select('currentCefr placementStatus skillScores weaknesses').lean(),
    ProgressSnapshot.find({ studentId }).sort({ capturedAt: -1 }).limit(30).lean(),
    SessionReport.find({ studentId }).sort({ submittedAt: -1 }).limit(10).lean(),
  ]);

  const context = await loadLearningContext(studentId);
  const observed = measuredSkills(context);
  const hasLevel = context.evidence.some((item) => item.eligible && item.level);
  return {
    studentId,
    currentCefr: hasLevel ? profile?.currentCefr ?? null : null,
    placementStatus: profile?.placementStatus ?? (profile?.currentCefr ? 'graded' : 'not_started'),
    measuredSkills: observed,
    skillScores: Object.fromEntries(['listening', 'speaking', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation']
      .map((skill) => [skill, observed.includes(skill as typeof observed[number]) ? profile?.skillScores[skill as typeof observed[number]] ?? 0 : 0])),
    weaknesses: profile?.weaknesses ?? [],
    snapshots: snapshots.filter((snapshot) => snapshot.rawRatings && snapshot.masteryEligible !== false).reverse().map((s) => ({
      id: String(s._id),
      source: s.source,
      cefrLevel: s.assessedCefr ?? null,
      overallScore: s.overallScore,
      skillScores: s.skillScores,
      capturedAt: s.capturedAt,
    })),
    recentReports: recentReports.map((r) => ({
      id: String(r._id),
      sessionId: String(r.sessionId),
      summary: r.summary,
      strengths: r.strengths,
      weaknesses: r.weaknesses,
      nextFocus: r.nextFocus,
      homeworkSuggestion: r.homeworkSuggestion,
      vocabItems: r.vocabItems,
      submittedAt: r.submittedAt,
    })),
  };
}

const ALL_SKILLS: SkillKey[] = [
  'listening',
  'speaking',
  'reading',
  'writing',
  'vocabulary',
  'grammar',
  'pronunciation',
];

async function assertCanReadStudentReport(
  studentId: string,
  actor: { id: string; role: UserRole },
): Promise<void> {
  if (actor.role === 'student' && actor.id !== studentId) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied to another student digest');
  }
  if (actor.role === 'teacher') {
    const [hasEnrollment, hasSession] = await Promise.all([
      Enrollment.exists({ studentId, teacherId: actor.id }),
      Session.exists({ studentId, teacherId: actor.id }),
    ]);
    if (!hasEnrollment && !hasSession) {
      throw new AppError(403, 'FORBIDDEN', 'Teacher is not assigned to this student');
    }
  }
}

export async function getStudentProgressDigest(
  studentId: string,
  days: number,
  actor: { id: string; role: UserRole },
) {
  await assertCanReadStudentReport(studentId, actor);
  const windowDays = Math.min(180, Math.max(7, Math.round(days || 30)));
  const since = new Date(Date.now() - windowDays * 86_400_000);

  const [studentUser, profile, path, sessions, snapshots, reports, homeworkList, vocabMasteredCount] =
    await Promise.all([
      User.findById(studentId).select('fullName email timezone').lean(),
      StudentProfile.findOne({ userId: studentId })
        .select('currentCefr skillScores weaknesses goal isMinor guardian')
        .lean(),
      LearningPath.findOne({ studentId }).sort({ createdAt: -1 }).lean(),
      Session.find({ studentId, startAt: { $gte: since } })
        .select('status durationMinutes startAt')
        .lean(),
      ProgressSnapshot.find({ studentId, capturedAt: { $gte: since } })
        .sort({ capturedAt: 1 })
        .lean(),
      SessionReport.find({ studentId, submittedAt: { $gte: since } })
        .sort({ submittedAt: -1 })
        .limit(8)
        .lean(),
      Homework.find({ studentId, createdAt: { $gte: since } })
        .select('status score maxScore')
        .lean(),
      UserVocabProgress.countDocuments({ studentId, repetitions: { $gte: 2 } }),
    ]);

  if (!studentUser) {
    throw new AppError(404, 'NOT_FOUND', 'Student not found');
  }

  const completed = sessions.filter((s) => s.status === 'completed');
  const missed = sessions.filter(
    (s) => s.status === 'no_show_student' || s.status.startsWith('cancelled_by_student'),
  );
  const upcoming = sessions.filter((s) => s.status === 'scheduled' || s.status === 'in_progress');
  const totalStudyMinutes = completed.reduce((sum, s) => sum + (s.durationMinutes || 45), 0);

  const validSnapshots = snapshots.filter((s) => s.rawRatings && s.masteryEligible !== false);
  const firstSnap = validSnapshots[0];
  const lastSnap = validSnapshots[validSnapshots.length - 1];
  const skillGrowth = ALL_SKILLS.map((skill) => {
    const startScore = firstSnap?.skillScores?.[skill] ?? profile?.skillScores?.[skill] ?? 0;
    const endScore = lastSnap?.skillScores?.[skill] ?? profile?.skillScores?.[skill] ?? 0;
    return {
      skill,
      startScore: Math.round(startScore),
      endScore: Math.round(endScore),
      delta: Math.round(endScore - startScore),
    };
  });

  const homeworkTotal = homeworkList.length;
  const homeworkCompleted = homeworkList.filter((h) =>
    ['submitted', 'graded'].includes(h.status),
  ).length;

  return {
    studentId,
    studentName: studentUser.fullName,
    periodDays: windowDays,
    generatedAt: new Date().toISOString(),
    currentCefr: profile?.currentCefr ?? null,
    targetCefr: path?.targetCefr ?? null,
    paceStatus: path?.paceStatus ?? null,
    hasGuardianEmail: Boolean(profile?.guardian?.email),
    attendance: {
      completed: completed.length,
      missed: missed.length,
      upcoming: upcoming.length,
      totalStudyMinutes,
    },
    homework: {
      total: homeworkTotal,
      completed: homeworkCompleted,
      completionRate: homeworkTotal > 0 ? Math.round((homeworkCompleted / homeworkTotal) * 100) : 100,
    },
    vocabMasteredCount,
    skillGrowth,
    weaknesses: profile?.weaknesses ?? [],
    highlights: reports.slice(0, 5).map((r) => ({
      sessionId: String(r.sessionId),
      summary: r.summary,
      strengths: r.strengths,
      weaknesses: r.weaknesses,
      nextFocus: r.nextFocus,
      submittedAt: r.submittedAt,
    })),
  };
}

export async function sendStudentProgressDigest(
  studentId: string,
  days: number,
  actor: { id: string; role: UserRole },
  dedupeKey?: string,
) {
  const digest = await getStudentProgressDigest(studentId, days, actor);
  const profile = await StudentProfile.findOne({ userId: studentId }).select('guardian').lean();
  const ccEmails = profile?.guardian?.email ? [profile.guardian.email] : undefined;

  const improved = digest.skillGrowth
    .filter((s) => s.delta > 0)
    .map((s) => `${s.skill}: +${s.delta}đ (${s.startScore}→${s.endScore})`);

  const bodyLines = [
    `Báo cáo tiến bộ ${digest.periodDays} ngày của ${digest.studentName}:`,
    `- Buổi học 1-1 đã tham gia: ${digest.attendance.completed} buổi (${Math.round((digest.attendance.totalStudyMinutes / 60) * 10) / 10} giờ)`,
    `- Trình độ hiện tại: ${digest.currentCefr ?? 'Chưa đánh giá'}${digest.targetCefr ? ` · Mục tiêu: ${digest.targetCefr}` : ''}`,
    `- Hoàn thành bài tập: ${digest.homework.completed}/${digest.homework.total} (${digest.homework.completionRate}%)`,
    `- Từ vựng đã thuộc (SRS): ${digest.vocabMasteredCount} từ`,
    ...(improved.length > 0 ? [`- Kỹ năng tăng trưởng: ${improved.join(', ')}`] : []),
    ...(digest.highlights[0] ? [`- Nhận xét gần nhất: ${digest.highlights[0].summary}`] : []),
  ];

  const html = `
<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;color:#111827;line-height:1.6;">
  <div style="padding:18px 22px;background:#0D8575;color:#ffffff;border-radius:10px 10px 0 0;">
    <p style="margin:0;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;opacity:0.9;">WebEnglish 1-1 · Báo cáo định kỳ ${digest.periodDays} ngày</p>
    <h2 style="margin:6px 0 0;font-size:19px;">Tiến độ học tập của ${escapeHtml(digest.studentName)}</h2>
  </div>
  <div style="padding:20px 22px;border:1px solid #E2E5EB;border-top:0;border-radius:0 0 10px 10px;background:#ffffff;">
    <p style="margin:0 0 12px;">Trình độ hiện tại: <strong>${escapeHtml(digest.currentCefr ?? 'Chưa đánh giá')}</strong>${digest.targetCefr ? ` → Mục tiêu <strong>${escapeHtml(digest.targetCefr)}</strong>` : ''}</p>
    <ul style="margin:0 0 14px;padding-left:18px;">
      <li>Đã tham gia: <strong>${digest.attendance.completed} buổi</strong> (${Math.round((digest.attendance.totalStudyMinutes / 60) * 10) / 10} giờ) · Vắng: ${digest.attendance.missed} buổi</li>
      <li>Hoàn thành bài tập: <strong>${digest.homework.completed}/${digest.homework.total}</strong> (${digest.homework.completionRate}%)</li>
      <li>Từ vựng đã thuộc (SRS): <strong>${digest.vocabMasteredCount} từ</strong></li>
    </ul>
    ${
      improved.length > 0
        ? `<p style="margin:0 0 12px;"><strong>Kỹ năng tiến bộ:</strong> ${escapeHtml(improved.join(', '))}</p>`
        : ''
    }
    ${
      digest.highlights[0]
        ? `<div style="padding:12px 14px;background:#F4F5F7;border-radius:8px;margin-bottom:14px;">
            <strong style="display:block;margin-bottom:4px;">Nhận xét gần nhất từ giáo viên</strong>
            <span>${escapeHtml(digest.highlights[0].summary)}</span>
          </div>`
        : ''
    }
    <p style="margin:16px 0 0;">
      <a href="${escapeHtml(`${env.WEB_URL}/student/progress`)}" style="display:inline-block;padding:10px 18px;background:#0D8575;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Xem chi tiết trên WebEnglish</a>
    </p>
  </div>
</div>`.trim();

  const notif = await notifyUser({
    userId: studentId,
    type: 'system',
    title: `Báo cáo tiến bộ ${digest.periodDays} ngày — ${digest.studentName}`,
    body: bodyLines.join('\n'),
    html,
    ccEmails,
    dedupeKey,
    referenceType: 'Student',
    referenceId: studentId,
    sendEmail: true,
  });

  return {
    sent: notif.created,
    ccGuardian: Boolean(ccEmails?.length),
    digest,
  };
}
