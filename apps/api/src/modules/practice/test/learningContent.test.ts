import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { restoreLearningContent } from '../../../seed/learningContent.js';
import { User } from '../../users/models/user.model.js';
import { VocabDeck } from '../models/vocabDeck.model.js';
import { VocabCard } from '../models/vocabCard.model.js';
import { UserVocabProgress } from '../models/userVocabProgress.model.js';
import { IpaSymbol } from '../models/ipaSymbol.model.js';
import { PracticeMediaLesson } from '../models/practiceMediaLesson.model.js';
import { getDeckWithCards, lookupDictionaryWord } from '../services/practice.service.js';

describe('Learning library restoration and private vocabulary integrity', () => {
  let replica: MongoMemoryReplSet;
  beforeAll(async () => {
    replica = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replica.getUri());
    await Promise.all([
      VocabDeck.init(),
      VocabCard.init(),
      UserVocabProgress.init(),
      IpaSymbol.init(),
      PracticeMediaLesson.init(),
    ]);
  }, 60_000);
  afterAll(async () => {
    await mongoose.disconnect();
    await replica?.stop();
  });
  beforeEach(async () => {
    await Promise.all([
      VocabDeck.deleteMany({}),
      VocabCard.deleteMany({}),
      UserVocabProgress.deleteMany({}),
      IpaSymbol.deleteMany({}),
      PracticeMediaLesson.deleteMany({}),
      User.deleteMany({}),
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  async function privateVocabulary() {
    const student = await User.create({
      fullName: 'Nguyễn Thảo Linh',
      email: 'linh.nguyen@example.com',
      passwordHash: 'not-used-for-login',
      role: 'student',
      status: 'active',
    });
    const deck = await VocabDeck.create({
      slug: 'linh-business-conversations',
      title: 'Workplace conversations',
      titleVi: 'Từ vựng trao đổi công việc của Linh',
      category: 'session_notes',
      cefrLevel: 'B1',
      goalType: 'business',
      isSystem: false,
      ownerStudentId: student._id,
      cardsCount: 1,
    });
    const card = await VocabCard.create({
      deckId: deck._id,
      term: 'orientation',
      meaningVi: 'buổi định hướng nội bộ về công việc',
      exampleEn: 'Please attend the orientation on Monday.',
      cefrLevel: 'B1',
    });
    return { student, deck, card };
  }

  it('restores only learning material, keeps personal cards and does not invent learning or financial records', async () => {
    const { student, card } = await privateVocabulary();
    const progress = await UserVocabProgress.create({
      studentId: student._id,
      cardId: card._id,
      deckId: card.deckId,
      totalReviews: 7,
      intervalDays: 21,
      repetitions: 5,
      dueAt: new Date('2027-01-04T12:00:00Z'),
    });
    const protectedCollections = [
      'users',
      'sessions',
      'sessionreports',
      'learningpaths',
      'progresssnapshots',
      'sessionledgers',
      'payments',
      'invoices',
      'homeworks',
      'assessments',
    ];
    const counts = async () =>
      Promise.all(
        protectedCollections.map((name) =>
          mongoose.connection.db!.collection(name).countDocuments(),
        ),
      );
    const before = await counts();
    expect(await restoreLearningContent()).toEqual({ decks: 4, cards: 40, ipa: 44, lessons: 4 });
    await restoreLearningContent();
    expect(await counts()).toEqual(before);
    expect(await VocabDeck.countDocuments({ isSystem: true })).toBe(4);
    expect(await VocabCard.countDocuments()).toBe(41);
    expect(await IpaSymbol.countDocuments()).toBe(44);
    expect(await PracticeMediaLesson.countDocuments()).toBe(4);
    expect((await UserVocabProgress.findById(progress._id).lean())?.totalReviews).toBe(7);
    expect((await VocabCard.findById(card._id).lean())?.meaningVi).toBe(
      'buổi định hướng nội bộ về công việc',
    );
  });

  it('repairs missing library entries, preserves edits during startup and refreshes definitions only on request', async () => {
    await restoreLearningContent();
    const deck = await VocabDeck.findOne({ slug: 'ngsl-core-a1-a2' });
    await VocabDeck.updateOne(
      { _id: deck!._id },
      { $set: { description: 'Tập trung vào từ vựng học viên cần dùng trong cuộc họp.' } },
    );
    await VocabCard.deleteOne({ term: 'schedule' });
    await IpaSymbol.deleteOne({ number: 1 });
    await PracticeMediaLesson.deleteOne({ slug: 'voa-welcome-anna-a1' });
    await restoreLearningContent();
    expect((await VocabDeck.findById(deck!._id).lean())?.description).toContain('cuộc họp');
    expect((await VocabDeck.findById(deck!._id).lean())?.cardsCount).toBe(10);
    expect(await VocabCard.countDocuments()).toBe(40);
    expect(await IpaSymbol.countDocuments()).toBe(44);
    expect(await PracticeMediaLesson.countDocuments()).toBe(4);
    await restoreLearningContent({ refresh: true });
    expect((await VocabCard.findOne({ term: 'schedule' }).lean())?.definitionEn).toContain('plan');
    for (const term of ['confident', 'fluent', 'efficient'])
      expect((await VocabCard.findOne({ term }).lean())?.partOfSpeech).toBe('adjective');
    const lessons = await PracticeMediaLesson.find().lean();
    expect(
      lessons.every(
        (lesson) =>
          lesson.mediaType === 'speech' &&
          !lesson.mediaUrl &&
          lesson.segments.every((segment) =>
            Boolean(segment.textEn.trim() && segment.textVi.trim()),
          ),
      ),
    ).toBe(true);
  });

  it('blocks an unrelated teacher and does not leak private cards through public dictionary lookup', async () => {
    const { student, deck, card } = await privateVocabulary();
    const unrelated = new mongoose.Types.ObjectId().toString();
    await expect(
      getDeckWithCards(String(deck._id), { id: unrelated, role: 'teacher' }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      getDeckWithCards(String(deck._id), { id: unrelated, role: 'student' }),
    ).rejects.toMatchObject({ statusCode: 403 });
    const own = await getDeckWithCards(String(deck._id), {
      id: String(student._id),
      role: 'student',
    });
    expect(own.cards[0].id).toBe(String(card._id));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Dictionary offline'));
    const result = await lookupDictionaryWord('orientation');
    expect(result.meaningVi).toBe('');
    expect(result.definitionEn).toBe('');
    expect(result.exampleEn).toBe('');
  });

  it('backfills isSystem on legacy system media lessons without ownerUserId and still rejects private slug collisions', async () => {
    await restoreLearningContent();
    await PracticeMediaLesson.collection.updateOne(
      { slug: 'voa-welcome-anna-a1' },
      { $unset: { isSystem: '' }, $set: { topic: 'Legacy Topic' } },
    );

    await restoreLearningContent();
    const restored = await PracticeMediaLesson.findOne({ slug: 'voa-welcome-anna-a1' }).lean();
    expect(restored?.isSystem).toBe(true);
    expect(restored?.topic).toBe('Legacy Topic');

    await PracticeMediaLesson.collection.updateOne(
      { slug: 'voa-welcome-anna-a1' },
      { $set: { isSystem: false } },
    );
    await expect(restoreLearningContent()).rejects.toThrow(
      'Curriculum slug belongs to a private media lesson',
    );
  });
});
