import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, Headphones, HelpCircle, History, Lock, Mic, Star } from 'lucide-react';
import type { CefrLevel, GrammarSkipTargetLevel } from '@webenglish/shared';
import {
  apiJson,
  getStoredAuthUser,
  type ApiVocabCardDto,
  type ApiVocabDeckDto,
} from '@/lib/apiClient';
import {
  fetchGrammarRoadmap,
  type GrammarLevelSummaryDto,
  type GrammarRoadmapDto,
} from '@/lib/grammarApi';
import { getGrammarCategoryLabel } from '@/lib/grammarHelpers';
import { GrammarNodeModal } from '@/components/grammar/GrammarNodeModal';
import { GrammarSkipExamModal } from '@/components/grammar/GrammarSkipExamModal';
import { RoadmapVocabModal } from './RoadmapVocabModal';
import { VocabQuizRunner, type VocabQuizSummaryPayload } from './VocabQuizRunner';
import type { VocabQuizMode } from '@/lib/vocabQuizHelpers';
import {
  EMPTY_SCOPE_PROGRESS,
  computeVocabLessonState,
  loadVocabRoadmapStore,
  markVocabFlashcardsDone,
  recordVocabDrillResult,
  recordVocabTopicSkipResult,
  saveVocabRoadmapStore,
  type VocabRoadmapStore,
} from '@/lib/vocabRoadmapProgress';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { cn } from '@/lib/utils';
import './forumRoadmap.css';

export type RoadmapTrack = 'grammar' | 'vocab_topic' | 'vocab_cefr';

const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const CEFR_STAGE_TITLES: Record<CefrLevel, string> = {
  A1: 'Trình độ căn bản',
  A2: 'Trình độ sơ cấp',
  B1: 'Trình độ trung cấp',
  B2: 'Trình độ trung cao cấp',
  C1: 'Trình độ cao cấp',
  C2: 'Trình độ thành thạo',
};

const CEFR_SUBTITLES: Record<CefrLevel, string> = {
  A1: 'Nhận diện thành phần câu và diễn đạt những nhu cầu quen thuộc.',
  A2: 'Mô tả sinh hoạt hằng ngày, kinh nghiệm cá nhân và kế hoạch gần.',
  B1: 'Kết nối ý mạch lạc, trình bày quan điểm và xử lý tình huống phổ biến.',
  B2: 'Lập luận chặt chẽ, sử dụng mệnh đề phức và sắc thái học thuật.',
  C1: 'Diễn đạt linh hoạt, chuẩn xác bằng cấu trúc đảo ngữ và phong cách trang trọng.',
  C2: 'Làm chủ hoàn toàn sắc thái ngữ pháp tinh tế ở mức bản ngữ.',
};

const CEFR_VOCAB_SUBTITLES: Record<CefrLevel, string> = {
  A1: 'Từ vựng nền tảng phục vụ giao tiếp cơ bản hằng ngày.',
  A2: 'Mở rộng vốn từ theo chủ đề sinh hoạt, công việc và du lịch quen thuộc.',
  B1: 'Vốn từ cốt lõi cho học tập, thảo luận quan điểm và môi trường công sở.',
  B2: 'Từ vựng học thuật và diễn đạt chính xác trong bài đọc, viết nâng cao.',
  C1: 'Collocation và sắc thái từ ngữ tự nhiên cho giao tiếp chuyên sâu.',
  C2: 'Kho từ vựng tinh tế ở mức thông thạo gần bản ngữ.',
};

interface VocabSliceUnit {
  id: string;
  order: number;
  deckId: string;
  lessonTitle: string;
  cardIds: string[];
  terms: string[];
  reviewedCount: number;
  masteredCount: number;
  totalCount: number;
  starsEarned: 0 | 1 | 2 | 3;
}

function buildVocabSliceUnits(
  deck: ApiVocabDeckDto,
  cards: ApiVocabCardDto[],
  startOrder = 1,
): VocabSliceUnit[] {
  const chunkSize = 5;
  const units: VocabSliceUnit[] = [];
  for (let i = 0; i < cards.length; i += chunkSize) {
    const slice = cards.slice(i, i + chunkSize);
    const masteredCount = slice.filter((c) => c.intervalDays >= 6).length;
    const reviewedCount = slice.filter((c) => c.repetitions >= 1).length;
    const starsEarned: 0 | 1 | 2 | 3 =
      masteredCount === slice.length
        ? 3
        : masteredCount >= Math.ceil(slice.length / 2)
          ? 2
          : reviewedCount > 0
            ? 1
            : 0;
    const order = startOrder + units.length;
    units.push({
      id: `${deck.id}-slice-${i}`,
      order,
      deckId: deck.id,
      lessonTitle: `${deck.titleVi} · Bài ${String(order).padStart(2, '0')}`,
      cardIds: slice.map((c) => c.id),
      terms: slice.slice(0, 5).map((c) => c.term),
      reviewedCount,
      masteredCount,
      totalCount: slice.length,
      starsEarned,
    });
  }
  return units;
}

function renderStarsCapsule(starsEarned: 0 | 1 | 2 | 3) {
  return (
    <span className="ff-node-stars" aria-label={`${starsEarned}/3 sao`}>
      {[1, 2, 3].map((star) => (
        <Star
          key={star}
          size={11}
          fill={star <= starsEarned ? 'var(--ff-star)' : 'none'}
          stroke={star <= starsEarned ? 'var(--ff-star)' : 'var(--ff-muted)'}
          strokeWidth={2}
        />
      ))}
    </span>
  );
}

function renderSingleStarCapsule(earned: boolean) {
  return (
    <span className="ff-node-stars" aria-label={earned ? 'Đã đạt 1 sao' : 'Chưa đạt sao'}>
      <Star
        size={11}
        fill={earned ? 'var(--ff-star)' : 'none'}
        stroke={earned ? 'var(--ff-star)' : 'var(--ff-muted)'}
        strokeWidth={2}
      />
    </span>
  );
}

export interface ForumRoadmapHubProps {
  defaultTrack?: RoadmapTrack;
  controlledTrack?: RoadmapTrack;
  hideTrackTabs?: boolean;
}

export function ForumRoadmapHub({
  defaultTrack = 'grammar',
  controlledTrack,
  hideTrackTabs = false,
}: ForumRoadmapHubProps) {
  const [params, setParams] = useSearchParams();
  const trackParam = params.get('track');
  const activeTrack: RoadmapTrack =
    controlledTrack ??
    (trackParam === 'grammar' || trackParam === 'vocab_topic' || trackParam === 'vocab_cefr'
      ? trackParam
      : defaultTrack);

  const [grammarRoadmap, setGrammarRoadmap] = useState<GrammarRoadmapDto | null>(null);
  const [grammarLoading, setGrammarLoading] = useState(true);
  const [grammarError, setGrammarError] = useState('');
  const [selectedGrammarLevel, setSelectedGrammarLevel] = useState<CefrLevel>('A1');
  const [initialGrammarPicked, setInitialGrammarPicked] = useState(false);

  const [decks, setDecks] = useState<ApiVocabDeckDto[]>([]);
  const [decksLoading, setDecksLoading] = useState(true);
  const [decksError, setDecksError] = useState('');
  const [selectedTopicDeckId, setSelectedTopicDeckId] = useState('');
  const [selectedVocabCefr, setSelectedVocabCefr] = useState<CefrLevel>('A1');
  const [deckCardsMap, setDeckCardsMap] = useState<Record<string, ApiVocabCardDto[]>>({});

  const [activeGrammarSlug, setActiveGrammarSlug] = useState<string | null>(null);
  const [skipExamTarget, setSkipExamTarget] = useState<GrammarSkipTargetLevel | null>(null);
  const [resumeExamId, setResumeExamId] = useState<string | null>(null);
  const [grammarNotice, setGrammarNotice] = useState('');
  const [vocabNotice, setVocabNotice] = useState('');

  const userKey = useMemo(() => {
    const authUser = getStoredAuthUser();
    return authUser?.id || authUser?.email || 'guest';
  }, []);

  const [vocabStore, setVocabStore] = useState<VocabRoadmapStore>(() =>
    loadVocabRoadmapStore(userKey),
  );

  useEffect(() => {
    setVocabStore(loadVocabRoadmapStore(userKey));
  }, [userKey]);

  const updateVocabStore = useCallback(
    (updater: (prev: VocabRoadmapStore) => VocabRoadmapStore) => {
      setVocabStore((prev) => {
        const next = updater(prev);
        saveVocabRoadmapStore(userKey, next);
        return next;
      });
    },
    [userKey],
  );

  const [vocabModalState, setVocabModalState] = useState<{
    deckId: string | null;
    lessonTitle: string;
    cardIds?: string[];
    scopeKey?: string;
    lessonKey?: string;
  }>({ deckId: null, lessonTitle: '' });
  const [activeVocabQuiz, setActiveVocabQuiz] = useState<{
    title: string;
    mode: VocabQuizMode;
    cards: ApiVocabCardDto[];
    deckIds: string[];
    scopeKey: string;
    lessonKey?: string;
  } | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const setTrack = (nextTrack: RoadmapTrack) => {
    const next = new URLSearchParams(params);
    next.set('track', nextTrack);
    setParams(next, { replace: true });
    setGrammarNotice('');
    setVocabNotice('');
  };

  const loadGrammar = useCallback(async () => {
    const res = await fetchGrammarRoadmap();
    setGrammarLoading(false);
    if (!res.ok) {
      setGrammarError(res.message || 'Không tải được lộ trình ngữ pháp');
      return;
    }
    setGrammarError('');
    setGrammarRoadmap(res.data);
    if (!initialGrammarPicked) {
      setSelectedGrammarLevel(res.data.summary.highestUnlockedLevel);
      setInitialGrammarPicked(true);
    }
  }, [initialGrammarPicked]);

  const loadDecks = useCallback(async () => {
    const res = await apiJson<ApiVocabDeckDto[]>('/api/v1/practice/decks');
    setDecksLoading(false);
    if (!res.ok) {
      setDecksError(res.message || 'Không tải được kho từ vựng');
      return;
    }
    setDecksError('');
    setDecks(res.data);
  }, []);

  const loadDeckCards = useCallback(async (deckId: string) => {
    if (!deckId) return;
    const res = await apiJson<{ deck: ApiVocabDeckDto; cards: ApiVocabCardDto[] }>(
      `/api/v1/practice/decks/${deckId}`,
    );
    if (res.ok) {
      setDeckCardsMap((prev) => ({ ...prev, [deckId]: res.data.cards }));
    }
  }, []);

  useEffect(() => {
    void loadGrammar();
    void loadDecks();
  }, [loadGrammar, loadDecks]);

  const topicDecks = useMemo(() => {
    const preferred = decks.filter((d) => d.category !== 'cefr');
    return preferred.length > 0 ? preferred : decks;
  }, [decks]);

  const totalTopicCards = useMemo(
    () => topicDecks.reduce((acc, deck) => acc + deck.cardsCount, 0),
    [topicDecks],
  );

  useEffect(() => {
    if (!topicDecks.length) return;
    if (!topicDecks.some((d) => d.id === selectedTopicDeckId)) {
      const first = topicDecks.find((d) => d.cardsCount > 0) ?? topicDecks[0];
      if (first) setSelectedTopicDeckId(first.id);
    }
  }, [topicDecks, selectedTopicDeckId]);

  const cefrDecksByLevel = useMemo(() => {
    const grouped: Record<CefrLevel, ApiVocabDeckDto[]> = {
      A1: [],
      A2: [],
      B1: [],
      B2: [],
      C1: [],
      C2: [],
    };
    for (const deck of decks) {
      grouped[deck.cefrLevel]?.push(deck);
    }
    return grouped;
  }, [decks]);

  const totalCefrCards = useMemo(
    () => decks.reduce((acc, deck) => acc + deck.cardsCount, 0),
    [decks],
  );

  useEffect(() => {
    if (activeTrack === 'vocab_topic' && selectedTopicDeckId && !deckCardsMap[selectedTopicDeckId]) {
      void loadDeckCards(selectedTopicDeckId);
    }
  }, [activeTrack, selectedTopicDeckId, deckCardsMap, loadDeckCards]);

  useEffect(() => {
    if (activeTrack === 'vocab_cefr') {
      const levelDecks = cefrDecksByLevel[selectedVocabCefr] ?? [];
      for (const d of levelDecks) {
        if (!deckCardsMap[d.id]) {
          void loadDeckCards(d.id);
        }
      }
    }
  }, [activeTrack, selectedVocabCefr, cefrDecksByLevel, deckCardsMap, loadDeckCards]);

  const activeGrammarLevelData: GrammarLevelSummaryDto | null = useMemo(() => {
    if (!grammarRoadmap) return null;
    return (
      grammarRoadmap.levels.find((lvl) => lvl.level === selectedGrammarLevel) ??
      grammarRoadmap.levels[0] ??
      null
    );
  }, [grammarRoadmap, selectedGrammarLevel]);

  const activeGrammarSkipAction = useMemo(() => {
    if (!grammarRoadmap || !activeGrammarLevelData) return null;
    if (
      !activeGrammarLevelData.unlocked &&
      activeGrammarLevelData.canSkipExam &&
      activeGrammarLevelData.skipExamTarget
    ) {
      return {
        title: `Mở khóa chặng ${activeGrammarLevelData.level}`,
        note: `12 câu kiểm tra ${activeGrammarLevelData.testedPrerequisiteLevel ?? ''} · đạt ≥80% mở nhanh chặng này, không cộng sao từng bài.`,
        cta: 'Làm bài vượt cấp',
        target: activeGrammarLevelData.skipExamTarget,
      };
    }
    const idx = grammarRoadmap.levels.findIndex((l) => l.level === activeGrammarLevelData.level);
    const nextLvl = idx >= 0 ? grammarRoadmap.levels[idx + 1] : undefined;
    if (
      activeGrammarLevelData.unlocked &&
      nextLvl &&
      !nextLvl.unlocked &&
      nextLvl.canSkipExam &&
      nextLvl.skipExamTarget
    ) {
      return {
        title: `Kiểm tra kiến thức ${activeGrammarLevelData.level}`,
        note: `12 câu trắc nghiệm tổng hợp · đạt ≥80% để mở nhanh chặng ${nextLvl.level} (không cộng sao từng bài).`,
        cta: 'Làm bài vượt cấp',
        target: nextLvl.skipExamTarget,
      };
    }
    return null;
  }, [grammarRoadmap, activeGrammarLevelData]);

  const nextGrammarSlugForModal = useMemo(() => {
    if (!activeGrammarLevelData || !activeGrammarSlug) return null;
    const idx = activeGrammarLevelData.nodes.findIndex((n) => n.slug === activeGrammarSlug);
    if (idx < 0 || idx + 1 >= activeGrammarLevelData.nodes.length) return null;
    const nextNode = activeGrammarLevelData.nodes[idx + 1];
    return nextNode.status !== 'locked' ? nextNode.slug : null;
  }, [activeGrammarLevelData, activeGrammarSlug]);

  const activeTopicIndex = useMemo(() => {
    if (!topicDecks.length) return 0;
    const idx = topicDecks.findIndex((d) => d.id === selectedTopicDeckId);
    return idx >= 0 ? idx : 0;
  }, [topicDecks, selectedTopicDeckId]);

  const activeTopicDeck = useMemo(
    () => topicDecks[activeTopicIndex] ?? null,
    [topicDecks, activeTopicIndex],
  );

  const activeTopicUnits = useMemo(() => {
    if (!activeTopicDeck) return [];
    const cards = deckCardsMap[activeTopicDeck.id] ?? [];
    if (!cards.length) return [];
    return buildVocabSliceUnits(activeTopicDeck, cards, 1);
  }, [activeTopicDeck, deckCardsMap]);

  const activeCefrUnits = useMemo(() => {
    const levelDecks = cefrDecksByLevel[selectedVocabCefr] ?? [];
    const allUnits: VocabSliceUnit[] = [];
    for (const deck of levelDecks) {
      const cards = deckCardsMap[deck.id] ?? [];
      if (!cards.length) continue;
      allUnits.push(...buildVocabSliceUnits(deck, cards, allUnits.length + 1));
    }
    return allUnits;
  }, [cefrDecksByLevel, selectedVocabCefr, deckCardsMap]);

  const allLoadedVocabCards = useMemo(
    () => Object.values(deckCardsMap).flat(),
    [deckCardsMap],
  );

  const activeTopicCards = useMemo(
    () => (activeTopicDeck ? deckCardsMap[activeTopicDeck.id] ?? [] : []),
    [activeTopicDeck, deckCardsMap],
  );

  const activeCefrCards = useMemo(() => {
    const levelDecks = cefrDecksByLevel[selectedVocabCefr] ?? [];
    return levelDecks.flatMap((d) => deckCardsMap[d.id] ?? []);
  }, [cefrDecksByLevel, selectedVocabCefr, deckCardsMap]);

  const getUnitCards = useCallback(
    (unit: VocabSliceUnit) => {
      const deckCards = deckCardsMap[unit.deckId] ?? [];
      if (!unit.cardIds.length) return deckCards;
      const wanted = new Set(unit.cardIds);
      return deckCards.filter((c) => wanted.has(c.id));
    },
    [deckCardsMap],
  );

  const activeVocabStageConfig = useMemo(() => {
    if (activeTrack === 'vocab_topic') {
      if (!activeTopicDeck) return null;
      const scopeKey = `topic:${activeTopicDeck.id}`;
      return {
        scopeKey,
        eyebrow: `CHỦ ĐỀ ${String(activeTopicIndex + 1).padStart(2, '0')} · ${activeTopicDeck.cefrLevel}`,
        units: activeTopicUnits,
        allCards: activeTopicCards,
        primaryDeckId: activeTopicDeck.id,
        primaryTitle: activeTopicDeck.titleVi,
        primaryCta: `Học thẻ bước đầu (${activeTopicDeck.cardsCount})`,
        skipTitle: 'Thi vượt cấp chủ đề',
        skipSubtitle: `Gồm câu hỏi bài tập (15s–25s) và nghe viết với ${activeTopicCards.length} mục từ — đạt ≥80% mở khóa toàn bộ bài học & luyện thêm (không cộng sao).`,
        skipQuizTitle: `Thi vượt cấp · ${activeTopicDeck.titleVi}`,
        deckIds: [activeTopicDeck.id],
        hasSystemDecks: true,
        secondaryRoute: '/student/vocab',
        secondaryLabel: 'Ôn tập SRS',
      };
    }

    if (activeTrack === 'vocab_cefr') {
      const scopeKey = `cefr:${selectedVocabCefr}`;
      const levelDecks = cefrDecksByLevel[selectedVocabCefr] ?? [];
      const firstDeck = levelDecks[0];
      return {
        scopeKey,
        eyebrow: `TỪ VỰNG CEFR · BẬC ${selectedVocabCefr}`,
        units: activeCefrUnits,
        allCards: activeCefrCards,
        primaryDeckId: firstDeck?.id ?? null,
        primaryTitle: firstDeck?.titleVi ?? `Từ vựng ${selectedVocabCefr}`,
        primaryCta: `Học thẻ ${selectedVocabCefr}`,
        skipTitle: `Thi vượt cấp bậc ${selectedVocabCefr}`,
        skipSubtitle: `Gồm câu hỏi bài tập (15s–25s) và nghe viết với ${activeCefrCards.length} mục từ bậc ${selectedVocabCefr} — đạt ≥80% mở khóa toàn bộ bài (không cộng sao).`,
        skipQuizTitle: `Thi vượt cấp · Từ vựng CEFR ${selectedVocabCefr}`,
        deckIds: Array.from(new Set(activeCefrCards.map((c) => c.deckId))),
        hasSystemDecks: levelDecks.length > 0,
        secondaryRoute: '/student/lab',
        secondaryLabel: 'Nghe & nói',
      };
    }

    return null;
  }, [
    activeTrack,
    activeTopicDeck,
    activeTopicIndex,
    activeTopicUnits,
    activeTopicCards,
    selectedVocabCefr,
    cefrDecksByLevel,
    activeCefrUnits,
    activeCefrCards,
  ]);

  const activeVocabStageComputed = useMemo(() => {
    if (!activeVocabStageConfig) return null;
    const scope = vocabStore[activeVocabStageConfig.scopeKey] ?? EMPTY_SCOPE_PROGRESS;
    const items = activeVocabStageConfig.units.map((unit, idx, arr) => {
      const lessonKey = `${activeVocabStageConfig.scopeKey}:lesson-${unit.order}`;
      const prevLessonKey =
        idx > 0 ? `${activeVocabStageConfig.scopeKey}:lesson-${arr[idx - 1].order}` : undefined;
      const state = computeVocabLessonState({
        order: unit.order,
        scope,
        lessonKey,
        prevLessonKey,
        allCardsReviewedInSrs: unit.totalCount > 0 && unit.reviewedCount >= unit.totalCount,
      });
      return { unit, lessonKey, state };
    });

    const completedCount = items.filter((item) => item.state.exercisePassed).length;
    const totalStars = items.reduce((acc, item) => acc + item.state.totalStars, 0);
    return {
      scope,
      items,
      completedCount,
      totalCount: items.length,
      totalStars,
      maxStars: items.length * 10,
    };
  }, [activeVocabStageConfig, vocabStore]);

  const handleVocabQuizFinished = useCallback(
    (summary: VocabQuizSummaryPayload) => {
      if (!activeVocabQuiz) return;
      if (summary.mode === 'topic_exam') {
        updateVocabStore((prev) =>
          recordVocabTopicSkipResult(prev, activeVocabQuiz.scopeKey, summary.accuracyPct),
        );
        return;
      }
      if (!activeVocabQuiz.lessonKey) return;
      const kind =
        summary.mode === 'dictation'
          ? 'dictation'
          : summary.mode === 'pronunciation'
            ? 'pronunciation'
            : 'exercise';
      updateVocabStore((prev) =>
        recordVocabDrillResult(
          prev,
          activeVocabQuiz.scopeKey,
          activeVocabQuiz.lessonKey!,
          kind,
          summary.accuracyPct,
        ),
      );
    },
    [activeVocabQuiz, updateVocabStore],
  );

  const isLoadingCurrentTrack =
    activeTrack === 'grammar' ? grammarLoading && !grammarRoadmap : decksLoading && !decks.length;
  const currentError = activeTrack === 'grammar' ? grammarError : decksError;

  const eyebrowText =
    activeTrack === 'grammar'
      ? 'LỘ TRÌNH NGỮ PHÁP'
      : activeTrack === 'vocab_topic'
        ? 'LỘ TRÌNH TỪ VỰNG CHỦ ĐỀ'
        : 'LỘ TRÌNH TỪ VỰNG CEFR';

  const headingTitle =
    activeTrack === 'grammar'
      ? `Ngữ pháp ${selectedGrammarLevel}`
      : activeTrack === 'vocab_topic'
        ? activeTopicDeck?.titleVi ?? 'Từ vựng theo chủ đề'
        : `Từ vựng CEFR ${selectedVocabCefr}`;

  const headingSubtitle =
    activeTrack === 'grammar'
      ? activeGrammarLevelData?.subtitleVi ?? CEFR_SUBTITLES[selectedGrammarLevel]
      : activeTrack === 'vocab_topic'
        ? activeTopicDeck?.description || 'Lộ trình ghi nhớ từ vựng theo chủ đề qua thẻ SRS và ôn tập chủ động.'
        : CEFR_VOCAB_SUBTITLES[selectedVocabCefr];

  if (activeVocabQuiz) {
    return (
      <VocabQuizRunner
        title={activeVocabQuiz.title}
        mode={activeVocabQuiz.mode}
        cards={activeVocabQuiz.cards}
        distractorPool={allLoadedVocabCards}
        onExit={() => setActiveVocabQuiz(null)}
        onQuizFinished={handleVocabQuizFinished}
        onSyncComplete={() => {
          void loadDecks();
          for (const deckId of activeVocabQuiz.deckIds) {
            void loadDeckCards(deckId);
          }
        }}
      />
    );
  }

  return (
    <div className="ff-roadmap">
      {/* 1. Editorial Hero Header */}
      <header className="ff-hero">
        <div className="ff-hero-copy">
          <span className="ff-eyebrow">
            <span className="ff-eyebrow-dot" aria-hidden="true" />
            <span>{eyebrowText}</span>
          </span>
          <h1>{headingTitle}</h1>
          <p className="ff-hero-sub">{headingSubtitle}</p>
        </div>

        <div className="ff-hero-right">
          <div className="ff-hero-utils">
            <button
              type="button"
              className="ff-util-link"
              onClick={() => setGuideOpen(true)}
            >
              <HelpCircle size={14} />
              <span>Hướng dẫn</span>
            </button>
            <Link to="/student/progress?tab=history" className="ff-util-link">
              <History size={14} />
              <span>Lịch sử</span>
            </Link>
          </div>

          {!hideTrackTabs && (
            <div className="ff-track-tabs" role="group" aria-label="Chọn nội dung ôn tập">
              {(
                [
                  { id: 'grammar', label: 'Ngữ pháp' },
                  { id: 'vocab_topic', label: 'Từ vựng chủ đề' },
                  { id: 'vocab_cefr', label: 'Từ vựng CEFR' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={activeTrack === tab.id}
                  onClick={() => setTrack(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {currentError && (
        <ErrorNotice
          message={currentError}
          onRetry={() => {
            if (activeTrack === 'grammar') void loadGrammar();
            else void loadDecks();
          }}
        />
      )}

      {isLoadingCurrentTrack ? (
        <LoadingSkeleton rows={5} />
      ) : (
        <div className="ff-layout">
          {/* 2. Left Sticky Stage/Topic Sidebar */}
          <aside className="ff-sidebar" aria-label="Thanh điều hướng chặng học">
            <div className="ff-sidebar-head">
              <span className="ff-sidebar-eyebrow">
                {activeTrack === 'vocab_topic' ? 'THƯ VIỆN TỪ VỰNG' : 'LỘ TRÌNH CEFR'}
              </span>
              <h2>{activeTrack === 'vocab_topic' ? 'Chọn chủ đề' : 'Chọn chặng học'}</h2>
              <p>
                {activeTrack === 'vocab_topic'
                  ? `${topicDecks.length} chủ đề · ${totalTopicCards} mục từ`
                  : activeTrack === 'vocab_cefr'
                    ? `Sáu bậc CEFR · ${totalCefrCards} thẻ`
                    : 'Sáu bậc từ A1 đến C2'}
              </p>
            </div>

            <div className="ff-sidebar-list">
              {activeTrack === 'grammar' &&
                grammarRoadmap?.levels.map((lvl, idx) => {
                  const isActive = selectedGrammarLevel === lvl.level;
                  const percent =
                    lvl.totalNodesCount > 0
                      ? Math.round((lvl.completedNodesCount / lvl.totalNodesCount) * 100)
                      : 0;
                  const isDone = lvl.completedNodesCount === lvl.totalNodesCount && lvl.totalNodesCount > 0;
                  const prevLevel = idx > 0 ? grammarRoadmap.levels[idx - 1]?.level ?? 'A1' : 'A1';
                  return (
                    <button
                      key={lvl.level}
                      type="button"
                      onClick={() => {
                        if (!lvl.unlocked) {
                          setGrammarNotice(
                            `Bậc ${lvl.level} chưa mở khóa. Hãy hoàn thành chặng ${prevLevel} hoặc làm bài Kiểm tra kiến thức ${prevLevel} để mở.`,
                          );
                          return;
                        }
                        setSelectedGrammarLevel(lvl.level);
                        setGrammarNotice('');
                      }}
                      className={cn(
                        'ff-side-item',
                        isActive && 'is-active',
                        !lvl.unlocked && 'is-locked',
                      )}
                    >
                      <span className="ff-side-badge">{lvl.level}</span>
                      <span className="ff-side-meta">
                        <strong className="ff-side-title">{CEFR_STAGE_TITLES[lvl.level]}</strong>
                        <span className="ff-side-sub">
                          {lvl.completedNodesCount}/{lvl.totalNodesCount} bài đã hoàn thành
                        </span>
                        <span className="ff-side-bar" aria-hidden="true">
                          <span style={{ width: `${percent}%` }} />
                        </span>
                      </span>
                      <span className="ff-side-tail">
                        {isActive ? (
                          <span className="ff-tail-arrow" aria-hidden="true">
                            <ArrowRight size={13} />
                          </span>
                        ) : !lvl.unlocked ? (
                          <span className="ff-tail-lock">KHÓA</span>
                        ) : isDone ? (
                          <span className="ff-tail-done" aria-label="Hoàn thành">
                            <Check size={12} />
                          </span>
                        ) : (
                          <span className="ff-tail-code">{lvl.level}</span>
                        )}
                      </span>
                    </button>
                  );
                })}

              {activeTrack === 'vocab_topic' &&
                topicDecks.map((deck, idx) => {
                  const isActive = activeTopicDeck?.id === deck.id;
                  const scopeKey = `topic:${deck.id}`;
                  const scope = vocabStore[scopeKey];
                  const estimatedLessons = Math.ceil(deck.cardsCount / 5);
                  const passedLessons = scope
                    ? Object.values(scope.lessons).filter((l) => l.exercisePassed).length
                    : 0;
                  const percent =
                    estimatedLessons > 0 && passedLessons > 0
                      ? Math.min(100, Math.round((passedLessons / estimatedLessons) * 100))
                      : deck.cardsCount > 0
                        ? Math.round((deck.masteredCount / deck.cardsCount) * 100)
                        : 0;
                  const idxLabel = String(idx + 1).padStart(2, '0');
                  return (
                    <button
                      key={deck.id}
                      type="button"
                      onClick={() => {
                        setSelectedTopicDeckId(deck.id);
                        setVocabNotice('');
                      }}
                      className={cn('ff-side-item', isActive && 'is-active')}
                    >
                      <span className="ff-side-badge is-tone" data-tone={idx % 6}>
                        {idxLabel}
                      </span>
                      <span className="ff-side-meta">
                        <strong className="ff-side-title">{deck.titleVi}</strong>
                        <span className="ff-side-sub">
                          {passedLessons > 0 || estimatedLessons > 0
                            ? `${passedLessons}/${estimatedLessons} bài · ${percent}%`
                            : `${deck.masteredCount}/${deck.cardsCount} từ · ${percent}%`}
                        </span>
                        <span className="ff-side-bar" aria-hidden="true">
                          <span style={{ width: `${percent}%` }} />
                        </span>
                      </span>
                      <span className="ff-side-tail">
                        {isActive ? (
                          <span className="ff-tail-arrow" aria-hidden="true">
                            <ArrowRight size={13} />
                          </span>
                        ) : (
                          <span className="ff-tail-code">{idxLabel}</span>
                        )}
                      </span>
                    </button>
                  );
                })}

              {activeTrack === 'vocab_cefr' &&
                CEFR_LEVELS.map((level) => {
                  const isActive = selectedVocabCefr === level;
                  const levelDecks = cefrDecksByLevel[level];
                  const totalCards = levelDecks.reduce((acc, d) => acc + d.cardsCount, 0);
                  const estimatedLessons = levelDecks.reduce(
                    (acc, d) => acc + Math.ceil(d.cardsCount / 5),
                    0,
                  );
                  const scope = vocabStore[`cefr:${level}`];
                  const passedLessons = scope
                    ? Object.values(scope.lessons).filter((l) => l.exercisePassed).length
                    : 0;
                  const mastered = levelDecks.reduce((acc, d) => acc + d.masteredCount, 0);
                  const percent =
                    estimatedLessons > 0 && passedLessons > 0
                      ? Math.min(100, Math.round((passedLessons / estimatedLessons) * 100))
                      : totalCards > 0
                        ? Math.round((mastered / totalCards) * 100)
                        : 0;
                  return (
                    <button
                      key={level}
                      type="button"
                      onClick={() => {
                        setSelectedVocabCefr(level);
                        setVocabNotice('');
                      }}
                      className={cn('ff-side-item', isActive && 'is-active')}
                    >
                      <span className="ff-side-badge">{level}</span>
                      <span className="ff-side-meta">
                        <strong className="ff-side-title">{CEFR_STAGE_TITLES[level]}</strong>
                        <span className="ff-side-sub">
                          {totalCards > 0
                            ? `${passedLessons}/${estimatedLessons} bài · ${totalCards} thẻ`
                            : 'Chưa có thẻ hệ thống'}
                        </span>
                        <span className="ff-side-bar" aria-hidden="true">
                          <span style={{ width: `${percent}%` }} />
                        </span>
                      </span>
                      <span className="ff-side-tail">
                        {isActive ? (
                          <span className="ff-tail-arrow" aria-hidden="true">
                            <ArrowRight size={13} />
                          </span>
                        ) : (
                          <span className="ff-tail-code">{level}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
            </div>
          </aside>

          {/* 3. Right Main Stage Container */}
          <section className="ff-stage">
            {activeTrack === 'grammar' && activeGrammarLevelData && (
              <>
                <div className="ff-stage-head">
                  <span className="ff-stage-badge">{activeGrammarLevelData.level}</span>
                  <div className="ff-stage-head-copy">
                    <h2>{activeGrammarLevelData.titleVi}</h2>
                    <p>
                      {activeGrammarLevelData.totalNodesCount} chủ điểm ngữ pháp trong chặng này ·{' '}
                      {activeGrammarLevelData.starsEarned}/{activeGrammarLevelData.maxStars}★ ·
                      Chọn tự do Dễ / Vừa / Khó
                    </p>
                  </div>
                </div>

                {grammarRoadmap?.activeSkipExam ? (
                  <div className="ff-skip-banner">
                    <div className="ff-skip-copy">
                      <strong>
                        Đang làm dở bài vượt cấp ({grammarRoadmap.activeSkipExam.targetLevel})
                      </strong>
                      <p>
                        Còn {grammarRoadmap.activeSkipExam.questionCount} câu kiểm tra{' '}
                        {grammarRoadmap.activeSkipExam.testedLevel} — tiếp tục để hoàn tất mở chặng.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="ff-skip-btn"
                      onClick={() => {
                        setSkipExamTarget(null);
                        setResumeExamId(grammarRoadmap.activeSkipExam!.id);
                      }}
                    >
                      <span>Tiếp tục làm bài</span>
                      <ArrowRight size={15} />
                    </button>
                  </div>
                ) : (
                  activeGrammarSkipAction && (
                    <div className="ff-skip-banner">
                      <div className="ff-skip-copy">
                        <strong>{activeGrammarSkipAction.title}</strong>
                        <p>{activeGrammarSkipAction.note}</p>
                      </div>
                      <button
                        type="button"
                        className="ff-skip-btn"
                        onClick={() => {
                          setResumeExamId(null);
                          setSkipExamTarget(activeGrammarSkipAction.target);
                        }}
                      >
                        <span>{activeGrammarSkipAction.cta}</span>
                        <ArrowRight size={15} />
                      </button>
                    </div>
                  )
                )}

                {grammarNotice && (
                  <div role="status" className="ff-notice">
                    {grammarNotice}
                  </div>
                )}

                {/* Serpentine Connected Grammar Node Path */}
                <div className="ff-grammar-path">
                  {activeGrammarLevelData.nodes.map((node, idx) => {
                    const locked = node.status === 'locked';
                    const completed = node.starsEarned >= 1;
                    const isEven = idx % 2 === 1;
                    return (
                      <div key={node.slug} className="ff-path-step">
                        <button
                          type="button"
                          onClick={() => {
                            setGrammarNotice('');
                            if (locked) {
                              setGrammarNotice(
                                node.lockReason ??
                                  'Đạt tối thiểu 1★ ở chủ điểm liền trước hoặc Làm bài vượt cấp để mở.',
                              );
                              return;
                            }
                            setActiveGrammarSlug(node.slug);
                          }}
                          className={cn(
                            'ff-path-row',
                            isEven ? 'is-even' : 'is-odd',
                            node.isCurrentRecommended && 'is-current',
                            completed && 'is-completed',
                            locked && 'is-locked',
                          )}
                        >
                          <span className="ff-node-orb">
                            {renderStarsCapsule(node.starsEarned)}
                            <span className="ff-node-orb-inner">
                              {locked ? (
                                <Lock size={22} />
                              ) : (
                                String(node.order).padStart(2, '0')
                              )}
                            </span>
                          </span>

                          <span className="ff-node-connector" aria-hidden="true">
                            <span className="ff-connector-line" />
                            <span className="ff-connector-tip" />
                          </span>

                          <span className="ff-node-panel">
                            <span className="ff-node-cat">{getGrammarCategoryLabel(node.slug)}</span>
                            <strong className="ff-node-title">{node.titleVi}</strong>
                            <span className="ff-node-sub">
                              {node.titleEn} · {node.shortTag}
                            </span>
                            <span className="ff-node-cta">
                              {locked ? (
                                <span>Hoàn thành bài trước để mở</span>
                              ) : (
                                <>
                                  <span>
                                    {completed
                                      ? `Luyện thêm (${node.starsEarned}/3★)`
                                      : 'Xem thông tin bài học'}
                                  </span>
                                  <ArrowRight size={14} />
                                </>
                              )}
                            </span>
                          </span>
                        </button>

                        {idx < activeGrammarLevelData.nodes.length - 1 && (
                          <div
                            aria-hidden="true"
                            className={cn(
                              'ff-row-bridge',
                              isEven ? 'is-from-right' : 'is-from-left',
                            )}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {(activeTrack === 'vocab_topic' || activeTrack === 'vocab_cefr') &&
              activeVocabStageConfig &&
              activeVocabStageComputed && (
                <>
                  <div className="ff-vocab-head">
                    <div className="ff-vocab-head-left">
                      <span className="ff-vocab-eyebrow">{activeVocabStageConfig.eyebrow}</span>
                      <div className="ff-stat-capsule">
                        <span>
                          <strong>
                            {activeVocabStageComputed.completedCount}/
                            {activeVocabStageComputed.totalCount}
                          </strong>{' '}
                          bài học
                        </span>
                        <span className="ff-stat-divider" aria-hidden="true" />
                        <span>
                          <strong>
                            {activeVocabStageComputed.totalStars}/
                            {activeVocabStageComputed.maxStars}
                          </strong>{' '}
                          <Star size={13} fill="var(--ff-star)" stroke="var(--ff-star)" />
                        </span>
                      </div>
                    </div>

                    <div className="ff-vocab-head-actions">
                      <Link
                        to={activeVocabStageConfig.secondaryRoute}
                        className="ff-unit-action-link"
                      >
                        <span>{activeVocabStageConfig.secondaryLabel}</span>
                        <ArrowRight size={13} />
                      </Link>
                      {activeVocabStageConfig.primaryDeckId &&
                        activeVocabStageComputed.items[0] && (
                          <button
                            type="button"
                            className="ff-skip-btn is-solid"
                            onClick={() => {
                              const first = activeVocabStageComputed.items[0];
                              setVocabModalState({
                                deckId: first.unit.deckId,
                                lessonTitle: first.unit.lessonTitle,
                                cardIds: first.unit.cardIds,
                                scopeKey: activeVocabStageConfig.scopeKey,
                                lessonKey: first.lessonKey,
                              });
                            }}
                          >
                            <span>{activeVocabStageConfig.primaryCta}</span>
                            <ArrowRight size={15} />
                          </button>
                        )}
                    </div>
                  </div>

                  {activeVocabStageConfig.allCards.length > 0 && (
                    <div className="ff-skip-banner">
                      <div className="ff-skip-copy">
                        <div className="ff-skip-title-row">
                          <strong>{activeVocabStageConfig.skipTitle}</strong>
                          {activeVocabStageComputed.scope.bypassed && (
                            <span className="ff-bypass-pill">Đã vượt cấp</span>
                          )}
                        </div>
                        <p>{activeVocabStageConfig.skipSubtitle}</p>
                      </div>
                      <button
                        type="button"
                        className="ff-skip-btn"
                        onClick={() =>
                          setActiveVocabQuiz({
                            title: activeVocabStageConfig.skipQuizTitle,
                            mode: 'topic_exam',
                            cards: activeVocabStageConfig.allCards,
                            deckIds: activeVocabStageConfig.deckIds,
                            scopeKey: activeVocabStageConfig.scopeKey,
                          })
                        }
                      >
                        <span>
                          {activeVocabStageComputed.scope.bypassed ? 'Thi lại' : 'Làm bài thi'}
                        </span>
                        <ArrowRight size={15} />
                      </button>
                    </div>
                  )}

                  {vocabNotice && (
                    <div role="status" className="ff-notice">
                      {vocabNotice}
                    </div>
                  )}

                  {!activeVocabStageConfig.hasSystemDecks ? (
                    <div className="ff-empty-stage">
                      <strong>Bậc {selectedVocabCefr} chưa có bộ thẻ hệ thống</strong>
                      <p>
                        Hiện kho hệ thống có sẵn các bộ thẻ ở A1, B1, B2 — hãy chọn bậc khác ở cột
                        bên trái hoặc tự thêm thẻ tại mục Ôn tập.
                      </p>
                    </div>
                  ) : activeVocabStageComputed.items.length > 0 ? (
                    <div className="ff-vocab-units">
                      {activeVocabStageComputed.items.map(({ unit, lessonKey, state }) => {
                        if (!state.lessonUnlocked) {
                          return (
                            <button
                              key={unit.id}
                              type="button"
                              className="ff-vocab-unit-locked"
                              onClick={() =>
                                setVocabNotice(
                                  state.lessonLockReason ??
                                    'Hoàn thành Bài tập (≥80%) ở bài trước để mở khóa.',
                                )
                              }
                            >
                              <span className="ff-locked-left">
                                <span className="ff-locked-icon" aria-hidden="true">
                                  <Lock size={14} />
                                </span>
                                <strong>Bài {String(unit.order).padStart(2, '0')}</strong>
                                <span>
                                  {unit.totalCount} mục từ · Hoàn thành bài trước để mở
                                </span>
                              </span>
                              <span className="ff-tail-lock">KHÓA</span>
                            </button>
                          );
                        }

                        const statusLabel =
                          state.status === 'completed' ? 'Hoàn thành' : 'Đang học';
                        const unitCards = getUnitCards(unit);

                        return (
                          <article key={unit.id} className="ff-vocab-unit">
                            <header className="ff-vocab-unit-top">
                              <div className="ff-vocab-unit-title">
                                <strong>Bài {String(unit.order).padStart(2, '0')}</strong>
                                <span>{unit.totalCount} mục từ</span>
                              </div>
                              <div className="ff-vocab-unit-meta">
                                <span
                                  className={cn(
                                    'ff-unit-status',
                                    state.status === 'completed' && 'is-done',
                                  )}
                                >
                                  {statusLabel}
                                </span>
                                <span className="ff-unit-stars">
                                  {state.totalStars}/{state.maxStars}{' '}
                                  <Star
                                    size={12}
                                    fill={state.totalStars > 0 ? 'var(--ff-star)' : 'none'}
                                    stroke="var(--ff-star)"
                                  />
                                </span>
                              </div>
                            </header>

                            <div className="ff-vocab-unit-body">
                              <div className="ff-unit-steps">
                                <span className="ff-unit-col-label">Để qua bài</span>
                                <div className="ff-mini-chain">
                                  <button
                                    type="button"
                                    className={cn(
                                      'ff-mini-orb',
                                      !state.flashcardsDone && 'is-active',
                                      state.flashcardsDone && 'is-done',
                                    )}
                                    onClick={() => {
                                      setVocabNotice('');
                                      setVocabModalState({
                                        deckId: unit.deckId,
                                        lessonTitle: unit.lessonTitle,
                                        cardIds: unit.cardIds,
                                        scopeKey: activeVocabStageConfig.scopeKey,
                                        lessonKey,
                                      });
                                    }}
                                  >
                                    {renderSingleStarCapsule(state.flashcardsStars === 1)}
                                    <span>1</span>
                                  </button>
                                  <span className="ff-mini-link" aria-hidden="true" />
                                  <button
                                    type="button"
                                    className={cn(
                                      'ff-mini-orb',
                                      state.exerciseUnlocked && !state.exercisePassed && 'is-active',
                                      state.exercisePassed && 'is-done',
                                      !state.exerciseUnlocked && 'is-locked',
                                    )}
                                    onClick={() => {
                                      if (!state.exerciseUnlocked) {
                                        setVocabNotice(
                                          state.exerciseLockReason ??
                                            'Hoàn thành Bước 1 (Học thẻ) để mở khóa Bước 2 (Bài tập).',
                                        );
                                        return;
                                      }
                                      setVocabNotice('');
                                      setActiveVocabQuiz({
                                        title: `${unit.lessonTitle} · Bài tập`,
                                        mode: 'lesson',
                                        cards: unitCards,
                                        deckIds: [unit.deckId],
                                        scopeKey: activeVocabStageConfig.scopeKey,
                                        lessonKey,
                                      });
                                    }}
                                  >
                                    {state.exerciseUnlocked ? (
                                      renderStarsCapsule(state.exerciseStars)
                                    ) : (
                                      <span className="ff-node-stars">KHÓA</span>
                                    )}
                                    <span>{state.exerciseUnlocked ? '2' : <Lock size={16} />}</span>
                                  </button>
                                </div>
                                <div className="ff-mini-labels">
                                  <span>
                                    1. Học thẻ{' '}
                                    {state.flashcardsDone
                                      ? '(Đã xong · 1★)'
                                      : `(${unit.reviewedCount}/${unit.totalCount})`}
                                  </span>
                                  <span>
                                    2. Bài tập{' '}
                                    {state.exerciseUnlocked
                                      ? `(${state.exerciseStars}/3★ · ≥80% qua bài)`
                                      : '(Khoá · cần Học thẻ trước)'}
                                  </span>
                                </div>
                              </div>

                              <div className="ff-unit-drills">
                                <span className="ff-unit-col-label">Luyện thêm tuỳ chọn</span>
                                <div className="ff-drill-list">
                                  <button
                                    type="button"
                                    className={cn(
                                      'ff-drill-row',
                                      !state.optionalUnlocked && 'is-locked',
                                    )}
                                    onClick={() => {
                                      if (!state.optionalUnlocked) {
                                        setVocabNotice(
                                          state.optionalLockReason ??
                                            'Đạt ≥80% ở Bước 2 (Bài tập) để mở Nghe viết & Phát âm.',
                                        );
                                        return;
                                      }
                                      setVocabNotice('');
                                      setActiveVocabQuiz({
                                        title: `${unit.lessonTitle} · Nghe viết`,
                                        mode: 'dictation',
                                        cards: unitCards,
                                        deckIds: [unit.deckId],
                                        scopeKey: activeVocabStageConfig.scopeKey,
                                        lessonKey,
                                      });
                                    }}
                                  >
                                    <span className="ff-drill-left">
                                      <Headphones size={15} />
                                      <strong>Nghe viết</strong>
                                    </span>
                                    <span className="ff-drill-right">
                                      {state.optionalUnlocked ? (
                                        <>
                                          <span>{state.dictationStars}/3 ★</span>
                                          <ArrowRight size={13} />
                                        </>
                                      ) : (
                                        <span className="ff-drill-lock">
                                          <Lock size={12} />
                                          <span>Khoá</span>
                                        </span>
                                      )}
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    className={cn(
                                      'ff-drill-row',
                                      !state.optionalUnlocked && 'is-locked',
                                    )}
                                    onClick={() => {
                                      if (!state.optionalUnlocked) {
                                        setVocabNotice(
                                          state.optionalLockReason ??
                                            'Đạt ≥80% ở Bước 2 (Bài tập) để mở Nghe viết & Phát âm.',
                                        );
                                        return;
                                      }
                                      setVocabNotice('');
                                      setActiveVocabQuiz({
                                        title: `${unit.lessonTitle} · Phát âm`,
                                        mode: 'pronunciation',
                                        cards: unitCards,
                                        deckIds: [unit.deckId],
                                        scopeKey: activeVocabStageConfig.scopeKey,
                                        lessonKey,
                                      });
                                    }}
                                  >
                                    <span className="ff-drill-left">
                                      <Mic size={15} />
                                      <strong>Phát âm</strong>
                                    </span>
                                    <span className="ff-drill-right">
                                      {state.optionalUnlocked ? (
                                        <>
                                          <span>{state.pronunciationStars}/3 ★</span>
                                          <ArrowRight size={13} />
                                        </>
                                      ) : (
                                        <span className="ff-drill-lock">
                                          <Lock size={12} />
                                          <span>Khoá</span>
                                        </span>
                                      )}
                                    </span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <LoadingSkeleton rows={3} />
                  )}
                </>
              )}
          </section>
        </div>
      )}

      <GrammarNodeModal
        slug={activeGrammarSlug}
        nextNodeSlug={nextGrammarSlugForModal}
        onClose={() => setActiveGrammarSlug(null)}
        onProgressUpdated={loadGrammar}
        onOpenNode={(nextSlug) => setActiveGrammarSlug(nextSlug)}
      />

      <GrammarSkipExamModal
        targetLevel={skipExamTarget}
        resumeAttemptId={resumeExamId}
        onClose={() => {
          setSkipExamTarget(null);
          setResumeExamId(null);
        }}
        onExamCompleted={async (unlockedTarget) => {
          await loadGrammar();
          if (unlockedTarget) {
            setSelectedGrammarLevel(unlockedTarget);
          }
        }}
        onOpenWeakNode={(nodeSlug, level) => {
          setSkipExamTarget(null);
          setResumeExamId(null);
          setSelectedGrammarLevel(level);
          setActiveGrammarSlug(nodeSlug);
        }}
      />

      <RoadmapVocabModal
        deckId={vocabModalState.deckId}
        lessonTitle={vocabModalState.lessonTitle}
        cardIds={vocabModalState.cardIds}
        onClose={() => setVocabModalState({ deckId: null, lessonTitle: '' })}
        onReviewed={() => {
          void loadDecks();
          if (vocabModalState.deckId) {
            void loadDeckCards(vocabModalState.deckId);
          }
        }}
        onFlashcardsCompleted={() => {
          if (vocabModalState.scopeKey && vocabModalState.lessonKey) {
            const { scopeKey, lessonKey } = vocabModalState;
            updateVocabStore((prev) => markVocabFlashcardsDone(prev, scopeKey, lessonKey));
          }
        }}
        onStartLessonExercise={
          vocabModalState.scopeKey && vocabModalState.lessonKey && vocabModalState.deckId
            ? () => {
                const { deckId, lessonTitle, cardIds, scopeKey, lessonKey } = vocabModalState;
                if (!deckId || !scopeKey || !lessonKey) return;
                const allCards = deckCardsMap[deckId] ?? [];
                const unitCards = cardIds?.length
                  ? allCards.filter((c) => cardIds.includes(c.id))
                  : allCards;
                setVocabModalState({ deckId: null, lessonTitle: '' });
                setActiveVocabQuiz({
                  title: `${lessonTitle} · Bài tập`,
                  mode: 'lesson',
                  cards: unitCards,
                  deckIds: [deckId],
                  scopeKey,
                  lessonKey,
                });
              }
            : undefined
        }
      />

      <Modal
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        title="Hướng dẫn học theo Lộ trình"
        subtitle="Quy tắc mở khóa tuần tự, thang điểm sao và Thi vượt cấp"
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3 text-sm text-ink-secondary">
          <div className="p-3 rounded-xl border border-hairline bg-subtle">
            <strong className="block text-ink">1. Lộ trình Ngữ pháp (A1–C2)</strong>
            <span>
              Mở sẵn bậc A1 và chủ điểm 01. Đạt tối thiểu 1★ ở chủ điểm trước để mở chủ điểm sau.
              Trong mỗi chủ điểm đã mở, bạn tự do chọn <strong>Dễ (1★)</strong>,{' '}
              <strong>Vừa (2★)</strong> hoặc <strong>Khó (3★ · chuẩn 100%)</strong>.
            </span>
          </div>
          <div className="p-3 rounded-xl border border-hairline bg-subtle">
            <strong className="block text-ink">2. Lộ trình Từ vựng (2 bước qua bài · 10★/bài)</strong>
            <span>
              Từng bài gồm 2 bước tuần tự: <strong>1. Học thẻ (+1★)</strong> để mở khóa{' '}
              <strong>2. Bài tập (≥80% đạt +2★ đến +3★)</strong>. Hoàn thành Bước 2 sẽ mở bài kế
              tiếp và mở <strong>Nghe viết (3★)</strong> + <strong>Phát âm (3★)</strong>.
            </span>
          </div>
          <div className="p-3 rounded-xl border border-hairline bg-subtle">
            <strong className="block text-ink">3. Quy tắc Thi vượt cấp</strong>
            <span>
              Đạt ≥80% ở bài vượt cấp giúp mở khóa nhanh toàn chặng/chủ đề để học tự do nhưng{' '}
              <strong>không cộng sao hoặc XP miễn phí</strong>.
            </span>
          </div>
          <div className="flex justify-end pt-2">
            <Button onClick={() => setGuideOpen(false)}>Đã hiểu</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
