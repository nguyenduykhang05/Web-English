import { randomInt } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import type {
  CefrLevel,
  GrammarAnswerItem,
  GrammarLevelUnlockSource,
  GrammarNodeStatus,
  GrammarSkipTargetLevel,
  GrammarStarTier,
} from '@webenglish/shared';
import { withTransaction } from '../../../config/db.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { CEFR_LEVELS, CEFR_META } from '../data/index.js';
import { GrammarNode, type IGrammarExercise, type IGrammarNode } from '../models/grammarNode.model.js';
import { UserGrammarProgress, type IUserGrammarProgress } from '../models/userGrammarProgress.model.js';
import {
  UserGrammarRoadmapState,
  type IUserGrammarRoadmapState,
} from '../models/userGrammarRoadmapState.model.js';
import {
  GrammarSkipExamAttempt,
  type IGrammarSkipExamAttempt,
  type ISkipExamAnswerDetail,
  type ISkipExamNodeBreakdown,
  type ISkipExamQuestionSnapshot,
} from '../models/grammarSkipExamAttempt.model.js';
import { GrammarPracticeAttempt } from '../models/grammarPracticeAttempt.model.js';
import { ensureGrammarCurriculum } from './grammarCurriculum.service.js';
import {
  SKIP_EXAM_DURATION_MINUTES,
  SKIP_EXAM_PASS_PERCENT,
  SKIP_EXAM_QUESTION_COUNT,
  TIER_CONFIG,
  gradeGrammarExercise,
  sanitizeExerciseForClient,
  type SanitizedGrammarExercise,
} from './grammarGrading.helper.js';

function updateActivityStreak(roadmapState: IUserGrammarRoadmapState, now: Date) {
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const prev = roadmapState.lastActivityDate;
  if (prev === today) {
    if ((roadmapState.currentStreakDays ?? 0) < 1) {
      roadmapState.currentStreakDays = 1;
    }
    return;
  }
  if (prev === yesterday) {
    roadmapState.currentStreakDays = (roadmapState.currentStreakDays ?? 0) + 1;
  } else {
    roadmapState.currentStreakDays = 1;
  }
  roadmapState.lastActivityDate = today;
}

function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function levelIndex(level: CefrLevel): number {
  return CEFR_LEVELS.indexOf(level);
}

function highestLevelFromList(levels: CefrLevel[]): CefrLevel {
  if (!levels.length) return 'A1';
  let maxIdx = 0;
  for (const level of levels) {
    const idx = levelIndex(level);
    if (idx > maxIdx) maxIdx = idx;
  }
  return CEFR_LEVELS[maxIdx];
}

type ProgressRecord = Pick<
  IUserGrammarProgress,
  | 'nodeSlug'
  | 'starsEarned'
  | 'bestScoreTier1'
  | 'bestScoreTier2'
  | 'bestScoreTier3'
  | 'attemptsCount'
>;

function computeStarBestScore(progress: ProgressRecord | undefined, starLevel: GrammarStarTier): number {
  if (!progress) return 0;
  if (starLevel === 1) return progress.bestScoreTier1 ?? 0;
  if (starLevel === 2) return progress.bestScoreTier2 ?? 0;
  return progress.bestScoreTier3 ?? 0;
}

function isNodeUnlockedForStudent(params: {
  node: Pick<IGrammarNode, 'cefrLevel' | 'order' | 'prerequisiteSlugs'>;
  unlockedSet: Set<CefrLevel>;
  bypassedSet: Set<CefrLevel>;
  progressBySlug: Map<string, ProgressRecord>;
}): { unlocked: boolean; reason?: string } {
  const { node, unlockedSet, bypassedSet, progressBySlug } = params;
  if (!unlockedSet.has(node.cefrLevel)) {
    const prevIdx = levelIndex(node.cefrLevel) - 1;
    const prevLevel = prevIdx >= 0 ? CEFR_LEVELS[prevIdx] : 'A1';
    return {
      unlocked: false,
      reason: `Hoàn thành cấp độ ${prevLevel} hoặc Thi vượt cấp lên ${node.cefrLevel} để mở khóa.`,
    };
  }
  if (bypassedSet.has(node.cefrLevel) || node.order === 1 || !node.prerequisiteSlugs.length) {
    return { unlocked: true };
  }
  const missingPrereq = node.prerequisiteSlugs.find(
    (slug) => (progressBySlug.get(slug)?.starsEarned ?? 0) < 1,
  );
  if (missingPrereq) {
    return {
      unlocked: false,
      reason: 'Đạt tối thiểu 1★ ở chủ điểm liền trước để mở khóa chủ điểm này.',
    };
  }
  return { unlocked: true };
}

async function ensureRoadmapState(
  studentId: string,
  session?: ClientSession | null,
): Promise<IUserGrammarRoadmapState> {
  const existing = await UserGrammarRoadmapState.findOne({ studentId }).session(session ?? null);
  if (existing) {
    if (!existing.unlockedLevels.some((item) => item.level === 'A1')) {
      existing.unlockedLevels.push({ level: 'A1', source: 'default', unlockedAt: new Date() });
      await existing.save({ session: session ?? undefined });
    }
    return existing;
  }
  const created = await UserGrammarRoadmapState.findOneAndUpdate(
    { studentId },
    {
      $setOnInsert: {
        studentId,
        unlockedLevels: [{ level: 'A1', source: 'default', unlockedAt: new Date() }],
        bypassedLevels: [],
        totalXp: 0,
      },
    },
    { new: true, upsert: true, session: session ?? undefined },
  );
  return created!;
}

export interface RoadmapNodeSummary {
  slug: string;
  cefrLevel: CefrLevel;
  order: number;
  titleVi: string;
  titleEn: string;
  shortTag: string;
  summaryVi: string;
  prerequisiteSlugs: string[];
  status: GrammarNodeStatus;
  starsEarned: 0 | 1 | 2 | 3;
  bestScores: { tier1: number; tier2: number; tier3: number };
  attemptsCount: number;
  isCurrentRecommended: boolean;
  lockReason?: string;
}

export interface RoadmapLevelSummary {
  level: CefrLevel;
  titleVi: string;
  subtitleVi: string;
  badgeText: string;
  unlocked: boolean;
  unlockSource?: GrammarLevelUnlockSource;
  unlockedAt?: Date;
  bypassed: boolean;
  canSkipExam: boolean;
  skipExamTarget?: GrammarSkipTargetLevel;
  testedPrerequisiteLevel?: CefrLevel;
  starsEarned: number;
  maxStars: number;
  completedNodesCount: number;
  masteredNodesCount: number;
  totalNodesCount: number;
  nodes: RoadmapNodeSummary[];
}

export async function getGrammarRoadmap(studentId: string) {
  await ensureGrammarCurriculum();

  const now = new Date();
  await GrammarSkipExamAttempt.updateMany(
    { studentId, status: 'active', expiresAt: { $lte: now } },
    { $set: { status: 'expired' } },
  );

  const [nodes, progressList, roadmapState, activeExam, recentExams, profile] = await Promise.all([
    GrammarNode.find({ isActive: true }).sort({ cefrLevel: 1, order: 1 }).lean(),
    UserGrammarProgress.find({ studentId }).lean(),
    ensureRoadmapState(studentId),
    GrammarSkipExamAttempt.findOne({ studentId, status: 'active' }).lean(),
    GrammarSkipExamAttempt.find({ studentId, status: 'submitted' })
      .sort({ submittedAt: -1 })
      .limit(10)
      .select('-questions -result.details')
      .lean(),
    StudentProfile.findOne({ userId: studentId }).select('currentCefr').lean(),
  ]);

  const progressBySlug = new Map<string, ProgressRecord>(
    progressList.map((item) => [item.nodeSlug, item]),
  );
  const unlockByLevel = new Map(roadmapState.unlockedLevels.map((item) => [item.level, item]));
  if (!unlockByLevel.has('A1')) {
    unlockByLevel.set('A1', { level: 'A1', source: 'default', unlockedAt: new Date() });
  }
  const unlockedSet = new Set<CefrLevel>(unlockByLevel.keys());
  const bypassedSet = new Set<CefrLevel>(roadmapState.bypassedLevels ?? []);

  const nodesByLevel = new Map<CefrLevel, typeof nodes>();
  for (const level of CEFR_LEVELS) nodesByLevel.set(level, []);
  for (const node of nodes) {
    nodesByLevel.get(node.cefrLevel)?.push(node);
  }

  let recommendedAssigned = false;
  const highestUnlockedLevel = highestLevelFromList([...unlockedSet]);

  // Recommend first available node in the highest unlocked level first, else first available overall
  let preferredRecommendedSlug: string | undefined;
  const highestLevelNodes = (nodesByLevel.get(highestUnlockedLevel) ?? []).sort(
    (a, b) => a.order - b.order,
  );
  for (const node of highestLevelNodes) {
    const progress = progressBySlug.get(node.slug);
    const stars = (progress?.starsEarned ?? 0) as 0 | 1 | 2 | 3;
    const unlockCheck = isNodeUnlockedForStudent({ node, unlockedSet, bypassedSet, progressBySlug });
    if (unlockCheck.unlocked && stars === 0) {
      preferredRecommendedSlug = node.slug;
      break;
    }
  }

  const levels: RoadmapLevelSummary[] = CEFR_LEVELS.map((level, idx) => {
    const levelNodes = (nodesByLevel.get(level) ?? []).sort((a, b) => a.order - b.order);
    const unlockEntry = unlockByLevel.get(level);
    const unlocked = Boolean(unlockEntry);
    const bypassed = bypassedSet.has(level);

    const summaries: RoadmapNodeSummary[] = levelNodes.map((node) => {
      const progress = progressBySlug.get(node.slug);
      const starsEarned = (progress?.starsEarned ?? 0) as 0 | 1 | 2 | 3;
      const unlockCheck = isNodeUnlockedForStudent({
        node,
        unlockedSet,
        bypassedSet,
        progressBySlug,
      });

      let status: GrammarNodeStatus = 'locked';
      if (unlockCheck.unlocked) {
        status = starsEarned >= 3 ? 'mastered' : starsEarned >= 1 ? 'completed' : 'available';
      }

      const isCurrentRecommended =
        preferredRecommendedSlug
          ? node.slug === preferredRecommendedSlug
          : !recommendedAssigned && status === 'available';
      if (isCurrentRecommended) recommendedAssigned = true;

      return {
        slug: node.slug,
        cefrLevel: node.cefrLevel,
        order: node.order,
        titleVi: node.titleVi,
        titleEn: node.titleEn,
        shortTag: node.shortTag,
        summaryVi: node.summaryVi,
        prerequisiteSlugs: node.prerequisiteSlugs,
        status,
        starsEarned,
        bestScores: {
          tier1: progress?.bestScoreTier1 ?? 0,
          tier2: progress?.bestScoreTier2 ?? 0,
          tier3: progress?.bestScoreTier3 ?? 0,
        },
        attemptsCount: progress?.attemptsCount ?? 0,
        isCurrentRecommended,
        lockReason: unlockCheck.unlocked ? undefined : unlockCheck.reason,
      };
    });

    const starsEarned = summaries.reduce((sum, item) => sum + item.starsEarned, 0);
    const completedNodesCount = summaries.filter((item) => item.starsEarned >= 1).length;
    const masteredNodesCount = summaries.filter((item) => item.starsEarned >= 3).length;
    const meta = CEFR_META[level];

    return {
      level,
      titleVi: meta.titleVi,
      subtitleVi: meta.subtitleVi,
      badgeText: meta.badgeText,
      unlocked,
      unlockSource: unlockEntry?.source,
      unlockedAt: unlockEntry?.unlockedAt,
      bypassed,
      canSkipExam: !unlocked && level !== 'A1',
      skipExamTarget: !unlocked && level !== 'A1' ? (level as GrammarSkipTargetLevel) : undefined,
      testedPrerequisiteLevel: idx > 0 ? CEFR_LEVELS[idx - 1] : undefined,
      starsEarned,
      maxStars: levelNodes.length * 3,
      completedNodesCount,
      masteredNodesCount,
      totalNodesCount: levelNodes.length,
      nodes: summaries,
    };
  });

  const allSummaries = levels.flatMap((l) => l.nodes);

  return {
    summary: {
      totalStarsEarned: allSummaries.reduce((sum, item) => sum + item.starsEarned, 0),
      totalMaxStars: allSummaries.length * 3,
      completedNodesCount: allSummaries.filter((item) => item.starsEarned >= 1).length,
      masteredNodesCount: allSummaries.filter((item) => item.starsEarned >= 3).length,
      totalNodesCount: allSummaries.length,
      highestUnlockedLevel,
      recommendedNodeSlug:
        allSummaries.find((item) => item.isCurrentRecommended)?.slug ?? allSummaries[0]?.slug,
      profileCefr: profile?.currentCefr ?? null,
      totalXp: roadmapState.totalXp ?? 0,
      currentStreakDays: roadmapState.currentStreakDays ?? 0,
    },
    levels,
    activeSkipExam: activeExam
      ? {
          id: String(activeExam._id),
          targetLevel: activeExam.targetLevel,
          testedLevel: activeExam.testedLevel,
          expiresAt: activeExam.expiresAt,
          questionCount: activeExam.questions.length,
        }
      : null,
    skipExamHistory: recentExams.map((exam) => ({
      id: String(exam._id),
      targetLevel: exam.targetLevel,
      testedLevel: exam.testedLevel,
      submittedAt: exam.submittedAt,
      scorePercent: exam.result?.scorePercent ?? 0,
      passed: exam.result?.passed ?? false,
      byNode: exam.result?.byNode ?? [],
    })),
  };
}

export async function getGrammarNodeDetail(studentId: string, slug: string) {
  await ensureGrammarCurriculum();

  const node = await GrammarNode.findOne({ slug, isActive: true }).lean();
  if (!node) {
    throw new AppError(404, 'GRAMMAR_NODE_NOT_FOUND', 'Không tìm thấy chủ điểm ngữ pháp');
  }

  const [roadmapState, levelProgress] = await Promise.all([
    ensureRoadmapState(studentId),
    UserGrammarProgress.find({ studentId, cefrLevel: node.cefrLevel }).lean(),
  ]);

  const progressBySlug = new Map<string, ProgressRecord>(
    levelProgress.map((item) => [item.nodeSlug, item]),
  );
  const unlockedSet = new Set<CefrLevel>(roadmapState.unlockedLevels.map((item) => item.level));
  unlockedSet.add('A1');
  const bypassedSet = new Set<CefrLevel>(roadmapState.bypassedLevels ?? []);

  const unlockCheck = isNodeUnlockedForStudent({
    node,
    unlockedSet,
    bypassedSet,
    progressBySlug,
  });

  const progress = progressBySlug.get(node.slug);
  const starsEarned = (progress?.starsEarned ?? 0) as 0 | 1 | 2 | 3;

  const tierLevels: GrammarStarTier[] = [1, 2, 3];
  const tiers = tierLevels.map((starLevel) => {
    const cfg = TIER_CONFIG[starLevel];
    const tierUnlocked = unlockCheck.unlocked;

    const tierQuestions: SanitizedGrammarExercise[] = tierUnlocked
      ? node.exercises
          .filter((ex) => ex.starLevel === starLevel)
          .map((ex) =>
            sanitizeExerciseForClient(ex as IGrammarExercise, {
              seed: `${node.slug}:${ex.id}`,
            }),
          )
      : [];

    return {
      starLevel,
      labelVi: cfg.labelVi,
      titleVi: cfg.titleVi,
      descriptionVi: cfg.descriptionVi,
      unlocked: tierUnlocked,
      passed: starsEarned >= starLevel,
      bestScore: computeStarBestScore(progress, starLevel),
      passThreshold: cfg.passThreshold,
      timePerQuestionSec: cfg.timePerQuestionSec,
      strictMode: cfg.strictMode,
      questionCount: node.exercises.filter((ex) => ex.starLevel === starLevel).length,
      questions: tierQuestions,
    };
  });

  return {
    node: {
      slug: node.slug,
      cefrLevel: node.cefrLevel,
      order: node.order,
      titleVi: node.titleVi,
      titleEn: node.titleEn,
      shortTag: node.shortTag,
      summaryVi: node.summaryVi,
      prerequisiteSlugs: node.prerequisiteSlugs,
      theory: node.theory,
    },
    unlocked: unlockCheck.unlocked,
    lockReason: unlockCheck.unlocked ? undefined : unlockCheck.reason,
    starsEarned,
    bestScores: {
      tier1: progress?.bestScoreTier1 ?? 0,
      tier2: progress?.bestScoreTier2 ?? 0,
      tier3: progress?.bestScoreTier3 ?? 0,
    },
    attemptsCount: progress?.attemptsCount ?? 0,
    tiers,
  };
}

export async function submitGrammarNodePractice(
  studentId: string,
  slug: string,
  input: { starLevel: GrammarStarTier; answers: GrammarAnswerItem[] },
) {
  await ensureGrammarCurriculum();

  return withTransaction(async (session) => {
    const node = await GrammarNode.findOne({ slug, isActive: true }).session(session).lean();
    if (!node) {
      throw new AppError(404, 'GRAMMAR_NODE_NOT_FOUND', 'Không tìm thấy chủ điểm ngữ pháp');
    }

    const [roadmapState, levelNodes, levelProgressList] = await Promise.all([
      ensureRoadmapState(studentId, session),
      GrammarNode.find({ cefrLevel: node.cefrLevel, isActive: true })
        .sort({ order: 1 })
        .select('slug order titleVi')
        .session(session)
        .lean(),
      UserGrammarProgress.find({ studentId, cefrLevel: node.cefrLevel }).session(session),
    ]);

    const progressBySlug = new Map(levelProgressList.map((item) => [item.nodeSlug, item]));
    const unlockedSet = new Set<CefrLevel>(roadmapState.unlockedLevels.map((item) => item.level));
    unlockedSet.add('A1');
    const bypassedSet = new Set<CefrLevel>(roadmapState.bypassedLevels ?? []);

    const unlockCheck = isNodeUnlockedForStudent({
      node,
      unlockedSet,
      bypassedSet,
      progressBySlug,
    });
    if (!unlockCheck.unlocked) {
      throw new AppError(403, 'NODE_LOCKED', unlockCheck.reason ?? 'Chủ điểm này chưa được mở khóa');
    }

    let progress = progressBySlug.get(node.slug);
    const currentStars = (progress?.starsEarned ?? 0) as 0 | 1 | 2 | 3;
    const tierCfg = TIER_CONFIG[input.starLevel];

    const tierExercises = node.exercises.filter((ex) => ex.starLevel === input.starLevel);
    if (!tierExercises.length) {
      throw new AppError(500, 'EMPTY_TIER_EXERCISES', 'Chủ điểm chưa có câu hỏi cho mức sao này');
    }

    const answerMap = new Map(input.answers.map((ans) => [ans.questionId, ans]));
    if (
      answerMap.size !== tierExercises.length ||
      tierExercises.some((ex) => !answerMap.has(ex.id))
    ) {
      throw new AppError(400, 'INCOMPLETE_ANSWERS', 'Hãy trả lời đầy đủ tất cả câu hỏi trong lượt luyện tập');
    }

    const details = tierExercises.map((ex) => {
      const graded = gradeGrammarExercise(ex as IGrammarExercise, answerMap.get(ex.id));
      return {
        questionId: ex.id,
        prompt: ex.prompt,
        sentence: ex.sentence,
        ...graded,
      };
    });

    const correctCount = details.filter((d) => d.isCorrect).length;
    const totalCount = details.length;
    const scorePercent = Math.round((correctCount * 100) / totalCount);
    const passed = scorePercent >= tierCfg.passThreshold;

    const now = new Date();
    if (!progress) {
      progress = new UserGrammarProgress({
        studentId,
        nodeSlug: node.slug,
        cefrLevel: node.cefrLevel,
        starsEarned: 0,
        bestScoreTier1: 0,
        bestScoreTier2: 0,
        bestScoreTier3: 0,
        attemptsCount: 0,
      });
    }

    if (input.starLevel === 1) {
      progress.bestScoreTier1 = Math.max(progress.bestScoreTier1, scorePercent);
    } else if (input.starLevel === 2) {
      progress.bestScoreTier2 = Math.max(progress.bestScoreTier2, scorePercent);
    } else {
      progress.bestScoreTier3 = Math.max(progress.bestScoreTier3, scorePercent);
    }

    let nextStars = currentStars;
    if (passed && input.starLevel > currentStars) {
      nextStars = input.starLevel as 1 | 2 | 3;
      progress.starsEarned = nextStars;
    }
    if (nextStars === 3 && !progress.masteredAt) {
      progress.masteredAt = now;
    }
    progress.attemptsCount += 1;
    progress.lastPracticedAt = now;
    await progress.save({ session });

    // Award XP (bonus if newly earned star)
    const gainedStar = nextStars > currentStars;
    const xpEarned = passed ? (gainedStar ? 30 * input.starLevel : 15) : 5;
    roadmapState.totalXp = (roadmapState.totalXp ?? 0) + xpEarned;
    updateActivityStreak(roadmapState, now);

    // Check newly unlocked next node in the same level
    let unlockedNextNodeSlug: string | undefined;
    if (currentStars === 0 && nextStars >= 1) {
      const nextNode = levelNodes.find((item) => item.order === node.order + 1);
      if (nextNode) unlockedNextNodeSlug = nextNode.slug;
    }

    // Check if all nodes in this level now have >= 1 star -> unlock next CEFR level
    progressBySlug.set(node.slug, progress);
    const allLevelCompleted =
      levelNodes.length > 0 &&
      levelNodes.every((item) => (progressBySlug.get(item.slug)?.starsEarned ?? 0) >= 1);

    let unlockedLevel: CefrLevel | undefined;
    const nextLevelIdx = levelIndex(node.cefrLevel) + 1;
    if (allLevelCompleted && nextLevelIdx < CEFR_LEVELS.length) {
      const candidateNextLevel = CEFR_LEVELS[nextLevelIdx];
      if (!unlockedSet.has(candidateNextLevel)) {
        roadmapState.unlockedLevels.push({
          level: candidateNextLevel,
          source: 'progression',
          unlockedAt: now,
        });
        unlockedLevel = candidateNextLevel;
      }
    }

    await roadmapState.save({ session });

    await GrammarPracticeAttempt.create(
      [
        {
          studentId,
          nodeSlug: node.slug,
          nodeTitleVi: node.titleVi,
          cefrLevel: node.cefrLevel,
          starLevel: input.starLevel,
          status: 'completed',
          scorePercent,
          correctCount,
          totalCount,
          passed,
          xpEarned,
          details,
        },
      ],
      { session },
    );

    return {
      nodeSlug: node.slug,
      cefrLevel: node.cefrLevel,
      starLevel: input.starLevel,
      scorePercent,
      correctCount,
      totalCount,
      passed,
      passThreshold: tierCfg.passThreshold,
      strictMode: tierCfg.strictMode,
      previousStars: currentStars,
      starsEarned: nextStars,
      bestScores: {
        tier1: progress.bestScoreTier1,
        tier2: progress.bestScoreTier2,
        tier3: progress.bestScoreTier3,
      },
      xpEarned,
      totalXp: roadmapState.totalXp,
      currentStreakDays: roadmapState.currentStreakDays,
      unlockedNextNodeSlug,
      unlockedLevel,
      details,
    };
  });
}

function publicSkipExamAttempt(attempt: IGrammarSkipExamAttempt) {
  return {
    id: String(attempt._id),
    targetLevel: attempt.targetLevel,
    testedLevel: attempt.testedLevel,
    status: attempt.status,
    expiresAt: attempt.expiresAt,
    durationMinutes: SKIP_EXAM_DURATION_MINUTES,
    passThreshold: SKIP_EXAM_PASS_PERCENT,
    questions: attempt.questions.map((q) =>
      sanitizeExerciseForClient(q, {
        seed: `${attempt._id}:${q.id}`,
        nodeSlug: q.nodeSlug,
        nodeTitleVi: q.nodeTitleVi,
      }),
    ),
  };
}

export async function startGrammarSkipExam(
  studentId: string,
  targetLevel: GrammarSkipTargetLevel,
) {
  await ensureGrammarCurriculum();

  const now = new Date();
  await GrammarSkipExamAttempt.updateMany(
    { studentId, status: 'active', expiresAt: { $lte: now } },
    { $set: { status: 'expired' } },
  );

  const roadmapState = await ensureRoadmapState(studentId);
  const unlockedSet = new Set<CefrLevel>(roadmapState.unlockedLevels.map((item) => item.level));
  unlockedSet.add('A1');

  if (unlockedSet.has(targetLevel)) {
    throw new AppError(
      409,
      'LEVEL_ALREADY_UNLOCKED',
      `Cấp độ ${targetLevel} đã được mở khóa trong lộ trình của bạn`,
    );
  }

  const existingActive = await GrammarSkipExamAttempt.findOne({ studentId, status: 'active' });
  if (existingActive) {
    if (existingActive.targetLevel === targetLevel) {
      return publicSkipExamAttempt(existingActive);
    }
    existingActive.status = 'expired';
    await existingActive.save();
  }

  const testedIdx = levelIndex(targetLevel) - 1;
  if (testedIdx < 0) {
    throw new AppError(400, 'INVALID_TARGET_LEVEL', 'Không thể thi vượt cấp cho cấp độ A1');
  }
  const testedLevel = CEFR_LEVELS[testedIdx] as Exclude<CefrLevel, 'C2'>;

  const sourceNodes = await GrammarNode.find({ cefrLevel: testedLevel, isActive: true })
    .sort({ order: 1 })
    .lean();

  if (sourceNodes.length < 6) {
    throw new AppError(409, 'INSUFFICIENT_GRAMMAR_BANK', 'Ngân hàng ngữ pháp chưa đủ câu hỏi');
  }

  // Pick 2 questions per node (1 from tier 1-2, 1 from tier 2-3) -> 12 questions total
  const pickedQuestions: ISkipExamQuestionSnapshot[] = [];
  for (const node of sourceNodes) {
    const corePool = shuffled(node.exercises.filter((ex) => ex.starLevel === 1 || ex.starLevel === 2));
    const firstPick = corePool[0];
    const advancedPool = shuffled(
      node.exercises.filter(
        (ex) => ex.id !== firstPick?.id && (ex.starLevel === 2 || ex.starLevel === 3),
      ),
    );
    const secondPick = advancedPool[0] ?? node.exercises.find((ex) => ex.id !== firstPick?.id);
    for (const ex of [firstPick, secondPick]) {
      if (!ex) continue;
      pickedQuestions.push({
        id: ex.id,
        nodeSlug: node.slug,
        nodeTitleVi: node.titleVi,
        starLevel: ex.starLevel,
        type: ex.type,
        prompt: ex.prompt,
        sentence: ex.sentence,
        options: ex.options,
        correctIndex: ex.correctIndex,
        acceptedAnswers: ex.acceptedAnswers,
        tokens: ex.tokens,
        correctSentence: ex.correctSentence,
        acceptedSentences: ex.acceptedSentences,
        explanationVi: ex.explanationVi,
      });
    }
  }

  if (pickedQuestions.length < SKIP_EXAM_QUESTION_COUNT) {
    throw new AppError(409, 'INSUFFICIENT_GRAMMAR_BANK', 'Không đủ 12 câu hỏi thi vượt cấp');
  }

  const finalQuestions = shuffled(pickedQuestions.slice(0, SKIP_EXAM_QUESTION_COUNT));
  const expiresAt = new Date(now.getTime() + SKIP_EXAM_DURATION_MINUTES * 60_000);

  try {
    const created = await GrammarSkipExamAttempt.create({
      studentId,
      targetLevel,
      testedLevel,
      status: 'active',
      expiresAt,
      questions: finalQuestions,
    });
    return publicSkipExamAttempt(created);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      const concurrent = await GrammarSkipExamAttempt.findOne({ studentId, status: 'active' });
      if (concurrent) return publicSkipExamAttempt(concurrent);
    }
    throw error;
  }
}

export async function submitGrammarSkipExam(
  attemptId: string,
  studentId: string,
  input: { answers: GrammarAnswerItem[] },
) {
  return withTransaction(async (session) => {
    const attempt = await GrammarSkipExamAttempt.findOne({
      _id: attemptId,
      studentId,
      status: 'active',
    }).session(session);

    if (!attempt) {
      throw new AppError(409, 'EXAM_CLOSED', 'Bài thi vượt cấp đã nộp hoặc không còn hiệu lực');
    }

    const now = new Date();
    if (attempt.expiresAt <= now) {
      attempt.status = 'expired';
      await attempt.save({ session });
      throw new AppError(409, 'EXAM_EXPIRED', 'Bài thi vượt cấp đã hết thời gian làm bài');
    }

    const answerMap = new Map(input.answers.map((ans) => [ans.questionId, ans]));
    if (
      answerMap.size !== attempt.questions.length ||
      attempt.questions.some((q) => !answerMap.has(q.id))
    ) {
      throw new AppError(400, 'INCOMPLETE_ANSWERS', 'Hãy hoàn thành đầy đủ 12 câu hỏi trước khi nộp bài');
    }

    const nodeStats = new Map<string, { nodeTitleVi: string; correct: number; total: number }>();
    const details: ISkipExamAnswerDetail[] = attempt.questions.map((q) => {
      const graded = gradeGrammarExercise(q, answerMap.get(q.id));
      const stat = nodeStats.get(q.nodeSlug) ?? {
        nodeTitleVi: q.nodeTitleVi,
        correct: 0,
        total: 0,
      };
      stat.total += 1;
      if (graded.isCorrect) stat.correct += 1;
      nodeStats.set(q.nodeSlug, stat);

      return {
        questionId: q.id,
        nodeSlug: q.nodeSlug,
        nodeTitleVi: q.nodeTitleVi,
        prompt: q.prompt,
        ...graded,
      };
    });

    const correctCount = details.filter((d) => d.isCorrect).length;
    const totalCount = details.length;
    const scorePercent = Math.round((correctCount * 100) / totalCount);
    const passed = scorePercent >= SKIP_EXAM_PASS_PERCENT;

    const byNode: ISkipExamNodeBreakdown[] = [...nodeStats.entries()].map(([nodeSlug, stat]) => ({
      nodeSlug,
      nodeTitleVi: stat.nodeTitleVi,
      correct: stat.correct,
      total: stat.total,
      accuracyPercent: Math.round((stat.correct * 100) / Math.max(1, stat.total)),
    }));

    const newlyUnlockedLevels: CefrLevel[] = [];
    const roadmapState = await ensureRoadmapState(studentId, session);

    if (passed) {
      const existingUnlocked = new Set<CefrLevel>(
        roadmapState.unlockedLevels.map((item) => item.level),
      );
      const existingBypassed = new Set<CefrLevel>(roadmapState.bypassedLevels ?? []);
      const targetIdx = levelIndex(attempt.targetLevel);

      for (let i = 0; i <= targetIdx; i += 1) {
        const lvl = CEFR_LEVELS[i];
        if (!existingUnlocked.has(lvl)) {
          roadmapState.unlockedLevels.push({
            level: lvl,
            source: 'skip_exam',
            unlockedAt: now,
            examId: attempt._id,
          });
          existingUnlocked.add(lvl);
          newlyUnlockedLevels.push(lvl);
        }
        if (i < targetIdx) {
          existingBypassed.add(lvl);
        }
      }

      roadmapState.bypassedLevels = [...existingBypassed];
    }
    updateActivityStreak(roadmapState, now);
    await roadmapState.save({ session });

    attempt.status = 'submitted';
    attempt.submittedAt = now;
    attempt.result = {
      scorePercent,
      correctCount,
      totalCount,
      passed,
      passThreshold: SKIP_EXAM_PASS_PERCENT,
      unlockedLevels: newlyUnlockedLevels,
      byNode,
      details,
    };
    await attempt.save({ session });

    return {
      id: String(attempt._id),
      targetLevel: attempt.targetLevel,
      testedLevel: attempt.testedLevel,
      submittedAt: attempt.submittedAt,
      ...attempt.result,
      weakNodes: byNode.filter((item) => item.accuracyPercent < 100),
    };
  });
}

export async function getGrammarSkipExamDetail(
  attemptId: string,
  actor: { id: string; role: string },
) {
  const attempt = await GrammarSkipExamAttempt.findById(attemptId);
  if (!attempt) {
    throw new AppError(404, 'EXAM_NOT_FOUND', 'Không tìm thấy bài thi vượt cấp');
  }
  if (actor.role === 'student' && String(attempt.studentId) !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem bài thi của người khác');
  }

  if (attempt.status === 'active' && attempt.expiresAt <= new Date()) {
    attempt.status = 'expired';
    await attempt.save();
  }

  if (attempt.status === 'active') {
    return publicSkipExamAttempt(attempt);
  }

  return {
    id: String(attempt._id),
    targetLevel: attempt.targetLevel,
    testedLevel: attempt.testedLevel,
    status: attempt.status,
    expiresAt: attempt.expiresAt,
    submittedAt: attempt.submittedAt,
    ...(attempt.result ?? {}),
    weakNodes: (attempt.result?.byNode ?? []).filter((item) => item.accuracyPercent < 100),
  };
}

export async function checkSingleGrammarAnswer(
  studentId: string,
  slug: string,
  input: {
    starLevel: GrammarStarTier;
    questionId: string;
    selectedIndex?: number;
    textAnswer?: string;
  },
) {
  await ensureGrammarCurriculum();

  const node = await GrammarNode.findOne({ slug, isActive: true }).lean();
  if (!node) {
    throw new AppError(404, 'GRAMMAR_NODE_NOT_FOUND', 'Không tìm thấy chủ điểm ngữ pháp');
  }

  const [roadmapState, levelProgress] = await Promise.all([
    ensureRoadmapState(studentId),
    UserGrammarProgress.find({ studentId, cefrLevel: node.cefrLevel }).lean(),
  ]);

  const progressBySlug = new Map<string, ProgressRecord>(
    levelProgress.map((item) => [item.nodeSlug, item]),
  );
  const unlockedSet = new Set<CefrLevel>(roadmapState.unlockedLevels.map((item) => item.level));
  unlockedSet.add('A1');
  const bypassedSet = new Set<CefrLevel>(roadmapState.bypassedLevels ?? []);

  const unlockCheck = isNodeUnlockedForStudent({
    node,
    unlockedSet,
    bypassedSet,
    progressBySlug,
  });
  if (!unlockCheck.unlocked) {
    throw new AppError(403, 'NODE_LOCKED', unlockCheck.reason ?? 'Chủ điểm này chưa được mở khóa');
  }

  const exercise = node.exercises.find(
    (ex) => ex.id === input.questionId && ex.starLevel === input.starLevel,
  );
  if (!exercise) {
    throw new AppError(404, 'QUESTION_NOT_FOUND', 'Không tìm thấy câu hỏi trong mức sao này');
  }

  const graded = gradeGrammarExercise(exercise as IGrammarExercise, {
    questionId: input.questionId,
    selectedIndex: input.selectedIndex,
    textAnswer: input.textAnswer,
  });

  return {
    questionId: exercise.id,
    starLevel: input.starLevel,
    ...graded,
    strictFailed: TIER_CONFIG[input.starLevel].strictMode && !graded.isCorrect,
  };
}

export async function recordAbandonedGrammarPractice(
  studentId: string,
  slug: string,
  input: {
    starLevel: GrammarStarTier;
    answeredCount: number;
    correctCount: number;
    totalCount: number;
    reason: 'exit' | 'strict_mistake';
  },
) {
  await ensureGrammarCurriculum();

  const node = await GrammarNode.findOne({ slug, isActive: true })
    .select('slug titleVi cefrLevel')
    .lean();
  if (!node) {
    throw new AppError(404, 'GRAMMAR_NODE_NOT_FOUND', 'Không tìm thấy chủ điểm ngữ pháp');
  }

  const safeTotal = Math.max(1, input.totalCount);
  const safeCorrect = Math.min(safeTotal, Math.max(0, input.correctCount));
  const scorePercent = Math.round((safeCorrect * 100) / safeTotal);

  const created = await GrammarPracticeAttempt.create({
    studentId,
    nodeSlug: node.slug,
    nodeTitleVi: node.titleVi,
    cefrLevel: node.cefrLevel,
    starLevel: input.starLevel,
    status: 'abandoned',
    abandonReason: input.reason,
    scorePercent,
    correctCount: safeCorrect,
    totalCount: safeTotal,
    passed: false,
    xpEarned: 0,
    details: [],
  });

  return {
    id: String(created._id),
    nodeSlug: node.slug,
    status: created.status,
    abandonReason: created.abandonReason,
    scorePercent: created.scorePercent,
  };
}

export async function getGrammarHistory(studentId: string) {
  await ensureGrammarCurriculum();

  const [practiceAttempts, skipExams, roadmapState] = await Promise.all([
    GrammarPracticeAttempt.find({ studentId }).sort({ createdAt: -1 }).limit(40).lean(),
    GrammarSkipExamAttempt.find({ studentId, status: 'submitted' })
      .sort({ submittedAt: -1 })
      .limit(20)
      .select('-questions')
      .lean(),
    ensureRoadmapState(studentId),
  ]);

  const practiceItems = practiceAttempts.map((item) => ({
    id: String(item._id),
    kind: 'practice' as const,
    nodeSlug: item.nodeSlug,
    title: `${item.cefrLevel} · ${item.nodeTitleVi}`,
    cefrLevel: item.cefrLevel,
    starLevel: item.starLevel,
    tierLabel: TIER_CONFIG[item.starLevel]?.labelVi ?? `Sao ${item.starLevel}`,
    status: item.status,
    abandonReason: item.abandonReason,
    scorePercent: item.scorePercent,
    correctCount: item.correctCount,
    totalCount: item.totalCount,
    passed: item.passed,
    xpEarned: item.xpEarned,
    createdAt: item.createdAt,
    details: item.details ?? [],
  }));

  const skipItems = skipExams.map((exam) => ({
    id: String(exam._id),
    kind: 'skip_exam' as const,
    nodeSlug: undefined,
    title: `Thi vượt cấp ${exam.testedLevel} → ${exam.targetLevel}`,
    cefrLevel: exam.targetLevel as CefrLevel,
    starLevel: undefined,
    tierLabel: 'Vượt cấp',
    status: 'completed' as const,
    abandonReason: undefined,
    scorePercent: exam.result?.scorePercent ?? 0,
    correctCount: exam.result?.correctCount ?? 0,
    totalCount: exam.result?.totalCount ?? 12,
    passed: exam.result?.passed ?? false,
    xpEarned: exam.result?.passed ? 100 : 0,
    createdAt: exam.submittedAt ?? new Date(),
    details: (exam.result?.details ?? []).map((d) => ({
      questionId: d.questionId,
      prompt: `${d.nodeTitleVi}: ${d.prompt}`,
      isCorrect: d.isCorrect,
      userAnswer: d.userAnswer,
      correctAnswer: d.correctAnswer,
      explanationVi: d.explanationVi,
    })),
  }));

  const items = [...practiceItems, ...skipItems].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  const completed = items.filter((item) => item.status === 'completed');
  const passedCount = completed.filter((item) => item.passed).length;
  const avgScorePercent = completed.length
    ? Math.round(completed.reduce((sum, item) => sum + item.scorePercent, 0) / completed.length)
    : 0;

  return {
    summary: {
      totalAttempts: items.length,
      passedCount,
      avgScorePercent,
      totalXp: roadmapState.totalXp ?? 0,
      currentStreakDays: roadmapState.currentStreakDays ?? 0,
    },
    items,
  };
}
