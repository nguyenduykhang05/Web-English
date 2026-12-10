import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import type { GrammarAnswerItem } from '@webenglish/shared';
import { createApp } from '../../../app.js';
import { User } from '../../users/models/user.model.js';
import { ALL_GRAMMAR_NODES, CEFR_LEVELS } from '../data/index.js';
import { GrammarNode } from '../models/grammarNode.model.js';
import { UserGrammarProgress } from '../models/userGrammarProgress.model.js';
import { UserGrammarRoadmapState } from '../models/userGrammarRoadmapState.model.js';
import { GrammarSkipExamAttempt } from '../models/grammarSkipExamAttempt.model.js';
import { GrammarPracticeAttempt } from '../models/grammarPracticeAttempt.model.js';
import {
  gradeGrammarExercise,
  normalizeGrammarAnswer,
  sanitizeExerciseForClient,
  shuffleTokensDeterministically,
} from '../services/grammarGrading.helper.js';

function buildCorrectAnswer(exercise: (typeof ALL_GRAMMAR_NODES)[number]['exercises'][number]): GrammarAnswerItem {
  if (exercise.type === 'mcq' || exercise.type === 'error_correction') {
    return { questionId: exercise.id, selectedIndex: exercise.correctIndex };
  }
  if (exercise.type === 'fill_blank') {
    return { questionId: exercise.id, textAnswer: exercise.acceptedAnswers?.[0] ?? '' };
  }
  return { questionId: exercise.id, textAnswer: exercise.correctSentence ?? '' };
}

function buildWrongAnswer(exercise: (typeof ALL_GRAMMAR_NODES)[number]['exercises'][number]): GrammarAnswerItem {
  if (exercise.type === 'mcq' || exercise.type === 'error_correction') {
    const wrongIdx = ((exercise.correctIndex ?? 0) + 1) % (exercise.options?.length ?? 4);
    return { questionId: exercise.id, selectedIndex: wrongIdx };
  }
  return { questionId: exercise.id, textAnswer: 'definitely wrong answer xyz' };
}

describe('Grammar module — CEFR A1-C2 Node Map, 3-Star Tiers & Level-Skip Exams', () => {
  const app = createApp();
  let replSet: MongoMemoryReplSet;

  let studentToken = '';
  let otherStudentToken = '';
  let teacherToken = '';

  beforeAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replSet.getUri());
    await Promise.all([
      GrammarNode.init(),
      UserGrammarProgress.init(),
      UserGrammarRoadmapState.init(),
      GrammarSkipExamAttempt.init(),
      GrammarPracticeAttempt.init(),
    ]);
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      GrammarNode.deleteMany({}),
      UserGrammarProgress.deleteMany({}),
      UserGrammarRoadmapState.deleteMany({}),
      GrammarSkipExamAttempt.deleteMany({}),
      GrammarPracticeAttempt.deleteMany({}),
    ]);

    const passHash = await bcrypt.hash('Pass@123456', 10);
    await User.create([
      {
        email: 'teacher-gram@example.com',
        passwordHash: passHash,
        fullName: 'Teacher Grammar',
        role: 'teacher',
        status: 'active',
        locale: 'vi',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      {
        email: 'student-gram@example.com',
        passwordHash: passHash,
        fullName: 'Student Grammar',
        role: 'student',
        status: 'active',
        locale: 'vi',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      {
        email: 'other-gram@example.com',
        passwordHash: passHash,
        fullName: 'Other Student Grammar',
        role: 'student',
        status: 'active',
        locale: 'vi',
        timezone: 'Asia/Ho_Chi_Minh',
      },
    ]);

    const [loginTeacher, loginStudent, loginOther] = await Promise.all([
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'teacher-gram@example.com', password: 'Pass@123456' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'student-gram@example.com', password: 'Pass@123456' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'other-gram@example.com', password: 'Pass@123456' }),
    ]);

    teacherToken = loginTeacher.body.data.accessToken;
    studentToken = loginStudent.body.data.accessToken;
    otherStudentToken = loginOther.body.data.accessToken;
  });

  it('validates complete CEFR A1-C2 curriculum integrity (36 nodes, 432 exercises, valid tokens & prerequisites)', () => {
    expect(ALL_GRAMMAR_NODES).toHaveLength(36);

    const slugs = new Set<string>();
    const exerciseIds = new Set<string>();

    for (const level of CEFR_LEVELS) {
      const levelNodes = ALL_GRAMMAR_NODES.filter((n) => n.cefrLevel === level);
      expect(levelNodes).toHaveLength(6);
      levelNodes.forEach((node, idx) => {
        expect(node.order).toBe(idx + 1);
        expect(slugs.has(node.slug)).toBe(false);
        slugs.add(node.slug);

        if (idx === 0) {
          expect(node.prerequisiteSlugs).toEqual([]);
        } else {
          expect(node.prerequisiteSlugs).toEqual([levelNodes[idx - 1].slug]);
        }

        expect(node.theory.formula.length).toBeGreaterThan(3);
        expect(node.theory.rulesVi.length).toBeGreaterThan(0);
        expect(node.theory.examples.length).toBeGreaterThan(0);

        expect(node.exercises).toHaveLength(12);
        for (const star of [1, 2, 3] as const) {
          expect(node.exercises.filter((e) => e.starLevel === star)).toHaveLength(4);
        }

        for (const ex of node.exercises) {
          expect(exerciseIds.has(ex.id)).toBe(false);
          exerciseIds.add(ex.id);
          expect(ex.explanationVi.trim().length).toBeGreaterThan(5);

          if (ex.type === 'mcq' || ex.type === 'error_correction') {
            expect(ex.options).toHaveLength(4);
            expect(new Set(ex.options!.map((o) => o.toLowerCase())).size).toBe(4);
            expect(ex.correctIndex).toBeGreaterThanOrEqual(0);
            expect(ex.correctIndex).toBeLessThan(4);
          } else if (ex.type === 'fill_blank') {
            expect(ex.acceptedAnswers?.length).toBeGreaterThan(0);
          } else if (ex.type === 'word_order') {
            expect(ex.tokens?.length).toBeGreaterThanOrEqual(4);
            expect(normalizeGrammarAnswer(ex.tokens!.join(' '))).toBe(
              normalizeGrammarAnswer(ex.correctSentence!),
            );
          }
        }
      });
    }

    expect(exerciseIds.size).toBe(432);
  });

  it('grades all 4 question types accurately and scrambles word_order without leaking answers', () => {
    const sampleNode = ALL_GRAMMAR_NODES[0];
    const wordOrderEx = sampleNode.exercises.find((ex) => ex.type === 'word_order')!;
    const fillEx = sampleNode.exercises.find((ex) => ex.type === 'fill_blank')!;

    const sanitized = sanitizeExerciseForClient(wordOrderEx, { seed: 'test-seed-1' }) as unknown as Record<string, unknown>;
    expect(sanitized.correctSentence).toBeUndefined();
    expect(sanitized.acceptedAnswers).toBeUndefined();
    expect(sanitized.correctIndex).toBeUndefined();
    expect(sanitized.explanationVi).toBeUndefined();

    const scrambled = shuffleTokensDeterministically(wordOrderEx.tokens!, 'seed-a');
    expect(scrambled).not.toEqual(wordOrderEx.tokens);
    expect([...scrambled].sort()).toEqual([...wordOrderEx.tokens!].sort());

    const fillGraded = gradeGrammarExercise(fillEx, {
      questionId: fillEx.id,
      textAnswer: `  ${fillEx.acceptedAnswers![0].toUpperCase()} `,
    });
    expect(fillGraded.isCorrect).toBe(true);

    const woGraded = gradeGrammarExercise(wordOrderEx, {
      questionId: wordOrderEx.id,
      textAnswer: wordOrderEx.correctSentence!.replace(/[.?]/g, ''),
    });
    expect(woGraded.isCorrect).toBe(true);
  });

  it('initializes roadmap with A1 unlocked, Node 1 available, and A2-C2 locked', async () => {
    const res = await request(app)
      .get('/api/v1/grammar/roadmap')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.status).toBe(200);
    const { summary, levels } = res.body.data;
    expect(summary.totalNodesCount).toBe(36);
    expect(summary.totalMaxStars).toBe(108);
    expect(summary.totalStarsEarned).toBe(0);
    expect(summary.highestUnlockedLevel).toBe('A1');

    expect(levels[0].level).toBe('A1');
    expect(levels[0].unlocked).toBe(true);
    expect(levels[0].nodes[0].status).toBe('available');
    expect(levels[0].nodes[1].status).toBe('locked');

    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i].unlocked).toBe(false);
      expect(levels[i].canSkipExam).toBe(true);
      expect(levels[i].nodes.every((n: { status: string }) => n.status === 'locked')).toBe(true);
    }
  });

  it('enforces node lock checks, hides answer keys before submission, and opens all 3 tiers freely on unlocked nodes', async () => {
    const lockedNodeRes = await request(app)
      .get('/api/v1/grammar/nodes/a1-present-simple')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(lockedNodeRes.status).toBe(200);
    expect(lockedNodeRes.body.data.unlocked).toBe(false);
    expect(lockedNodeRes.body.data.tiers.every((t: { questions: unknown[] }) => t.questions.length === 0)).toBe(true);

    const submitLockedRes = await request(app)
      .post('/api/v1/grammar/nodes/a1-present-simple/practice')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        starLevel: 1,
        answers: [{ questionId: 'a1-present-simple-s1-1', selectedIndex: 0 }],
      });
    expect(submitLockedRes.status).toBe(403);
    expect(submitLockedRes.body.error.code).toBe('NODE_LOCKED');

    const firstNodeRes = await request(app)
      .get('/api/v1/grammar/nodes/a1-be-pronouns')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(firstNodeRes.status).toBe(200);
    expect(firstNodeRes.body.data.unlocked).toBe(true);
    const [tier1, tier2, tier3] = firstNodeRes.body.data.tiers;
    expect(tier1.unlocked).toBe(true);
    expect(tier2.unlocked).toBe(true);
    expect(tier3.unlocked).toBe(true);
    expect(tier3.strictMode).toBe(true);
    expect(tier3.passThreshold).toBe(100);
    expect(tier1.questions).toHaveLength(4);
    expect(tier1.questions[0].correctIndex).toBeUndefined();
    expect(tier1.questions[0].explanationVi).toBeUndefined();

    // Instant check-answer works and flags strictFailed on Tier 3 mistakes
    const tier3Seed = ALL_GRAMMAR_NODES[0].exercises.filter((e) => e.starLevel === 3);
    const wrongCheck = await request(app)
      .post('/api/v1/grammar/nodes/a1-be-pronouns/check-answer')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ starLevel: 3, ...buildWrongAnswer(tier3Seed[0]) });
    expect(wrongCheck.status).toBe(200);
    expect(wrongCheck.body.data.isCorrect).toBe(false);
    expect(wrongCheck.body.data.strictFailed).toBe(true);

    // Tier 3 (Khó) requires 100%: 3/4 (75%) fails
    const failTier3 = await request(app)
      .post('/api/v1/grammar/nodes/a1-be-pronouns/practice')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        starLevel: 3,
        answers: tier3Seed.map((ex, idx) => (idx === 0 ? buildWrongAnswer(ex) : buildCorrectAnswer(ex))),
      });
    expect(failTier3.status).toBe(200);
    expect(failTier3.body.data.passed).toBe(false);
    expect(failTier3.body.data.starsEarned).toBe(0);
  });

  it('supports jumping directly to Khó (3★), recording history & streak, and unlocking next node & level', async () => {
    const a1Nodes = ALL_GRAMMAR_NODES.filter((n) => n.cefrLevel === 'A1');
    const firstNode = a1Nodes[0];
    const tier3Ex = firstNode.exercises.filter((e) => e.starLevel === 3);

    // Jump straight to Tier 3 (Khó) with 100% -> directly earns 3★ & unlocks Node 2
    const passStar3Direct = await request(app)
      .post(`/api/v1/grammar/nodes/${firstNode.slug}/practice`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        starLevel: 3,
        answers: tier3Ex.map((ex) => buildCorrectAnswer(ex)),
      });
    expect(passStar3Direct.status).toBe(200);
    expect(passStar3Direct.body.data.passed).toBe(true);
    expect(passStar3Direct.body.data.starsEarned).toBe(3);
    expect(passStar3Direct.body.data.currentStreakDays).toBe(1);
    expect(passStar3Direct.body.data.unlockedNextNodeSlug).toBe(a1Nodes[1].slug);

    // Record an abandoned attempt & verify history merges both
    const abandonRes = await request(app)
      .post(`/api/v1/grammar/nodes/${a1Nodes[1].slug}/abandon`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        starLevel: 2,
        answeredCount: 2,
        correctCount: 1,
        totalCount: 4,
        reason: 'exit',
      });
    expect(abandonRes.status).toBe(201);

    const historyRes = await request(app)
      .get('/api/v1/grammar/history')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.summary.totalAttempts).toBe(2);
    expect(historyRes.body.data.summary.passedCount).toBe(1);
    expect(historyRes.body.data.items.some((i: { status: string }) => i.status === 'abandoned')).toBe(true);
  });

  it('awards 3-star progression, preserves best scores on lower replays, and unlocks next node & level', async () => {
    const a1Nodes = ALL_GRAMMAR_NODES.filter((n) => n.cefrLevel === 'A1');
    const firstNode = a1Nodes[0];

    // Pass Star 1 (3/4 = 75%)
    const tier1Ex = firstNode.exercises.filter((e) => e.starLevel === 1);
    const passStar1 = await request(app)
      .post(`/api/v1/grammar/nodes/${firstNode.slug}/practice`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        starLevel: 1,
        answers: tier1Ex.map((ex, idx) => (idx === 0 ? buildWrongAnswer(ex) : buildCorrectAnswer(ex))),
      });
    expect(passStar1.status).toBe(200);
    expect(passStar1.body.data.passed).toBe(true);
    expect(passStar1.body.data.scorePercent).toBe(75);
    expect(passStar1.body.data.starsEarned).toBe(1);
    expect(passStar1.body.data.unlockedNextNodeSlug).toBe(a1Nodes[1].slug);

    // Fail Star 2 (2/4 = 50%) -> stays at 1 star
    const tier2Ex = firstNode.exercises.filter((e) => e.starLevel === 2);
    const failStar2 = await request(app)
      .post(`/api/v1/grammar/nodes/${firstNode.slug}/practice`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        starLevel: 2,
        answers: tier2Ex.map((ex, idx) => (idx < 2 ? buildWrongAnswer(ex) : buildCorrectAnswer(ex))),
      });
    expect(failStar2.status).toBe(200);
    expect(failStar2.body.data.passed).toBe(false);
    expect(failStar2.body.data.starsEarned).toBe(1);

    // Pass Star 2 (4/4 = 100%)
    const passStar2 = await request(app)
      .post(`/api/v1/grammar/nodes/${firstNode.slug}/practice`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        starLevel: 2,
        answers: tier2Ex.map((ex) => buildCorrectAnswer(ex)),
      });
    expect(passStar2.status).toBe(200);
    expect(passStar2.body.data.passed).toBe(true);
    expect(passStar2.body.data.starsEarned).toBe(2);

    // Pass Star 3 (4/4 = 100%)
    const tier3Ex = firstNode.exercises.filter((e) => e.starLevel === 3);
    const passStar3 = await request(app)
      .post(`/api/v1/grammar/nodes/${firstNode.slug}/practice`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        starLevel: 3,
        answers: tier3Ex.map((ex) => buildCorrectAnswer(ex)),
      });
    expect(passStar3.status).toBe(200);
    expect(passStar3.body.data.starsEarned).toBe(3);

    // Replay Star 1 with 0% -> starsEarned stays 3 and bestScoreTier1 stays 75
    const replayFail = await request(app)
      .post(`/api/v1/grammar/nodes/${firstNode.slug}/practice`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        starLevel: 1,
        answers: tier1Ex.map((ex) => buildWrongAnswer(ex)),
      });
    expect(replayFail.status).toBe(200);
    expect(replayFail.body.data.starsEarned).toBe(3);
    expect(replayFail.body.data.bestScores.tier1).toBe(75);

    // Complete remaining 5 nodes of A1 at Star 1 -> auto-unlocks A2
    for (let i = 1; i < a1Nodes.length; i += 1) {
      const node = a1Nodes[i];
      const t1 = node.exercises.filter((e) => e.starLevel === 1);
      const res = await request(app)
        .post(`/api/v1/grammar/nodes/${node.slug}/practice`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          starLevel: 1,
          answers: t1.map((ex) => buildCorrectAnswer(ex)),
        });
      expect(res.status).toBe(200);
      if (i === a1Nodes.length - 1) {
        expect(res.body.data.unlockedLevel).toBe('A2');
      }
    }

    const roadmapRes = await request(app)
      .get('/api/v1/grammar/roadmap')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(roadmapRes.body.data.summary.highestUnlockedLevel).toBe('A2');
    const a2Level = roadmapRes.body.data.levels.find((l: { level: string }) => l.level === 'A2');
    expect(a2Level.unlocked).toBe(true);
    expect(a2Level.unlockSource).toBe('progression');
    expect(a2Level.nodes[0].status).toBe('available');
  });

  it('runs Level-Skip Exam lifecycle (12 sanitized questions, idempotent resume, fail <80%, pass >=80% unlocks target & bypasses lower levels)', async () => {
    const startRes = await request(app)
      .post('/api/v1/grammar/skip-exams/start')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ targetLevel: 'B1' });

    expect(startRes.status).toBe(201);
    const exam = startRes.body.data;
    expect(exam.targetLevel).toBe('B1');
    expect(exam.testedLevel).toBe('A2');
    expect(exam.questions).toHaveLength(12);
    expect(exam.questions[0].correctIndex).toBeUndefined();
    expect(exam.questions[0].explanationVi).toBeUndefined();

    // Resuming same target returns same active exam id
    const resumeRes = await request(app)
      .post('/api/v1/grammar/skip-exams/start')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ targetLevel: 'B1' });
    expect(resumeRes.body.data.id).toBe(exam.id);

    // Other student cannot read this exam (IDOR check)
    const idorRes = await request(app)
      .get(`/api/v1/grammar/skip-exams/${exam.id}`)
      .set('Authorization', `Bearer ${otherStudentToken}`);
    expect(idorRes.status).toBe(403);

    // Teacher cannot submit student practice or skip exam (RBAC check)
    const rbacRes = await request(app)
      .post('/api/v1/grammar/skip-exams/start')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ targetLevel: 'B1' });
    expect(rbacRes.status).toBe(403);

    // Lookup answers from curriculum for the 12 questions
    const exerciseMap = new Map(
      ALL_GRAMMAR_NODES.flatMap((n) => n.exercises.map((e) => [e.id, e] as const)),
    );

    // Submit failing attempt (9/12 = 75% < 80%)
    const failAnswers = exam.questions.map((q: { id: string }, idx: number) => {
      const seedEx = exerciseMap.get(q.id)!;
      return idx < 3 ? buildWrongAnswer(seedEx) : buildCorrectAnswer(seedEx);
    });
    const failSubmitRes = await request(app)
      .post(`/api/v1/grammar/skip-exams/${exam.id}/submit`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ answers: failAnswers });
    expect(failSubmitRes.status).toBe(200);
    expect(failSubmitRes.body.data.passed).toBe(false);
    expect(failSubmitRes.body.data.scorePercent).toBe(75);
    expect(failSubmitRes.body.data.byNode).toHaveLength(6);
    expect(failSubmitRes.body.data.weakNodes.length).toBeGreaterThan(0);

    // Start new exam for B1 and pass with 10/12 (83% >= 80%)
    const start2Res = await request(app)
      .post('/api/v1/grammar/skip-exams/start')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ targetLevel: 'B1' });
    const exam2 = start2Res.body.data;
    expect(exam2.id).not.toBe(exam.id);

    const passAnswers = exam2.questions.map((q: { id: string }, idx: number) => {
      const seedEx = exerciseMap.get(q.id)!;
      return idx < 2 ? buildWrongAnswer(seedEx) : buildCorrectAnswer(seedEx);
    });
    const passSubmitRes = await request(app)
      .post(`/api/v1/grammar/skip-exams/${exam2.id}/submit`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ answers: passAnswers });
    expect(passSubmitRes.status).toBe(200);
    expect(passSubmitRes.body.data.passed).toBe(true);
    expect(passSubmitRes.body.data.scorePercent).toBe(83);
    expect(passSubmitRes.body.data.unlockedLevels).toEqual(['A2', 'B1']);

    // Check roadmap reflects unlocked A2 & B1, bypassed A1 & A2 nodes open, and B1 Node 1 available
    const roadmapRes = await request(app)
      .get('/api/v1/grammar/roadmap')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(roadmapRes.body.data.summary.highestUnlockedLevel).toBe('B1');

    const a1 = roadmapRes.body.data.levels.find((l: { level: string }) => l.level === 'A1');
    const a2 = roadmapRes.body.data.levels.find((l: { level: string }) => l.level === 'A2');
    const b1 = roadmapRes.body.data.levels.find((l: { level: string }) => l.level === 'B1');
    expect(a1.bypassed).toBe(true);
    expect(a1.nodes.every((n: { status: string }) => n.status !== 'locked')).toBe(true);
    expect(a2.bypassed).toBe(true);
    expect(a2.nodes.every((n: { status: string }) => n.status !== 'locked')).toBe(true);
    expect(b1.unlocked).toBe(true);
    expect(b1.unlockSource).toBe('skip_exam');
    expect(b1.nodes[0].status).toBe('available');
    expect(b1.nodes[1].status).toBe('locked');

    // Cannot retake skip exam for already-unlocked level B1
    const duplicateSkipRes = await request(app)
      .post('/api/v1/grammar/skip-exams/start')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ targetLevel: 'B1' });
    expect(duplicateSkipRes.status).toBe(409);
    expect(duplicateSkipRes.body.error.code).toBe('LEVEL_ALREADY_UNLOCKED');
  });
});
