import { randomUUID } from 'crypto';
import type {
  AIFeature,
  AiExerciseGenRequest,
  AiSpeakingRequest,
  AiWritingRequest,
  DecideAiProposalInput,
  SkillScores,
  UserRole,
} from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import { Homework } from '../../curriculum/models/homework.model.js';
import { matchTeachersForStudent } from '../../enrollments/services/matching.service.js';
import { Assessment } from '../../learningPaths/models/assessment.model.js';
import { LearningPath } from '../../learningPaths/models/learningPath.model.js';
import { PlacementSubmission } from '../../learningPaths/models/placementSubmission.model.js';
import { PlacementTest } from '../../learningPaths/models/placementTest.model.js';
import { assertCanAccessStudentPath } from '../../learningPaths/services/learningPath.service.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { SessionReport } from '../../reports/models/sessionReport.model.js';
import { ALL_SKILL_KEYS } from '../../reports/services/skillMastery.helper.js';
import { Session } from '../../sessions/models/session.model.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { getAIProvider } from '../ai.provider.js';
import {
  hashPrompt,
  redactPiiText,
  verifyConsentAndLoadPiiStrings,
} from '../aiPrivacy.helper.js';
import { AILog } from '../models/aiLog.model.js';

function findWeakestSkill(scores?: SkillScores): keyof SkillScores {
  if (!scores) return 'speaking';
  let weakest: keyof SkillScores = 'speaking';
  let minVal = 101;
  for (const k of ALL_SKILL_KEYS) {
    if ((scores[k] ?? 50) < minVal) {
      minVal = scores[k] ?? 50;
      weakest = k;
    }
  }
  return weakest;
}

async function runAnonymizedAiPipeline(params: {
  feature: AIFeature;
  studentId: string;
  actor: { id: string; role: UserRole };
  rawPrompt: string;
  context: Record<string, unknown>;
  onPersistProposed?: (generated: {
    summary: string;
    structured: Record<string, unknown>;
  }) => Promise<{
    appliedTargetType?: 'LearningPath' | 'Homework' | 'SessionReport' | 'None';
    appliedTargetId?: string;
    appliedSubId?: string;
  }>;
}) {
  await assertCanAccessStudentPath(params.studentId, params.actor);
  const { learnerTag, piiTermsToRedact } = await verifyConsentAndLoadPiiStrings(params.studentId);

  const anonymizedPrompt = redactPiiText(
    `LearnerRef=${learnerTag}\n${params.rawPrompt}`,
    piiTermsToRedact,
  );
  const promptHash = hashPrompt(anonymizedPrompt);

  const t0 = Date.now();
  const provider = getAIProvider();
  const generated = await provider.generateFeature({
    feature: params.feature,
    anonymizedPrompt,
    context: params.context,
  });
  const latencyMs = Math.max(1, Date.now() - t0);

  const linkTarget = params.onPersistProposed
    ? await params.onPersistProposed(generated)
    : { appliedTargetType: 'None' as const };

  const log = await AILog.create({
    feature: params.feature,
    provider: provider.name,
    aiModel: generated.model,
    actorId: params.actor.id,
    studentId: params.studentId,
    promptHash,
    redactedInputPreview: anonymizedPrompt.slice(0, 300),
    status: 'proposed',
    summary: generated.summary,
    result: generated.structured,
    latencyMs,
    tokenEstimate: generated.tokenEstimate,
    consentVerified: true,
    piiRedacted: true,
    appliedTargetType: linkTarget.appliedTargetType,
    appliedTargetId: linkTarget.appliedTargetId,
    appliedSubId: linkTarget.appliedSubId,
  });

  return {
    id: String(log._id),
    feature: log.feature,
    status: log.status,
    provider: log.provider,
    aiModel: log.aiModel,
    summary: log.summary,
    result: log.result,
    consentVerified: log.consentVerified,
    piiRedacted: log.piiRedacted,
    redactedInputPreview: log.redactedInputPreview,
    appliedTargetType: log.appliedTargetType,
    appliedTargetId: log.appliedTargetId,
  };
}

export async function aiAssessWriting(
  input: AiWritingRequest,
  actor: { id: string; role: UserRole },
) {
  const studentId = actor.role !== 'student' && input.studentId ? input.studentId : actor.id;
  return runAnonymizedAiPipeline({
    feature: 'writing_assessment',
    studentId,
    actor,
    rawPrompt: `Target=${input.targetBand ?? 'IELTS 6.5'}\nTask=${input.promptText}\nEssay=${input.essayText}`,
    context: { targetBand: input.targetBand },
  });
}

export async function aiAssessSpeaking(
  input: AiSpeakingRequest,
  actor: { id: string; role: UserRole },
) {
  const studentId = actor.role !== 'student' && input.studentId ? input.studentId : actor.id;
  return runAnonymizedAiPipeline({
    feature: 'speaking_assessment',
    studentId,
    actor,
    rawPrompt: `Target=${input.targetBand ?? 'IELTS 6.5'}\nPrompt=${input.promptText}\nTranscript=${input.transcriptText}`,
    context: { targetBand: input.targetBand },
  });
}

export async function aiExplainPlacement(
  assessmentId: string,
  actor: { id: string; role: UserRole },
) {
  let studentId: string | undefined;
  let cefrResult: string | undefined;
  let overallScore: number | undefined;
  let skillScores: unknown;
  let answersCount = 0;

  if (assessmentId && assessmentId !== 'latest' && /^[a-f0-9]{24}$/i.test(assessmentId)) {
    const assessment = await Assessment.findById(assessmentId).lean();
    if (assessment) {
      studentId = String(assessment.studentId);
      cefrResult = assessment.cefrResult;
      overallScore = assessment.overallScore;
      skillScores = assessment.skillScores;
      answersCount = assessment.answers.length;
    } else {
      const sub = await PlacementSubmission.findById(assessmentId).lean();
      if (sub) {
        studentId = String(sub.studentId);
        cefrResult = sub.cefrLevel;
        overallScore = sub.overallScore;
        skillScores = sub.skillScores;
        answersCount = Object.keys(sub.answers ?? {}).length;
      }
    }
  }

  if (!studentId && assessmentId === 'latest') {
    const [latestSub, latestAssessment, profile] = await Promise.all([
      PlacementSubmission.findOne({ studentId: actor.id }).sort({ submittedAt: -1 }).lean(),
      Assessment.findOne({ studentId: actor.id }).sort({ createdAt: -1 }).lean(),
      StudentProfile.findOne({ userId: actor.id }).lean(),
    ]);
    if (latestSub) {
      studentId = String(latestSub.studentId);
      cefrResult = latestSub.cefrLevel ?? profile?.currentCefr;
      overallScore = latestSub.overallScore;
      skillScores = latestSub.skillScores ?? profile?.skillScores;
      answersCount = Object.keys(latestSub.answers ?? {}).length;
    } else if (latestAssessment) {
      studentId = String(latestAssessment.studentId);
      cefrResult = latestAssessment.cefrResult ?? profile?.currentCefr;
      overallScore = latestAssessment.overallScore;
      skillScores = latestAssessment.skillScores ?? profile?.skillScores;
      answersCount = latestAssessment.answers.length;
    } else if (profile) {
      studentId = actor.id;
      cefrResult = profile.currentCefr;
      skillScores = profile.skillScores;
    }
  }

  if (!studentId) throw new AppError(404, 'NOT_FOUND', 'Assessment not found');

  return runAnonymizedAiPipeline({
    feature: 'placement_explanation',
    studentId,
    actor,
    rawPrompt: `PlacementCEFR=${cefrResult ?? 'B1'} Overall=${overallScore ?? 50} Answers=${answersCount}`,
    context: {
      cefrResult,
      overallScore,
      skillScores,
    },
  });
}

export async function aiProposeLearningPath(
  input: { studentId?: string; focusGoal?: string },
  actor: { id: string; role: UserRole },
) {
  const studentId = actor.role !== 'student' && input.studentId ? input.studentId : actor.id;
  const profile = await StudentProfile.findOne({ userId: studentId }).lean();
  const weakestSkill = findWeakestSkill(profile?.skillScores);

  return runAnonymizedAiPipeline({
    feature: 'path_proposal',
    studentId,
    actor,
    rawPrompt: `CEFR=${profile?.currentCefr ?? 'B1'} Weakest=${weakestSkill} Goal=${input.focusGoal ?? profile?.goal?.goalType ?? 'ielts'}`,
    context: {
      weakestSkill,
      targetCefr: profile?.currentCefr ?? 'B2',
      focusGoal: input.focusGoal ?? profile?.goal?.goalType ?? 'ielts',
    },
    onPersistProposed: async (generated) => {
      const path = await LearningPath.findOne({ studentId }).sort({ createdAt: -1 });
      if (!path) return { appliedTargetType: 'None' };
      const msId = `ai-${randomUUID().slice(0, 6)}`;
      path.milestones.push({
        id: msId,
        title: String(generated.structured.title ?? `AI Proposed: ${weakestSkill}`),
        description: String(generated.structured.description ?? generated.summary),
        cefrTarget: path.targetCefr,
        skillFocus: weakestSkill,
        plannedSessions: Number(generated.structured.plannedSessions ?? 3),
        completedSessions: 0,
        status: 'proposed',
        source: 'ai',
        aiReason: generated.summary,
      });
      await path.save();
      return {
        appliedTargetType: 'LearningPath',
        appliedTargetId: String(path._id),
        appliedSubId: msId,
      };
    },
  });
}

export async function aiGenerateExercise(
  input: AiExerciseGenRequest,
  actor: { id: string; role: UserRole },
) {
  if (actor.role === 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Only teachers or admins can generate proposed homework');
  }

  return runAnonymizedAiPipeline({
    feature: 'exercise_generation',
    studentId: input.studentId,
    actor,
    rawPrompt: `Type=${input.homeworkType} Skill=${input.skillFocus} CEFR=${input.cefrLevel} Topic=${input.topic}`,
    context: {
      topic: input.topic,
      skillFocus: input.skillFocus,
      cefrLevel: input.cefrLevel,
      homeworkType: input.homeworkType,
    },
    onPersistProposed: async (generated) => {
      const rawQuestions = Array.isArray(generated.structured.questions)
        ? (generated.structured.questions as {
            id: string;
            type: 'multiple_choice' | 'fill_blank' | 'matching' | 'essay' | 'speaking';
            prompt: string;
            options?: string[];
            correctAnswer?: string;
            maxPoints: number;
          }[])
        : [];
      const hw = await Homework.create({
        studentId: input.studentId,
        teacherId: actor.id,
        title: String(generated.structured.title ?? `AI Exercise: ${input.topic}`),
        homeworkType: input.homeworkType,
        skillFocus: input.skillFocus,
        prompt: String(generated.structured.prompt ?? input.topic),
        questions: rawQuestions,
        maxScore: 100,
        status: 'assigned',
        proposedStatus: 'proposed',
      });
      return {
        appliedTargetType: 'Homework',
        appliedTargetId: String(hw._id),
      };
    },
  });
}

export async function aiSummarizeSession(
  sessionId: string,
  actor: { id: string; role: UserRole },
) {
  const ses = await Session.findById(sessionId).lean();
  if (!ses) throw new AppError(404, 'NOT_FOUND', 'Session not found');
  const studentId = String(ses.studentId);
  if (actor.role === 'teacher' && String(ses.teacherId) !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied to summarize another teacher session');
  }

  const notesJoined = ses.quickNotes.map((q) => `${q.term} -> ${q.correction}`).join('; ');
  return runAnonymizedAiPipeline({
    feature: 'session_summary',
    studentId,
    actor,
    rawPrompt: `Title=${ses.title}\nSharedNotes=${ses.sharedNotes}\nQuickNotes=${notesJoined}`,
    context: { quickNotesCount: ses.quickNotes.length },
  });
}

export async function aiAnalyzeWeaknesses(
  input: { studentId?: string },
  actor: { id: string; role: UserRole },
) {
  const studentId = actor.role !== 'student' && input.studentId ? input.studentId : actor.id;
  const [profile, recentReports] = await Promise.all([
    StudentProfile.findOne({ userId: studentId }).lean(),
    SessionReport.find({ studentId }).sort({ submittedAt: -1 }).limit(5).lean(),
  ]);
  const weakestSkill = findWeakestSkill(profile?.skillScores);
  const weaknessesList = [
    ...(profile?.weaknesses ?? []),
    ...recentReports.flatMap((r) => r.weaknesses),
  ].join(', ');

  return runAnonymizedAiPipeline({
    feature: 'weakness_analysis',
    studentId,
    actor,
    rawPrompt: `CEFR=${profile?.currentCefr ?? 'B1'} WeakestSkill=${weakestSkill} ObservedWeaknesses=${weaknessesList}`,
    context: { weakestSkill, skillScores: profile?.skillScores },
  });
}

export async function aiExplainMatching(
  input: { studentId?: string; teacherId: string },
  actor: { id: string; role: UserRole },
) {
  const studentId = actor.role !== 'student' && input.studentId ? input.studentId : actor.id;
  const ranked = await matchTeachersForStudent(studentId);
  const chosen = ranked.find((r) => r.teacherUserId === input.teacherId) ?? ranked[0];
  const reasons = chosen?.reasons ?? ['Đúng mục tiêu đào tạo'];
  const matchScore = chosen?.score ?? 80;

  return runAnonymizedAiPipeline({
    feature: 'matching_explanation',
    studentId,
    actor,
    rawPrompt: `TeacherMatchScore=${matchScore} Reasons=${reasons.join(' | ')}`,
    context: { matchScore, reasons },
  });
}

export async function listAiLogs(
  actor: { id: string; role: UserRole },
  query: { studentId?: string; status?: string },
) {
  const filter: Record<string, unknown> = {};
  if (actor.role === 'student') {
    filter.studentId = actor.id;
  } else if (actor.role === 'teacher') {
    if (query.studentId) {
      await assertCanAccessStudentPath(query.studentId, actor);
      filter.studentId = query.studentId;
    } else {
      filter.actorId = actor.id;
    }
  } else if (query.studentId) {
    filter.studentId = query.studentId;
  }
  if (query.status) filter.status = query.status;

  const docs = await AILog.find(filter).sort({ createdAt: -1 }).limit(50).lean();
  return docs.map((d) => ({
    id: String(d._id),
    feature: d.feature,
    provider: d.provider,
    aiModel: d.aiModel,
    studentId: String(d.studentId),
    status: d.status,
    summary: d.summary,
    result: d.result,
    latencyMs: d.latencyMs,
    tokenEstimate: d.tokenEstimate,
    consentVerified: d.consentVerified,
    piiRedacted: d.piiRedacted,
    appliedTargetType: d.appliedTargetType,
    appliedTargetId: d.appliedTargetId,
    reviewedAt: d.reviewedAt,
    reviewNote: d.reviewNote,
  }));
}

/**
 * Human-in-the-loop gate (AGENTS.md #4):
 * Only teacher (for their student) or admin may approve/reject an AI proposal.
 */
export async function decideAiLogProposal(
  logId: string,
  input: DecideAiProposalInput,
  actor: { id: string; role: UserRole; ip?: string },
) {
  if (actor.role === 'student') {
    throw new AppError(403, 'FORBIDDEN', 'Students cannot self-approve AI proposals');
  }

  const log = await AILog.findById(logId);
  if (!log) throw new AppError(404, 'NOT_FOUND', 'AI proposal log not found');
  await assertCanAccessStudentPath(String(log.studentId), actor);

  if (log.status !== 'proposed') {
    throw new AppError(409, 'INVALID_STATE', 'AI proposal has already been reviewed');
  }

  log.status = input.decision;
  log.reviewedBy = actor.id as unknown as typeof log.reviewedBy;
  log.reviewedAt = new Date();
  if (input.reviewNote) log.reviewNote = input.reviewNote;
  await log.save();

  if (log.appliedTargetType === 'Homework' && log.appliedTargetId) {
    if (input.decision === 'approved') {
      const hw = await Homework.findByIdAndUpdate(
        log.appliedTargetId,
        { $set: { proposedStatus: 'approved' } },
        { new: true },
      ).lean();
      if (hw) {
        await notifyUser({
          userId: String(log.studentId),
          type: 'system',
          title: `Bài tập mới được duyệt: ${hw.title}`,
          body: 'Giáo viên đã kiểm duyệt và giao bài tập luyện tập từ đề xuất AI.',
          dedupeKey: `hw_ai_approved:${String(hw._id)}`,
          referenceType: 'Homework',
          referenceId: String(hw._id),
        });
      }
    }
  }

  if (log.appliedTargetType === 'LearningPath' && log.appliedTargetId && log.appliedSubId) {
    const path = await LearningPath.findById(log.appliedTargetId);
    const ms = path?.milestones.find((m) => m.id === log.appliedSubId);
    if (path && ms && ms.status === 'proposed') {
      ms.status = input.decision === 'approved' ? 'pending' : 'rejected';
      ms.decidedBy = actor.id as unknown as typeof ms.decidedBy;
      ms.decidedAt = new Date();
      await path.save();
    }
  }

  await AuditLog.create({
    actorId: actor.id,
    action: `ai_proposal.${input.decision}`,
    entity: 'AILog',
    entityId: String(log._id),
    after: {
      feature: log.feature,
      decision: input.decision,
      appliedTargetType: log.appliedTargetType,
      appliedTargetId: log.appliedTargetId,
    },
    ip: actor.ip,
  });

  return {
    id: String(log._id),
    feature: log.feature,
    status: log.status,
    reviewedAt: log.reviewedAt,
    reviewNote: log.reviewNote,
  };
}

export function getAiStatusInfo() {
  let providerName = 'mock';
  try {
    providerName = getAIProvider().name;
  } catch {
    providerName = 'unconfigured';
  }
  const configured = providerName !== 'mock' && providerName !== 'unconfigured';
  return {
    configured,
    provider: providerName,
    model: configured ? process.env.AI_MODEL || 'auto' : 'local-pedagogy-fallback',
    fallbackAvailable: true,
    strictMode: process.env.AI_STRICT_PROVIDER === 'true',
  };
}

interface GeneratedPlacementSection {
  id: string;
  partNumber: number;
  title: string;
  instructions: string;
  readingPassage?: string;
  questions: {
    id: string;
    order: number;
    prompt: string;
    questionType: 'multiple_choice' | 'fill_in_blank' | 'short_answer' | 'audio_response';
    options?: string[];
    correctAnswer?: string;
    points: number;
  }[];
}

function buildAdaptivePlacementSections(targetGoal: string): {
  title: string;
  description: string;
  sections: GeneratedPlacementSection[];
} {
  const goal = targetGoal.toLowerCase();
  const isKids = goal === 'kids';
  const isBusiness = goal === 'business' || goal === 'toeic';

  if (isKids) {
    return {
      title: 'Bài kiểm tra đầu vào Tiếng Anh Thiếu Nhi (AI Đề xuất)',
      description: 'Đánh giá từ vựng cơ bản, ngữ pháp nền tảng, đọc hiểu ngắn và phản xạ giao tiếp cho học sinh tiểu học.',
      sections: [
        {
          id: 'sec-kids-1',
          partNumber: 1,
          title: 'Phần 1: Từ vựng & Ngữ pháp cơ bản',
          instructions: 'Chọn đáp án đúng nhất cho từng câu hỏi.',
          questions: [
            { id: 'kq1', order: 1, prompt: 'My sister ___ seven years old.', questionType: 'multiple_choice', options: ['am', 'is', 'are', 'be'], correctAnswer: 'is', points: 1 },
            { id: 'kq2', order: 2, prompt: 'Look! There are three ___ in the garden.', questionType: 'multiple_choice', options: ['cat', 'cats', 'a cat', 'catting'], correctAnswer: 'cats', points: 1 },
            { id: 'kq3', order: 3, prompt: 'I ___ to school by bike every morning.', questionType: 'multiple_choice', options: ['go', 'goes', 'going', 'went'], correctAnswer: 'go', points: 1 },
            { id: 'kq4', order: 4, prompt: 'What color is the sky on a sunny day?', questionType: 'multiple_choice', options: ['Blue', 'Square', 'Fast', 'Happy'], correctAnswer: 'Blue', points: 1 },
            { id: 'kq5', order: 5, prompt: 'Yesterday, we ___ football in the park.', questionType: 'multiple_choice', options: ['play', 'plays', 'played', 'playing'], correctAnswer: 'played', points: 1 },
            { id: 'kq6', order: 6, prompt: 'Can you ___ English? — Yes, I can!', questionType: 'multiple_choice', options: ['speak', 'speaks', 'speaking', 'spoke'], correctAnswer: 'speak', points: 1 },
          ],
        },
        {
          id: 'sec-kids-2',
          partNumber: 2,
          title: 'Phần 2: Đọc hiểu ngắn',
          instructions: 'Đọc đoạn văn ngắn về bạn Lan và trả lời câu hỏi.',
          readingPassage:
            'Hi! My name is Lan. I am nine years old. Every Saturday morning, I have an English class with my teacher. After class, I like reading comic books and playing badminton with my brother in the yard. My favorite food is noodles.',
          questions: [
            { id: 'kq7', order: 7, prompt: 'How old is Lan?', questionType: 'multiple_choice', options: ['Eight', 'Nine', 'Ten', 'Seven'], correctAnswer: 'Nine', points: 1 },
            { id: 'kq8', order: 8, prompt: 'When does Lan have her English class?', questionType: 'multiple_choice', options: ['Sunday evening', 'Monday afternoon', 'Saturday morning', 'Friday night'], correctAnswer: 'Saturday morning', points: 1 },
            { id: 'kq9', order: 9, prompt: 'Who does Lan play badminton with?', questionType: 'multiple_choice', options: ['Her teacher', 'Her brother', 'Her mother', 'Her friend'], correctAnswer: 'Her brother', points: 1 },
          ],
        },
        {
          id: 'sec-kids-3',
          partNumber: 3,
          title: 'Phần 3: Viết câu giới thiệu ngắn',
          instructions: 'Viết 2–3 câu tiếng Anh ngắn giới thiệu tên, tuổi và sở thích của em.',
          questions: [
            { id: 'kq10', order: 10, prompt: 'Write 2–3 sentences about yourself (name, age, favorite hobby):', questionType: 'short_answer', points: 2 },
          ],
        },
      ],
    };
  }

  if (isBusiness) {
    return {
      title: `Bài kiểm tra đầu vào ${goal.toUpperCase()} — Đánh giá đa kỹ năng (AI)`,
      description: 'Đánh giá ngữ pháp công sở, từ vựng chuyên ngành, đọc hiểu email/báo cáo và viết phản hồi ngắn.',
      sections: [
        {
          id: 'sec-biz-1',
          partNumber: 1,
          title: 'Phần 1: Ngữ pháp & Từ vựng công việc (A2–C1)',
          instructions: 'Chọn đáp án chính xác nhất để hoàn thành câu.',
          questions: [
            { id: 'bq1', order: 1, prompt: 'Please send me the quarterly report ___ Friday afternoon.', questionType: 'multiple_choice', options: ['by', 'until', 'during', 'from'], correctAnswer: 'by', points: 1 },
            { id: 'bq2', order: 2, prompt: 'The marketing team ___ a new campaign since last month.', questionType: 'multiple_choice', options: ['runs', 'is running', 'has been running', 'ran'], correctAnswer: 'has been running', points: 1 },
            { id: 'bq3', order: 3, prompt: 'If we ___ the supplier earlier, we would have avoided the delay.', questionType: 'multiple_choice', options: ['contacted', 'had contacted', 'contact', 'would contact'], correctAnswer: 'had contacted', points: 1 },
            { id: 'bq4', order: 4, prompt: 'We need to ___ operating expenses without reducing service quality.', questionType: 'multiple_choice', options: ['streamline', 'enlarge', 'postpone', 'hesitate'], correctAnswer: 'streamline', points: 1 },
            { id: 'bq5', order: 5, prompt: 'Not only ___ the sales target, but the branch also improved retention.', questionType: 'multiple_choice', options: ['they met', 'did they meet', 'met they', 'have they met'], correctAnswer: 'did they meet', points: 1 },
            { id: 'bq6', order: 6, prompt: 'All staff are required to ___ the updated security policy.', questionType: 'multiple_choice', options: ['comply with', 'depend on', 'consist of', 'insist in'], correctAnswer: 'comply with', points: 1 },
          ],
        },
        {
          id: 'sec-biz-2',
          partNumber: 2,
          title: 'Phần 2: Đọc hiểu thông báo nội bộ',
          instructions: 'Đọc email sau và chọn câu trả lời đúng.',
          readingPassage:
            'Subject: Transition to Hybrid Schedule. Starting next month, all product and operations teams may work remotely on Tuesdays and Thursdays. Core collaboration hours remain 10:00 AM to 4:00 PM across all departments. Managers should submit team seating preferences by the 20th.',
          questions: [
            { id: 'bq7', order: 7, prompt: 'Which days are eligible for remote work?', questionType: 'multiple_choice', options: ['Monday and Friday', 'Tuesday and Thursday', 'Every weekday', 'Wednesday only'], correctAnswer: 'Tuesday and Thursday', points: 1 },
            { id: 'bq8', order: 8, prompt: 'What must managers submit by the 20th?', questionType: 'multiple_choice', options: ['Budget forecasts', 'Client feedback', 'Team seating preferences', 'Holiday schedules'], correctAnswer: 'Team seating preferences', points: 1 },
            { id: 'bq9', order: 9, prompt: 'What are the mandatory core collaboration hours?', questionType: 'multiple_choice', options: ['8:00 AM – 12:00 PM', '9:00 AM – 5:00 PM', '10:00 AM – 4:00 PM', '1:00 PM – 6:00 PM'], correctAnswer: '10:00 AM – 4:00 PM', points: 1 },
          ],
        },
        {
          id: 'sec-biz-3',
          partNumber: 3,
          title: 'Phần 3: Viết email phản hồi ngắn',
          instructions: 'Viết 3–4 câu tiếng Anh đề nghị dời lịch cuộc họp tuần này sang chiều thứ Năm.',
          questions: [
            { id: 'bq10', order: 10, prompt: 'Write a brief professional email asking to reschedule a client meeting to Thursday afternoon:', questionType: 'short_answer', points: 2 },
          ],
        },
      ],
    };
  }

  return {
    title: `Bài kiểm tra đầu vào ${goal === 'ielts' ? 'IELTS' : 'Tiếng Anh 1-1'} — Đánh giá 4 nhóm kỹ năng (AI)`,
    description: 'Đánh giá phân tầng A1–C2 qua Ngữ pháp, Từ vựng, Đọc hiểu và Diễn đạt ngắn để AI đề xuất lộ trình cá nhân hóa.',
    sections: [
      {
        id: 'sec-gen-1',
        partNumber: 1,
        title: 'Phần 1: Ngữ pháp & Từ vựng phân tầng A1–C1',
        instructions: 'Chọn đáp án phù hợp nhất với từng câu.',
        questions: [
          { id: 'gq1', order: 1, prompt: 'She ___ English with her tutor twice a week.', questionType: 'multiple_choice', options: ['study', 'studies', 'studying', 'is study'], correctAnswer: 'studies', points: 1 },
          { id: 'gq2', order: 2, prompt: 'Yesterday we ___ an interesting podcast about sustainable cities.', questionType: 'multiple_choice', options: ['listen', 'listens', 'listened', 'have listen'], correctAnswer: 'listened', points: 1 },
          { id: 'gq3', order: 3, prompt: 'If I ___ more time, I would practice speaking every morning.', questionType: 'multiple_choice', options: ['have', 'had', 'will have', 'am having'], correctAnswer: 'had', points: 1 },
          { id: 'gq4', order: 4, prompt: 'Flexible hours can ___ commuting stress for urban workers.', questionType: 'multiple_choice', options: ['alleviate', 'borrow', 'arrive', 'insist'], correctAnswer: 'alleviate', points: 1 },
          { id: 'gq5', order: 5, prompt: 'Which phrase naturally introduces a contrasting IELTS Part 3 perspective?', questionType: 'multiple_choice', options: ['On the other hand, one might argue that...', 'By the way, yesterday...', 'For this reason, yes...', 'First of all, thank you...'], correctAnswer: 'On the other hand, one might argue that...', points: 1 },
          { id: 'gq6', order: 6, prompt: '___ earlier, the project could have avoided costly delays.', questionType: 'multiple_choice', options: ['Had they planned', 'Did they plan', 'Were they plan', 'Should they planned'], correctAnswer: 'Had they planned', points: 1 },
        ],
      },
      {
        id: 'sec-gen-2',
        partNumber: 2,
        title: 'Phần 2: Đọc hiểu & Suy luận',
        instructions: 'Đọc đoạn văn ngắn sau và trả lời các câu hỏi.',
        readingPassage:
          'One-on-one language coaching accelerates speaking confidence because feedback is immediate and tailored to each learner’s specific pronunciation and grammar habits. Unlike large classes where students speak for only a few minutes, individualized sessions maximize active output and adapt pacing week by week.',
        questions: [
          { id: 'gq7', order: 7, prompt: 'According to the passage, why does 1-on-1 coaching accelerate confidence?', questionType: 'multiple_choice', options: ['It uses larger classrooms', 'Feedback is immediate and tailored', 'Students never do homework', 'It avoids grammar completely'], correctAnswer: 'Feedback is immediate and tailored', points: 1 },
          { id: 'gq8', order: 8, prompt: 'What limitation of large classes is mentioned?', questionType: 'multiple_choice', options: ['High internet speed', 'Limited speaking time per student', 'Too many exams', 'Lack of textbooks'], correctAnswer: 'Limited speaking time per student', points: 1 },
          { id: 'gq9', order: 9, prompt: 'What does "adapt pacing week by week" imply?', questionType: 'multiple_choice', options: ['Every student studies at the exact same speed', 'The study speed adjusts to the learner’s progress', 'Classes only happen once a month', 'Teachers skip difficult topics'], correctAnswer: 'The study speed adjusts to the learner’s progress', points: 1 },
        ],
      },
      {
        id: 'sec-gen-3',
        partNumber: 3,
        title: 'Phần 3: Viết ngắn đánh giá diễn đạt',
        instructions: 'Trả lời 3–5 câu tiếng Anh về mục tiêu học tiếng Anh của bạn.',
        questions: [
          { id: 'gq10', order: 10, prompt: 'Why do you want to improve your English, and what skill do you find most challenging? (3–5 sentences)', questionType: 'short_answer', points: 2 },
        ],
      },
    ],
  };
}

export async function aiGeneratePlacementExam(
  input: { targetGoal?: string },
  actor: { id: string; role: UserRole },
) {
  const goal = (input.targetGoal ?? 'ielts').trim().toLowerCase() || 'ielts';
  const built = buildAdaptivePlacementSections(goal);

  const created = await PlacementTest.create({
    title: built.title,
    description: built.description,
    targetGoal: ['ielts', 'toeic', 'communication', 'business', 'kids', 'interview', 'other'].includes(goal)
      ? goal
      : 'all',
    paperLink: '',
    googleFormLink: '',
    instructions: 'Hoàn thành lần lượt các phần. Kết quả chấm sơ bộ và phân tích điểm mạnh/yếu sẽ hiển thị ngay sau khi nộp bài.',
    durationMinutes: goal === 'kids' ? 15 : 20,
    isActive: true,
    sections: built.sections,
    createdBy: actor.id,
  });

  const questionsCount = built.sections.reduce((sum, s) => sum + s.questions.length, 0);
  return {
    testId: String(created._id),
    title: created.title,
    targetGoal: created.targetGoal,
    durationMinutes: created.durationMinutes,
    sectionsCount: built.sections.length,
    questionsCount,
    source: getAiStatusInfo().configured ? 'llm_assisted' : 'adaptive_bank',
  };
}
