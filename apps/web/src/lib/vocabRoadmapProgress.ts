export interface VocabLessonProgress {
  flashcardsDone: boolean;
  exerciseBestPct: number;
  exercisePassed: boolean;
  dictationBestPct: number;
  pronunciationBestPct: number;
}

export interface VocabScopeProgress {
  bypassed: boolean;
  bypassedAt?: string;
  lastSkipScorePct?: number;
  lessons: Record<string, VocabLessonProgress>;
}

export type VocabRoadmapStore = Record<string, VocabScopeProgress>;

export interface ComputedVocabLessonState {
  lessonUnlocked: boolean;
  lessonLockReason?: string;
  flashcardsUnlocked: boolean;
  flashcardsDone: boolean;
  exerciseUnlocked: boolean;
  exerciseLockReason?: string;
  exercisePassed: boolean;
  optionalUnlocked: boolean;
  optionalLockReason?: string;
  flashcardsStars: 0 | 1;
  exerciseStars: 0 | 2 | 3;
  dictationStars: 0 | 2 | 3;
  pronunciationStars: 0 | 2 | 3;
  totalStars: number;
  maxStars: 10;
  status: 'locked' | 'active' | 'completed';
}

export const EMPTY_LESSON_PROGRESS: VocabLessonProgress = {
  flashcardsDone: false,
  exerciseBestPct: 0,
  exercisePassed: false,
  dictationBestPct: 0,
  pronunciationBestPct: 0,
};

export const EMPTY_SCOPE_PROGRESS: VocabScopeProgress = {
  bypassed: false,
  lessons: {},
};

const STORAGE_PREFIX = 'we-vocab-roadmap-v1:';

export function starsFromDrillScore(bestPct: number): 0 | 2 | 3 {
  if (bestPct >= 95) return 3;
  if (bestPct >= 80) return 2;
  return 0;
}

export function computeVocabLessonState(params: {
  order: number;
  scope?: VocabScopeProgress;
  lessonKey: string;
  prevLessonKey?: string;
  allCardsReviewedInSrs?: boolean;
}): ComputedVocabLessonState {
  const scope = params.scope ?? EMPTY_SCOPE_PROGRESS;
  const lesson = scope.lessons[params.lessonKey] ?? EMPTY_LESSON_PROGRESS;
  const prevLesson = params.prevLessonKey ? scope.lessons[params.prevLessonKey] : undefined;
  const prevCompleted = Boolean(prevLesson?.exercisePassed);

  const lessonUnlocked = params.order === 1 || scope.bypassed || prevCompleted;
  const flashcardsUnlocked = lessonUnlocked;
  const flashcardsDone = Boolean(lesson.flashcardsDone || params.allCardsReviewedInSrs);
  const exerciseUnlocked = lessonUnlocked && (flashcardsDone || scope.bypassed);
  const exercisePassed = Boolean(lesson.exercisePassed);
  const optionalUnlocked = lessonUnlocked && (exercisePassed || scope.bypassed);

  const flashcardsStars: 0 | 1 = flashcardsDone ? 1 : 0;
  const exerciseStars = starsFromDrillScore(lesson.exerciseBestPct);
  const dictationStars = starsFromDrillScore(lesson.dictationBestPct);
  const pronunciationStars = starsFromDrillScore(lesson.pronunciationBestPct);
  const totalStars = flashcardsStars + exerciseStars + dictationStars + pronunciationStars;

  const status: 'locked' | 'active' | 'completed' = !lessonUnlocked
    ? 'locked'
    : exercisePassed
      ? 'completed'
      : 'active';

  return {
    lessonUnlocked,
    ...(lessonUnlocked
      ? {}
      : { lessonLockReason: 'Hoàn thành Bài tập ở bài trước (≥80%) để mở khóa bài này.' }),
    flashcardsUnlocked,
    flashcardsDone,
    exerciseUnlocked,
    ...(exerciseUnlocked
      ? {}
      : {
          exerciseLockReason: !lessonUnlocked
            ? 'Hoàn thành bài trước để mở khóa.'
            : 'Hoàn thành Bước 1 (Học thẻ) để mở khóa Bước 2 (Bài tập).',
        }),
    exercisePassed,
    optionalUnlocked,
    ...(optionalUnlocked
      ? {}
      : {
          optionalLockReason: !lessonUnlocked
            ? 'Hoàn thành bài trước để mở khóa.'
            : 'Đạt ≥80% ở Bước 2 (Bài tập) để mở Nghe viết & Phát âm.',
        }),
    flashcardsStars,
    exerciseStars,
    dictationStars,
    pronunciationStars,
    totalStars,
    maxStars: 10,
    status,
  };
}

function withUpdatedLesson(
  store: VocabRoadmapStore,
  scopeKey: string,
  lessonKey: string,
  updater: (prev: VocabLessonProgress) => VocabLessonProgress,
): VocabRoadmapStore {
  const prevScope = store[scopeKey] ?? EMPTY_SCOPE_PROGRESS;
  const prevLesson = prevScope.lessons[lessonKey] ?? EMPTY_LESSON_PROGRESS;
  return {
    ...store,
    [scopeKey]: {
      ...prevScope,
      lessons: {
        ...prevScope.lessons,
        [lessonKey]: updater(prevLesson),
      },
    },
  };
}

export function markVocabFlashcardsDone(
  store: VocabRoadmapStore,
  scopeKey: string,
  lessonKey: string,
): VocabRoadmapStore {
  return withUpdatedLesson(store, scopeKey, lessonKey, (prev) => ({
    ...prev,
    flashcardsDone: true,
  }));
}

export function recordVocabDrillResult(
  store: VocabRoadmapStore,
  scopeKey: string,
  lessonKey: string,
  kind: 'exercise' | 'dictation' | 'pronunciation',
  accuracyPct: number,
): VocabRoadmapStore {
  const safePct = Math.max(0, Math.min(100, Math.round(accuracyPct)));
  return withUpdatedLesson(store, scopeKey, lessonKey, (prev) => {
    if (kind === 'exercise') {
      const nextBest = Math.max(prev.exerciseBestPct, safePct);
      const passedNow = prev.exercisePassed || safePct >= 80;
      return {
        ...prev,
        flashcardsDone: passedNow ? true : prev.flashcardsDone,
        exerciseBestPct: nextBest,
        exercisePassed: passedNow,
      };
    }
    if (kind === 'dictation') {
      return {
        ...prev,
        dictationBestPct: Math.max(prev.dictationBestPct, safePct),
      };
    }
    return {
      ...prev,
      pronunciationBestPct: Math.max(prev.pronunciationBestPct, safePct),
    };
  });
}

export function recordVocabTopicSkipResult(
  store: VocabRoadmapStore,
  scopeKey: string,
  accuracyPct: number,
): VocabRoadmapStore {
  const safePct = Math.max(0, Math.min(100, Math.round(accuracyPct)));
  const prevScope = store[scopeKey] ?? EMPTY_SCOPE_PROGRESS;
  const passed = safePct >= 80;
  return {
    ...store,
    [scopeKey]: {
      ...prevScope,
      lastSkipScorePct: safePct,
      bypassed: prevScope.bypassed || passed,
      ...(passed && !prevScope.bypassedAt ? { bypassedAt: new Date().toISOString() } : {}),
    },
  };
}

export function loadVocabRoadmapStore(userKey: string): VocabRoadmapStore {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage?.getItem(`${STORAGE_PREFIX}${userKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as VocabRoadmapStore;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveVocabRoadmapStore(userKey: string, store: VocabRoadmapStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(`${STORAGE_PREFIX}${userKey}`, JSON.stringify(store));
  } catch {
    // Ignore storage quota or restricted context errors
  }
}
