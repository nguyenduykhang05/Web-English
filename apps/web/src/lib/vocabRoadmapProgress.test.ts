import { describe, expect, it } from 'vitest';
import {
  EMPTY_SCOPE_PROGRESS,
  computeVocabLessonState,
  markVocabFlashcardsDone,
  recordVocabDrillResult,
  recordVocabTopicSkipResult,
  starsFromDrillScore,
  type VocabRoadmapStore,
} from './vocabRoadmapProgress';

describe('vocabRoadmapProgress', () => {
  const scopeKey = 'topic:deck-edu';
  const lesson1 = `${scopeKey}:lesson-1`;
  const lesson2 = `${scopeKey}:lesson-2`;

  it('starts with Lesson 1 unlocked (Step 1 open, Step 2 & optional drills locked) and Lesson 2 locked', () => {
    const s1 = computeVocabLessonState({
      order: 1,
      scope: EMPTY_SCOPE_PROGRESS,
      lessonKey: lesson1,
    });
    expect(s1.lessonUnlocked).toBe(true);
    expect(s1.flashcardsUnlocked).toBe(true);
    expect(s1.flashcardsDone).toBe(false);
    expect(s1.exerciseUnlocked).toBe(false);
    expect(s1.optionalUnlocked).toBe(false);
    expect(s1.totalStars).toBe(0);
    expect(s1.status).toBe('active');

    const s2 = computeVocabLessonState({
      order: 2,
      scope: EMPTY_SCOPE_PROGRESS,
      lessonKey: lesson2,
      prevLessonKey: lesson1,
    });
    expect(s2.lessonUnlocked).toBe(false);
    expect(s2.flashcardsUnlocked).toBe(false);
    expect(s2.exerciseUnlocked).toBe(false);
    expect(s2.optionalUnlocked).toBe(false);
    expect(s2.status).toBe('locked');
  });

  it('unlocks Step 2 after Step 1 (1 star), unlocks optional drills & Lesson 2 after passing Step 2 (>=80%), and sums to 10 stars', () => {
    let store: VocabRoadmapStore = {};
    store = markVocabFlashcardsDone(store, scopeKey, lesson1);

    let s1 = computeVocabLessonState({
      order: 1,
      scope: store[scopeKey],
      lessonKey: lesson1,
    });
    expect(s1.flashcardsDone).toBe(true);
    expect(s1.flashcardsStars).toBe(1);
    expect(s1.exerciseUnlocked).toBe(true);
    expect(s1.optionalUnlocked).toBe(false);

    // Fail Step 2 with 60% -> does NOT pass or unlock Lesson 2
    store = recordVocabDrillResult(store, scopeKey, lesson1, 'exercise', 60);
    s1 = computeVocabLessonState({
      order: 1,
      scope: store[scopeKey],
      lessonKey: lesson1,
    });
    expect(s1.exercisePassed).toBe(false);
    expect(s1.exerciseStars).toBe(0);

    // Pass Step 2 with 85% -> 2 stars, completed, unlocks optional & Lesson 2
    store = recordVocabDrillResult(store, scopeKey, lesson1, 'exercise', 85);
    s1 = computeVocabLessonState({
      order: 1,
      scope: store[scopeKey],
      lessonKey: lesson1,
    });
    expect(s1.exercisePassed).toBe(true);
    expect(s1.exerciseStars).toBe(2);
    expect(s1.optionalUnlocked).toBe(true);
    expect(s1.status).toBe('completed');

    const s2 = computeVocabLessonState({
      order: 2,
      scope: store[scopeKey],
      lessonKey: lesson2,
      prevLessonKey: lesson1,
    });
    expect(s2.lessonUnlocked).toBe(true);
    expect(s2.status).toBe('active');

    // Score >=95% across Exercise, Dictation, Pronunciation -> 1 + 3 + 3 + 3 = 10 stars
    store = recordVocabDrillResult(store, scopeKey, lesson1, 'exercise', 100);
    store = recordVocabDrillResult(store, scopeKey, lesson1, 'dictation', 100);
    store = recordVocabDrillResult(store, scopeKey, lesson1, 'pronunciation', 95);
    s1 = computeVocabLessonState({
      order: 1,
      scope: store[scopeKey],
      lessonKey: lesson1,
    });
    expect(s1.totalStars).toBe(10);
    expect(s1.maxStars).toBe(10);
  });

  it('grants free unlock on all lessons, Step 2, and optional drills via Topic Skip Exam (>=80%) without awarding stars', () => {
    let store: VocabRoadmapStore = {};
    store = recordVocabTopicSkipResult(store, scopeKey, 70);
    expect(store[scopeKey].bypassed).toBe(false);

    store = recordVocabTopicSkipResult(store, scopeKey, 80);
    expect(store[scopeKey].bypassed).toBe(true);

    const s2 = computeVocabLessonState({
      order: 2,
      scope: store[scopeKey],
      lessonKey: lesson2,
      prevLessonKey: lesson1,
    });
    expect(s2.lessonUnlocked).toBe(true);
    expect(s2.exerciseUnlocked).toBe(true);
    expect(s2.optionalUnlocked).toBe(true);
    expect(s2.totalStars).toBe(0);
    expect(s2.status).toBe('active');
  });

  it('computes 2 stars for 80-94% and 3 stars for >=95%', () => {
    expect(starsFromDrillScore(79)).toBe(0);
    expect(starsFromDrillScore(80)).toBe(2);
    expect(starsFromDrillScore(94)).toBe(2);
    expect(starsFromDrillScore(95)).toBe(3);
  });
});
