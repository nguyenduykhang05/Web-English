import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Headphones,
  HelpCircle,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  NotebookPen,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Sparkles,
  Square,
  Star,
  Upload,
  Video,
  Volume2,
} from 'lucide-react';
import {
  apiJson,
  getAccessToken,
  type ApiVocabCardDto,
  type ApiVocabDeckDto,
} from '@/lib/apiClient';
import {
  buildYouGlishUrl,
  isRecallExactMatch,
  maskTermInExample,
  parseBulkVocabLines,
  playPronunciation,
  type SrsRatingKey,
} from '@/lib/practiceHelpers';
import { cn } from '@/lib/utils';

import { useUIStore } from '@/stores/useUIStore';
import { StudyScratchpad } from '@/components/practice/StudyScratchpad';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';
import { EmptyState, ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { PracticeHeading } from '@/components/ui/LearningActivities';

type StudyMode = 'flashcard' | 'srs' | 'quiz' | 'match' | 'listening';
type CategoryFilter = 'all' | ApiVocabDeckDto['category'];

const CATEGORY_TABS: { id: CategoryFilter; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'session_notes', label: 'Từ buổi học 1-1' },
  { id: 'cefr', label: 'Theo trình độ' },
  { id: 'ielts', label: 'IELTS' },
  { id: 'business', label: 'Business' },
];

const MODE_TABS: { id: StudyMode; label: string }[] = [
  { id: 'flashcard', label: 'Thẻ ghi nhớ' },
  { id: 'srs', label: 'Ôn từ đến lượt' },
  { id: 'quiz', label: 'Kiểm tra' },
  { id: 'match', label: 'Ghép cặp' },
  { id: 'listening', label: 'Luyện nghe từ' },
];

export interface VocabPracticePageProps {
  defaultCategory?: CategoryFilter;
  embedded?: boolean;
}

interface ActiveRecallBackProps {
  card: ApiVocabCardDto;
  lang: 'vi' | 'en';
  showExampleDetails: boolean;
  showFullExample: boolean;
  onToggleFullExample: () => void;
  recallInput: string;
  onRecallChange: (value: string) => void;
  recallChecked: boolean;
  onRecallCheck: () => void;
}

function ActiveRecallBack({
  card,
  lang,
  showExampleDetails,
  showFullExample,
  onToggleFullExample,
  recallInput,
  onRecallChange,
  recallChecked,
  onRecallCheck,
}: ActiveRecallBackProps) {
  const exact = isRecallExactMatch(card.term, recallInput);
  const maskedExample = card.exampleEn ? maskTermInExample(card.exampleEn, card.term) : '';
  const hasBlank = Boolean(card.exampleEn && maskedExample !== card.exampleEn);

  const normalizedTarget = card.term.trim().toLowerCase();
  const normalizedTyped = recallInput.trim().toLowerCase();
  let matchedPrefix = 0;
  for (let i = 0; i < Math.min(normalizedTarget.length, normalizedTyped.length); i += 1) {
    if (normalizedTarget[i] === normalizedTyped[i]) matchedPrefix += 1;
    else break;
  }

  return (
    <div
      className="relative z-10 py-3 space-y-3 text-center"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="space-y-1">
        <p lang="en" className="text-lg font-extrabold text-accent tracking-tight">
          {card.term}
        </p>
        {card.ipa && <p className="font-mono text-xs text-ink-muted">{card.ipa}</p>}
        <p className="text-xl font-bold text-ink">{card.meaningVi}</p>
      </div>

      {showExampleDetails && card.definitionEn && (
        <p className="text-xs text-ink-secondary">{card.definitionEn}</p>
      )}

      {showExampleDetails && card.exampleEn && (
        <div className="p-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-xs text-ink-secondary space-y-1.5">
          <p className="italic">
            “{showFullExample || !hasBlank ? card.exampleEn : maskedExample}”
          </p>
          {hasBlank && (
            <button
              type="button"
              onClick={onToggleFullExample}
              className="text-[11px] font-semibold text-accent hover:underline cursor-pointer"
            >
              {showFullExample
                ? lang === 'vi'
                  ? 'Ẩn từ khóa trong ví dụ'
                  : 'Mask keyword'
                : lang === 'vi'
                  ? 'Hiện đủ câu ví dụ'
                  : 'Reveal full sentence'}
            </button>
          )}
        </div>
      )}

      {showExampleDetails && card.contextNote && (
        <p className="text-xs text-accent font-medium">Ghi chú 1-1: {card.contextNote}</p>
      )}

      <div className="pt-1 max-w-md mx-auto space-y-1.5 text-left">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={recallInput}
            onChange={(e) => onRecallChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onRecallCheck();
                if (isRecallExactMatch(card.term, recallInput)) {
                  playPronunciation(card.term, card.audioUrl);
                }
              }
            }}
            placeholder={
              lang === 'vi'
                ? 'Gõ lại từ tiếng Anh rồi nhấn Enter...'
                : 'Type the English term and press Enter...'
            }
            aria-label={lang === 'vi' ? 'Gõ lại từ tiếng Anh' : 'Type English term'}
            className={cn(
              'flex-1 px-3 py-1.5 rounded-[var(--radius-sm)] border bg-surface font-mono text-xs text-ink',
              recallChecked
                ? exact
                  ? 'border-emerald-500 ring-1 ring-emerald-500/30'
                  : 'border-amber-500'
                : 'border-hairline',
            )}
          />
          <Button type="button" variant="secondary" size="sm" onClick={onRecallCheck}>
            {lang === 'vi' ? 'Kiểm tra' : 'Check'}
          </Button>
        </div>
        {(recallInput.trim().length > 0 || recallChecked) && (
          <p
            className={cn(
              'text-[11px] font-mono',
              exact ? 'text-emerald-600 font-semibold' : 'text-ink-muted',
            )}
          >
            {exact
              ? lang === 'vi'
                ? '✓ Chính xác!'
                : '✓ Exact match!'
              : lang === 'vi'
                ? `Khớp ${matchedPrefix}/${normalizedTarget.length} ký tự đầu`
                : `Matched ${matchedPrefix}/${normalizedTarget.length} leading characters`}
          </p>
        )}
      </div>
    </div>
  );
}

interface FlipLockedSrsBarProps {
  card: ApiVocabCardDto;
  isFlipped: boolean;
  savingReview: boolean;
  lang: 'vi' | 'en';
  onRate: (rating: SrsRatingKey) => void;
}

function FlipLockedSrsBar({
  card,
  isFlipped,
  savingReview,
  lang,
  onRate,
}: FlipLockedSrsBarProps) {
  const buttons = [
    { key: 'again', shortcut: '1', label: 'Quên', hint: card.intervalPreviews.again, tone: 'danger' },
    { key: 'hard', shortcut: '2', label: 'Khó', hint: card.intervalPreviews.hard, tone: 'secondary' },
    { key: 'good', shortcut: '3', label: 'Được', hint: card.intervalPreviews.good, tone: 'accent' },
    { key: 'easy', shortcut: '4', label: 'Dễ', hint: card.intervalPreviews.easy, tone: 'primary' },
  ] as const;

  return (
    <div className="space-y-2">
      {!isFlipped && (
        <p className="flex items-center justify-center gap-1.5 text-xs text-ink-muted">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {lang === 'vi'
              ? 'Lật thẻ (Space) để mở khóa đánh giá SRS'
              : 'Flip card (Space) to unlock SRS rating'}
          </span>
        </p>
      )}
      <div className={cn('grid grid-cols-2 sm:grid-cols-4 gap-2', !isFlipped && 'opacity-55')}>
        {buttons.map((btn) => (
          <Button
            key={btn.key}
            type="button"
            variant={btn.tone}
            size="sm"
            className="flex-col h-auto py-2.5 gap-0.5"
            onClick={() => onRate(btn.key)}
            disabled={!isFlipped || savingReview}
          >
            <span className="font-bold">
              [{btn.shortcut}] {btn.label}
            </span>
            <span className="font-mono text-[11px] opacity-85">{btn.hint}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

export default function VocabPracticePage({
  defaultCategory = 'all',
  embedded = false,
}: VocabPracticePageProps = {}) {
  const { pushToast, lang, zenMode, toggleZenMode } = useUIStore();

  const [category, setCategory] = useState<CategoryFilter>(defaultCategory);
  const [decks, setDecks] = useState<ApiVocabDeckDto[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>('');
  const [cards, setCards] = useState<ApiVocabCardDto[]>([]);
  const [mode, setMode] = useState<StudyMode>('flashcard');
  const [syncing, setSyncing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [cardsLoading, setCardsLoading] = useState(false);
  const [cardsError, setCardsError] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const [savingStar, setSavingStar] = useState(false);
  const [creatingCard, setCreatingCard] = useState(false);
  const cardRequest = useRef(0);

  // Flashcard states
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);
  const [minimalMode, setMinimalMode] = useState(true);
  const [autoplay, setAutoplay] = useState(false);
  const [cardDirection, setCardDirection] = useState<'en_vi' | 'vi_en'>('en_vi');
  const [recallInput, setRecallInput] = useState('');
  const [recallChecked, setRecallChecked] = useState(false);
  const [showFullExample, setShowFullExample] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);

  // SRS states
  const [srsIdx, setSrsIdx] = useState(0);
  const [srsFlipped, setSrsFlipped] = useState(false);
  const [srsCompletedCount, setSrsCompletedCount] = useState(0);

  // Quiz states
  const [quizType, setQuizType] = useState<'choice' | 'typing'>('choice');
  const [quizDirection, setQuizDirection] = useState<'en_vi' | 'vi_en'>('en_vi');
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizTyped, setQuizTyped] = useState('');
  const [quizSelected, setQuizSelected] = useState<string | null>(null);
  const [quizHintShown, setQuizHintShown] = useState(false);
  const [quizCorrect, setQuizCorrect] = useState(0);
  const [quizFinished, setQuizFinished] = useState(false);

  // Match game states
  const [matchSelectedLeft, setMatchSelectedLeft] = useState<string | null>(null);
  const [matchedIds, setMatchedIds] = useState<string[]>([]);
  const [matchMistakes, setMatchMistakes] = useState(0);
  const [matchSeconds, setMatchSeconds] = useState(0);

  // Listening drill states
  const [listenIdx, setListenIdx] = useState(0);
  const [listenInput, setListenInput] = useState('');
  const [listenChecked, setListenChecked] = useState(false);
  const [listenScore, setListenScore] = useState(0);

  // Custom Card Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalTab, setAddModalTab] = useState<'single' | 'bulk'>('single');
  const [newTerm, setNewTerm] = useState('');
  const [newIpa, setNewIpa] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newExample, setNewExample] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [bulkImporting, setBulkImporting] = useState(false);

  const loadDecks = useCallback(async () => {
    const res = await apiJson<ApiVocabDeckDto[]>('/api/v1/practice/decks');
    setLoaded(true);
    setLoadError(res.ok ? '' : res.message);
    if (res.ok) {
      setDecks(res.data);
      if (!res.data.length) {
        setSelectedDeckId('');
        setCards([]);
        return;
      }
      const preferredDeck =
        defaultCategory === 'session_notes'
          ? res.data.find((d) => d.category === 'session_notes')
          : undefined;
      if (preferredDeck) {
        setSelectedDeckId(preferredDeck.id);
      } else {
        setSelectedDeckId((prev) =>
          res.data.some((d) => d.id === prev)
            ? prev
            : (res.data.find((d) => d.cardsCount > 0) ?? res.data[0]).id,
        );
      }
    }
  }, [defaultCategory]);

  const loadDeckCards = useCallback(async (deckId: string) => {
    if (!deckId) return;
    const request = ++cardRequest.current;
    setCards([]);
    setCardsError('');
    setCardsLoading(true);
    const res = await apiJson<{ deck: ApiVocabDeckDto; cards: ApiVocabCardDto[] }>(
      `/api/v1/practice/decks/${deckId}`,
    );
    if (request !== cardRequest.current) return;
    setCardsLoading(false);
    if (res.ok) setCards(res.data.cards);
    else setCardsError(res.message);
  }, []);

  useEffect(() => {
    void loadDecks();
  }, [loadDecks]);

  useEffect(() => {
    void loadDeckCards(selectedDeckId);
    setCardIdx(0);
    setFlipped(false);
    setRecallInput('');
    setRecallChecked(false);
    setShowFullExample(false);
    setSrsIdx(0);
    setSrsFlipped(false);
    setSrsCompletedCount(0);
    setQuizIdx(0);
    setQuizCorrect(0);
    setQuizFinished(false);
    setQuizSelected(null);
    setQuizTyped('');
    setMatchedIds([]);
    setMatchMistakes(0);
    setMatchSeconds(0);
    setListenIdx(0);
    setListenInput('');
    setListenChecked(false);
    setListenScore(0);
    return () => {
      cardRequest.current += 1;
    };
  }, [selectedDeckId, loadDeckCards]);

  const filteredDecks = useMemo(
    () => (category === 'all' ? decks : decks.filter((d) => d.category === category)),
    [category, decks],
  );
  useEffect(() => {
    setSelectedDeckId((current) =>
      filteredDecks.some((deck) => deck.id === current)
        ? current
        : ((filteredDecks.find((deck) => deck.cardsCount > 0) ?? filteredDecks[0])?.id ?? ''),
    );
  }, [filteredDecks]);

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === selectedDeckId),
    [decks, selectedDeckId],
  );

  const studyCards = useMemo(() => {
    const pool = starredOnly ? cards.filter((c) => c.starred) : cards;
    return pool;
  }, [cards, starredOnly]);

  const currentFlashcard = studyCards[cardIdx % Math.max(1, studyCards.length)];
  const srsDueCards = useMemo(() => cards.filter((c) => c.isDue), [cards]);
  const currentSrsCard = srsDueCards[srsIdx];
  const parsedBulk = useMemo(() => parseBulkVocabLines(bulkText), [bulkText]);

  useEffect(() => {
    setRecallInput('');
    setRecallChecked(false);
    setShowFullExample(false);
  }, [cardIdx, srsIdx, mode, selectedDeckId, cardDirection]);

  const submitCardSrsRating = useCallback(
    async (card: ApiVocabCardDto, rating: SrsRatingKey, advance: () => void) => {
      if (savingReview) return;
      setSavingReview(true);
      const res = await apiJson<{
        nextLabelVi: string;
        intervalDays: number;
        repetitions: number;
        dueAt: string;
      }>('/api/v1/practice/srs/review', {
        method: 'POST',
        body: JSON.stringify({ cardId: card.id, rating }),
      });
      setSavingReview(false);
      if (!res.ok) {
        pushToast({ tone: 'danger', title: 'Chưa lưu được lượt ôn', description: res.message });
        return;
      }
      setCards((current) =>
        current.map((item) =>
          item.id === card.id
            ? {
                ...item,
                intervalDays: res.data.intervalDays,
                repetitions: res.data.repetitions,
                dueAt: res.data.dueAt,
                isDue: Date.parse(res.data.dueAt) <= Date.now(),
              }
            : item,
        ),
      );
      advance();
      pushToast({
        tone: 'success',
        title: `Đã lưu lượt ôn "${card.term}": ${res.data.nextLabelVi}`,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('practice-srs-updated'));
      }
      await loadDecks();
    },
    [savingReview, pushToast, loadDecks],
  );

  // Unified keyboard shortcuts for Flashcard and SRS modes
  useEffect(() => {
    if (
      (mode !== 'flashcard' && mode !== 'srs') ||
      addModalOpen ||
      scratchpadOpen ||
      typeof window === 'undefined'
    ) {
      return;
    }
    const activeCard = mode === 'flashcard' ? currentFlashcard : currentSrsCard;
    const isFlippedNow = mode === 'flashcard' ? flipped : srsFlipped;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const onInteractive = Boolean(target?.closest('button, a, summary'));

      if (e.code === 'Space' && !onInteractive && activeCard) {
        e.preventDefault();
        if (mode === 'flashcard') {
          setFlipped((f) => {
            const next = !f;
            if (!next) {
              setRecallInput('');
              setRecallChecked(false);
            }
            return next;
          });
        } else {
          setSrsFlipped((f) => {
            const next = !f;
            if (next) playPronunciation(activeCard.term, activeCard.audioUrl);
            else {
              setRecallInput('');
              setRecallChecked(false);
            }
            return next;
          });
        }
      } else if (e.code === 'KeyA' && activeCard) {
        e.preventDefault();
        playPronunciation(activeCard.term, activeCard.audioUrl);
      } else if (
        mode === 'flashcard' &&
        e.code === 'ArrowRight' &&
        studyCards.length > 0
      ) {
        setCardIdx((i) => (i + 1) % studyCards.length);
        setFlipped(false);
      } else if (
        mode === 'flashcard' &&
        e.code === 'ArrowLeft' &&
        studyCards.length > 0
      ) {
        setCardIdx((i) => Math.max(0, i - 1));
        setFlipped(false);
      } else if (e.code === 'KeyZ' && !embedded) {
        e.preventDefault();
        toggleZenMode();
      } else if (e.code === 'KeyN') {
        e.preventDefault();
        setScratchpadOpen((o) => !o);
      } else if (
        activeCard &&
        isFlippedNow &&
        !savingReview &&
        (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4')
      ) {
        e.preventDefault();
        const ratingMap: Record<string, SrsRatingKey> = {
          Digit1: 'again',
          Digit2: 'hard',
          Digit3: 'good',
          Digit4: 'easy',
        };
        const rating = ratingMap[e.code];
        if (!rating) return;
        if (mode === 'flashcard') {
          void submitCardSrsRating(activeCard, rating, () => {
            setFlipped(false);
            if (studyCards.length > 0) {
              setCardIdx((i) => (i + 1) % studyCards.length);
            }
          });
        } else {
          void submitCardSrsRating(activeCard, rating, () => {
            setSrsFlipped(false);
            setSrsCompletedCount((count) => count + 1);
            setSrsIdx((index) =>
              rating === 'again'
                ? (index + 1) % Math.max(1, srsDueCards.length)
                : Math.min(index, Math.max(0, srsDueCards.length - 2)),
            );
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    mode,
    addModalOpen,
    scratchpadOpen,
    currentFlashcard,
    currentSrsCard,
    flipped,
    srsFlipped,
    studyCards.length,
    srsDueCards.length,
    embedded,
    toggleZenMode,
    savingReview,
    submitCardSrsRating,
  ]);

  // Hands-free Autoplay in Flashcard mode
  useEffect(() => {
    if (!autoplay || mode !== 'flashcard' || !currentFlashcard) return;
    const flipTimer = setTimeout(() => {
      setFlipped(true);
      playPronunciation(currentFlashcard.term, currentFlashcard.audioUrl);
    }, 1800);
    const nextTimer = setTimeout(() => {
      setFlipped(false);
      setCardIdx((i) => (i + 1) % Math.max(1, studyCards.length));
    }, 4200);
    return () => {
      clearTimeout(flipTimer);
      clearTimeout(nextTimer);
    };
  }, [autoplay, mode, currentFlashcard, studyCards.length, cardIdx]);

  // Match timer
  useEffect(() => {
    if (mode !== 'match' || cards.length < 2) return;
    const pairSlice = cards.slice(0, Math.min(6, cards.length));
    if (matchedIds.length >= pairSlice.length) return;
    const timer = setInterval(() => {
      setMatchSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [mode, cards, matchedIds.length]);

  const handleSyncSessionVocab = async () => {
    setSyncing(true);
    if (getAccessToken()) {
      const res = await apiJson<{ deckId: string; syncedCount: number; totalCards: number }>(
        '/api/v1/practice/sync-session-vocab',
        { method: 'POST' },
      );
      setSyncing(false);
      if (res.ok) {
        await loadDecks();
        setCategory('session_notes');
        setSelectedDeckId(res.data.deckId);
        pushToast({
          tone: 'success',
          title: `Đã đồng bộ ${res.data.syncedCount} mục từ vựng từ buổi học 1-1`,
          description: `Bộ thẻ cá nhân hiện có ${res.data.totalCards} thẻ sẵn sàng ôn SRS.`,
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('practice-srs-updated'));
        }
      } else {
        pushToast({ tone: 'danger', title: 'Đồng bộ thất bại', description: res.message });
      }
      return;
    }

    setSyncing(false);
    pushToast({ tone: 'danger', title: 'Vui lòng đăng nhập lại để đồng bộ từ vựng.' });
  };

  const handleToggleStar = async (card: ApiVocabCardDto) => {
    if (savingStar) return;
    setSavingStar(true);
    const res = await apiJson<{ cardId: string; starred: boolean }>(
      `/api/v1/practice/cards/${card.id}/star`,
      {
        method: 'PATCH',
        body: JSON.stringify({ starred: !card.starred }),
      },
    );
    setSavingStar(false);
    if (!res.ok) {
      pushToast({
        tone: 'danger',
        title: 'Chưa lưu được từ đã đánh dấu',
        description: res.message,
      });
      return;
    }
    setCards((current) =>
      current.map((item) => (item.id === card.id ? { ...item, starred: res.data.starred } : item)),
    );
  };

  const handleSrsRate = async (rating: SrsRatingKey) => {
    if (!currentSrsCard || !srsFlipped) return;
    await submitCardSrsRating(currentSrsCard, rating, () => {
      setSrsFlipped(false);
      setSrsCompletedCount((count) => count + 1);
      setSrsIdx((index) =>
        rating === 'again'
          ? (index + 1) % Math.max(1, srsDueCards.length)
          : Math.min(index, Math.max(0, srsDueCards.length - 2)),
      );
    });
  };

  const handleBulkImportCards = async (event: FormEvent) => {
    event.preventDefault();
    if (!parsedBulk.cards.length || bulkImporting) return;
    setBulkImporting(true);
    const res = await apiJson<{ deckId: string; savedCount: number; totalCards: number }>(
      '/api/v1/practice/cards/bulk',
      {
        method: 'POST',
        body: JSON.stringify({
          deckId:
            activeDeck && !activeDeck.isSystem ? activeDeck.id : undefined,
          cards: parsedBulk.cards,
        }),
      },
    );
    setBulkImporting(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa thể nhập danh sách thẻ', description: res.message });
      return;
    }
    await loadDecks();
    setCategory('session_notes');
    setSelectedDeckId(res.data.deckId);
    await loadDeckCards(res.data.deckId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('practice-srs-updated'));
    }
    pushToast({
      tone: 'success',
      title: `Đã nhập ${res.data.savedCount} thẻ vào bộ cá nhân`,
      description: `Tổng số thẻ trong bộ: ${res.data.totalCards}`,
    });
    setBulkText('');
    setAddModalOpen(false);
  };

  const handleCreateCustomCard = async (event: FormEvent) => {
    event.preventDefault();
    if (!newTerm.trim() || !newMeaning.trim() || creatingCard) return;
    setCreatingCard(true);
    const res = await apiJson<{ id: string; deckId: string }>('/api/v1/practice/cards', {
      method: 'POST',
      body: JSON.stringify({
        term: newTerm.trim(),
        ipa: newIpa.trim() || undefined,
        meaningVi: newMeaning.trim(),
        exampleEn: newExample.trim() || undefined,
      }),
    });
    setCreatingCard(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Không thể thêm thẻ', description: res.message });
      return;
    }
    await loadDecks();
    setCategory('session_notes');
    setSelectedDeckId(res.data.deckId);
    await loadDeckCards(res.data.deckId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('practice-srs-updated'));
    }
    pushToast({ tone: 'success', title: `Đã thêm thẻ "${newTerm.trim()}" vào bộ cá nhân` });
    setNewTerm('');
    setNewIpa('');
    setNewMeaning('');
    setNewExample('');
    setAddModalOpen(false);
  };

  // Quiz setup for current question
  const currentQuizCard = cards[quizIdx];
  const quizOptions = useMemo(() => {
    if (!currentQuizCard || cards.length < 2) return [];
    const distractors = cards
      .filter((c) => c.id !== currentQuizCard.id)
      .slice(0, 3)
      .map((c) => (quizDirection === 'en_vi' ? c.meaningVi : c.term));
    const answer = quizDirection === 'en_vi' ? currentQuizCard.meaningVi : currentQuizCard.term;
    const all = [answer, ...distractors];
    // Deterministic rotation based on quizIdx so SSR & client stay consistent
    const shift = quizIdx % all.length;
    return [...all.slice(shift), ...all.slice(0, shift)];
  }, [cards, currentQuizCard, quizDirection, quizIdx]);

  const handleSubmitQuizStep = (choiceValue?: string) => {
    if (!currentQuizCard) return;
    const expected = quizDirection === 'en_vi' ? currentQuizCard.meaningVi : currentQuizCard.term;
    const given = choiceValue ?? quizTyped.trim();
    const isRight = given.toLowerCase() === expected.trim().toLowerCase();
    if (choiceValue !== undefined) setQuizSelected(choiceValue);
    if (isRight) setQuizCorrect((c) => c + 1);
  };

  // Match pairs slice
  const matchPairs = useMemo(() => cards.slice(0, Math.min(6, cards.length)), [cards]);
  const shuffledRightMatch = useMemo(() => {
    if (matchPairs.length <= 1) return matchPairs;
    return [...matchPairs.slice(1), matchPairs[0]];
  }, [matchPairs]);

  // Listening live character & word match indicator (inspired by GVocab)
  const currentListenCard = cards[listenIdx];
  const listenLiveStats = useMemo(() => {
    if (!currentListenCard) return { matchedChars: 0, totalChars: 0, exact: false };
    const target = currentListenCard.term.trim().toLowerCase();
    const typed = listenInput.trim().toLowerCase();
    let matchedChars = 0;
    for (let i = 0; i < Math.min(target.length, typed.length); i += 1) {
      if (target[i] === typed[i]) matchedChars += 1;
      else break;
    }
    return {
      matchedChars,
      totalChars: target.length,
      exact: typed === target,
    };
  }, [currentListenCard, listenInput]);

  return (
    <div className="study-flow school-practice vocab-flow">
      {loadError ? (
        <ErrorNotice message={loadError} onRetry={() => void loadDecks()} />
      ) : !loaded ? (
        <LoadingSkeleton rows={2} />
      ) : !decks.length ? (
        <EmptyState
          title="Chưa có bộ từ vựng"
          hint="Từ giáo viên ghi trong buổi học và bộ từ do bạn tạo sẽ xuất hiện tại đây."
        />
      ) : null}
      {!embedded ? (
        <PracticeHeading activity="words" />
      ) : (
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-ink">
            {lang === 'vi' ? 'Lật thẻ & ôn từ vựng 1-1' : 'Flashcards & 1-on-1 vocabulary'}
          </h2>
        </div>
      )}

      {loaded && decks.length > 0 && !activeDeck && (
        <EmptyState
          title="Chưa có bộ từ trong mục này"
          hint="Chọn mục khác để tiếp tục ôn tập."
          action={
            <Button variant="secondary" onClick={() => setCategory('all')}>
              Xem tất cả bộ từ
            </Button>
          }
        />
      )}
      {activeDeck && (
        <Panel className="space-y-5 word-workspace">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-hairline">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="h-4 w-4 text-accent" aria-hidden="true" />
                <h2 className="text-base font-bold text-ink">
                  {lang === 'vi' ? activeDeck.titleVi : activeDeck.title}
                </h2>
              </div>
              <p className="text-xs text-ink-muted mt-0.5">
                {lang === 'vi' ? `${cards.length} thẻ từ` : `${cards.length} word cards`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="study-select">
                {lang === 'vi' ? 'Cách ôn' : 'Practice mode'}
                <select value={mode} onChange={(event) => setMode(event.target.value as StudyMode)}>
                  {MODE_TABS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id === 'srs'
                        ? lang === 'vi'
                          ? `${item.label} (${srsDueCards.length})`
                          : `Review due words (${srsDueCards.length})`
                        : lang === 'vi'
                          ? item.label
                          : {
                              flashcard: 'Flip cards',
                              srs: 'Review due words',
                              quiz: 'Quiz',
                              match: 'Match pairs',
                              listening: 'Listen to words',
                            }[item.id]}
                    </option>
                  ))}
                </select>
              </label>

              <Button
                type="button"
                variant={scratchpadOpen ? 'accent' : 'secondary'}
                size="sm"
                onClick={() => setScratchpadOpen((o) => !o)}
                title={lang === 'vi' ? 'Mở sổ tay ghi chú (N)' : 'Open scratchpad (N)'}
              >
                <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{lang === 'vi' ? 'Sổ tay' : 'Notes'}</span>
              </Button>

              {!embedded && (
                <Button
                  type="button"
                  variant={zenMode ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={toggleZenMode}
                  title={lang === 'vi' ? 'Chế độ tập trung Zen (Z)' : 'Zen mode (Z)'}
                >
                  {zenMode ? (
                    <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{zenMode ? (lang === 'vi' ? 'Tắt Zen' : 'Exit Zen') : 'Zen'}</span>
                </Button>
              )}
            </div>
          </div>

          {cardsLoading ? (
            <LoadingSkeleton rows={2} />
          ) : cardsError ? (
            <ErrorNotice message={cardsError} onRetry={() => void loadDeckCards(selectedDeckId)} />
          ) : cards.length === 0 ? (
            <EmptyState
              title="Bộ thẻ chưa có từ vựng"
              hint="Mở Chọn bộ thẻ để thêm từ hoặc chọn bộ khác."
            />
          ) : (
            <>
              {/* MODE 1: FLASHCARD */}
              {mode === 'flashcard' && (
                <div className="space-y-4">
                  {!currentFlashcard ? (
                    <EmptyState
                      title={lang === 'vi' ? 'Em chưa gắn sao cho thẻ nào' : 'No starred cards yet'}
                      hint={
                        lang === 'vi'
                          ? 'Chạm vào ngôi sao trên thẻ để lưu từ em muốn ôn thêm.'
                          : 'Tap the star on a card to save a word for later.'
                      }
                      action={
                        <Button variant="secondary" size="sm" onClick={() => setStarredOnly(false)}>
                          Hiện tất cả thẻ
                        </Button>
                      }
                    />
                  ) : (
                    <div className="max-w-2xl mx-auto space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setCardDirection((d) => (d === 'en_vi' ? 'vi_en' : 'en_vi'));
                            setFlipped(false);
                          }}
                          className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-subtle border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
                        >
                          {lang === 'vi' ? 'Chiều thẻ: ' : 'Direction: '}
                          <strong>
                            {cardDirection === 'en_vi' ? 'Anh → Việt' : 'Việt → Gõ Anh'}
                          </strong>
                        </button>
                        <span className="font-mono text-ink-muted hidden sm:inline">
                          Space: lật · A: nghe · 1–4: chấm SRS · N: sổ tay
                        </span>
                      </div>

                      <div className="word-study-card relative min-h-[260px] p-6 sm:p-8 rounded-[10px] bg-subtle border border-hairline flex flex-col justify-between hover:border-hairline-strong ui-transition">
                        <button
                          type="button"
                          className="absolute inset-0 rounded-[10px] cursor-pointer"
                          aria-label={
                            lang === 'vi'
                              ? `Lật thẻ ${currentFlashcard.term}`
                              : `Flip card: ${currentFlashcard.term}`
                          }
                          aria-pressed={flipped}
                          onClick={() =>
                            setFlipped((f) => {
                              const next = !f;
                              if (!next) {
                                setRecallInput('');
                                setRecallChecked(false);
                              }
                              return next;
                            })
                          }
                        />
                        <div className="relative z-10 flex items-center justify-between gap-2">
                          <span className="font-mono text-xs text-ink-muted">
                            {lang === 'vi' ? 'Thẻ' : 'Card'} {cardIdx + 1}/{studyCards.length}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={lang === 'vi' ? 'Nghe từ' : 'Hear word'}
                              title={
                                currentFlashcard.audioUrl?.startsWith('/audio/vocabulary/')
                                  ? lang === 'vi'
                                    ? 'Giọng đọc tổng hợp tiếng Anh (A)'
                                    : 'Synthesized English pronunciation (A)'
                                  : undefined
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                playPronunciation(currentFlashcard.term, currentFlashcard.audioUrl);
                              }}
                              className="word-audio p-2 rounded-[var(--radius-sm)] bg-surface border border-hairline text-accent hover:bg-hover cursor-pointer"
                            >
                              <Volume2 className="h-4 w-4" aria-hidden="true" />
                              {lang === 'vi' ? 'Nghe từ' : 'Hear word'}
                            </button>
                            <a
                              href={buildYouGlishUrl(currentFlashcard.term)}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title="Xem phát âm thực tế trên YouGlish"
                              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-[var(--radius-sm)] bg-surface border border-hairline text-xs font-medium text-ink-secondary hover:text-accent cursor-pointer"
                            >
                              <Video className="h-3.5 w-3.5" aria-hidden="true" />
                              <span className="hidden sm:inline">YouGlish</span>
                            </a>
                            <button
                              type="button"
                              aria-label={lang === 'vi' ? 'Gắn sao cho từ' : 'Star word'}
                              aria-pressed={Boolean(currentFlashcard.starred)}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggleStar(currentFlashcard);
                              }}
                              disabled={savingStar}
                              className={cn(
                                'p-2 rounded-[var(--radius-sm)] bg-surface border border-hairline cursor-pointer',
                                currentFlashcard.starred ? 'text-amber-600' : 'text-ink-muted',
                              )}
                            >
                              <Star
                                className={cn(
                                  'h-4 w-4',
                                  currentFlashcard.starred && 'fill-current',
                                )}
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </div>

                        {!flipped ? (
                          <div className="py-6 text-center space-y-2 pointer-events-none">
                            {cardDirection === 'en_vi' ? (
                              <>
                                <p
                                  lang="en"
                                  className="text-2xl font-semibold text-ink tracking-tight"
                                >
                                  {currentFlashcard.term}
                                </p>
                                {!minimalMode && currentFlashcard.ipa && (
                                  <p className="font-mono text-sm text-accent">
                                    {currentFlashcard.ipa}
                                  </p>
                                )}
                                {!minimalMode && currentFlashcard.partOfSpeech && (
                                  <p className="text-xs text-ink-muted uppercase font-mono">
                                    {currentFlashcard.partOfSpeech} · CEFR {currentFlashcard.cefrLevel}
                                  </p>
                                )}
                              </>
                            ) : (
                              <>
                                <p className="text-xl font-semibold text-ink">
                                  {currentFlashcard.meaningVi}
                                </p>
                                <p className="text-xs text-ink-muted">
                                  {currentFlashcard.partOfSpeech} · CEFR {currentFlashcard.cefrLevel}
                                </p>
                              </>
                            )}
                          </div>
                        ) : (
                          <ActiveRecallBack
                            card={currentFlashcard}
                            lang={lang}
                            showExampleDetails={!minimalMode}
                            showFullExample={showFullExample}
                            onToggleFullExample={() => setShowFullExample((s) => !s)}
                            recallInput={recallInput}
                            onRecallChange={(value) => {
                              setRecallInput(value);
                              setRecallChecked(false);
                            }}
                            recallChecked={recallChecked}
                            onRecallCheck={() => setRecallChecked(true)}
                          />
                        )}

                        <p className="text-center text-xs text-ink-muted pointer-events-none">
                          {flipped
                            ? lang === 'vi'
                              ? 'Bấm vùng trống để lật lại mặt trước'
                              : 'Tap card to flip back'
                            : lang === 'vi'
                              ? 'Bấm thẻ hoặc nhấn Space để xem đáp án'
                              : 'Tap card or press Space to reveal'}
                        </p>
                      </div>

                      <FlipLockedSrsBar
                        card={currentFlashcard}
                        isFlipped={flipped}
                        savingReview={savingReview}
                        lang={lang}
                        onRate={(rating) => {
                          void submitCardSrsRating(currentFlashcard, rating, () => {
                            setFlipped(false);
                            if (studyCards.length > 0) {
                              setCardIdx((i) => (i + 1) % studyCards.length);
                            }
                          });
                        }}
                      />

                      <div className="flex items-center justify-between">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={cardIdx === 0}
                          onClick={() => {
                            setCardIdx((i) => Math.max(0, i - 1));
                            setFlipped(false);
                          }}
                        >
                          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                          <span>{lang === 'vi' ? 'Thẻ trước' : 'Previous card'}</span>
                        </Button>

                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setCardIdx((i) => (i + 1) % studyCards.length);
                            setFlipped(false);
                          }}
                        >
                          <span>
                            {cardIdx + 1 === studyCards.length
                              ? lang === 'vi'
                                ? 'Ôn lại từ đầu'
                                : 'Start again'
                              : lang === 'vi'
                                ? 'Thẻ tiếp theo'
                                : 'Next card'}
                          </span>
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  )}

                  <details className="practice-picker flash-options">
                    <summary>{lang === 'vi' ? 'Tùy chọn thẻ từ' : 'Card options'}</summary>
                    <div className="pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setStarredOnly((s) => !s);
                            setCardIdx(0);
                            setFlipped(false);
                          }}
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] border cursor-pointer',
                            starredOnly
                              ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                              : 'bg-subtle text-ink-secondary border-hairline',
                          )}
                        >
                          <Star className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Thẻ gắn sao ({cards.filter((c) => c.starred).length})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setMinimalMode((m) => !m)}
                          className={cn(
                            'px-2.5 py-1 rounded-[var(--radius-sm)] border cursor-pointer',
                            minimalMode
                              ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                              : 'bg-subtle text-ink-secondary border-hairline',
                          )}
                        >
                          {minimalMode
                            ? lang === 'vi'
                              ? 'Hiện ví dụ và phiên âm'
                              : 'Show examples and pronunciation'
                            : lang === 'vi'
                              ? 'Ẩn ví dụ và phiên âm'
                              : 'Hide examples and pronunciation'}
                        </button>

                        <button
                          type="button"
                          onClick={() => setAutoplay((a) => !a)}
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] border cursor-pointer',
                            autoplay
                              ? 'bg-[var(--status-completed-bg)] text-[var(--status-completed-text)] border-hairline font-semibold'
                              : 'bg-subtle text-ink-secondary border-hairline',
                          )}
                        >
                          {autoplay ? (
                            <Square className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Play className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{autoplay ? 'Dừng tự động phát' : 'Tự động phát'}</span>
                        </button>
                      </div>

                      <span className="hidden sm:inline font-mono text-ink-muted">
                        Phím tắt: Space (lật) · A (nghe) · 1–4 (SRS) · ←/→ (chuyển thẻ) · Z (Zen) · N (sổ tay)
                      </span>
                    </div>
                  </details>
                </div>
              )}

              {/* MODE 2: SRS SPACED REPETITION */}
              {mode === 'srs' && (
                <div className="max-w-2xl mx-auto space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-ink-secondary">
                      Hôm nay còn <strong className="text-accent">{srsDueCards.length}</strong> thẻ
                      cần ôn · Lượt đã lưu: {srsCompletedCount}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCardDirection((d) => (d === 'en_vi' ? 'vi_en' : 'en_vi'));
                          setSrsFlipped(false);
                        }}
                        className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-subtle border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        {cardDirection === 'en_vi' ? 'Anh → Việt' : 'Việt → Gõ Anh'}
                      </button>
                      <Badge tone="confirmed">Ôn tập thông minh</Badge>
                    </div>
                  </div>

                  {!currentSrsCard ? (
                    <EmptyState
                      title="Đã ôn xong toàn bộ thẻ tới hạn!"
                      hint="Lịch ôn tiếp theo đã được lưu. Bạn có thể tiếp tục luyện bằng thẻ ghi nhớ."
                      action={
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setMode('flashcard');
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Ôn lại bằng thẻ ghi nhớ</span>
                        </Button>
                      }
                    />
                  ) : (
                    <div className="space-y-4">
                      <div className="p-6 rounded-[var(--radius-lg)] bg-subtle/60 border border-hairline space-y-4 text-center">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs text-ink-muted">
                            Lượt lặp #{currentSrsCard.repetitions} · Khoảng hiện tại:{' '}
                            {currentSrsCard.intervalDays} ngày
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label="Nghe phát âm"
                              onClick={() =>
                                playPronunciation(currentSrsCard.term, currentSrsCard.audioUrl)
                              }
                              className="p-2 rounded-[var(--radius-sm)] bg-surface border border-hairline text-accent cursor-pointer"
                            >
                              <Volume2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <a
                              href={buildYouGlishUrl(currentSrsCard.term)}
                              target="_blank"
                              rel="noreferrer"
                              title="Xem phát âm thực tế trên YouGlish"
                              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-[var(--radius-sm)] bg-surface border border-hairline text-xs font-medium text-ink-secondary hover:text-accent"
                            >
                              <Video className="h-3.5 w-3.5" aria-hidden="true" />
                              <span className="hidden sm:inline">YouGlish</span>
                            </a>
                            <button
                              type="button"
                              aria-label="Gắn sao cho từ"
                              aria-pressed={Boolean(currentSrsCard.starred)}
                              onClick={() => void handleToggleStar(currentSrsCard)}
                              disabled={savingStar}
                              className={cn(
                                'p-2 rounded-[var(--radius-sm)] bg-surface border border-hairline cursor-pointer',
                                currentSrsCard.starred ? 'text-amber-600' : 'text-ink-muted',
                              )}
                            >
                              <Star
                                className={cn(
                                  'h-4 w-4',
                                  currentSrsCard.starred && 'fill-current',
                                )}
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </div>

                        {cardDirection === 'en_vi' ? (
                          <>
                            <p className="text-3xl font-extrabold text-ink">{currentSrsCard.term}</p>
                            {currentSrsCard.ipa && (
                              <p className="font-mono text-sm text-accent">{currentSrsCard.ipa}</p>
                            )}
                          </>
                        ) : (
                          <p className="text-2xl font-extrabold text-ink">
                            {currentSrsCard.meaningVi}
                          </p>
                        )}

                        {!srsFlipped ? (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setSrsFlipped(true);
                              playPronunciation(currentSrsCard.term, currentSrsCard.audioUrl);
                            }}
                          >
                            Hiện đáp án (Space)
                          </Button>
                        ) : (
                          <div className="pt-4 border-t border-hairline">
                            <ActiveRecallBack
                              card={currentSrsCard}
                              lang={lang}
                              showExampleDetails
                              showFullExample={showFullExample}
                              onToggleFullExample={() => setShowFullExample((s) => !s)}
                              recallInput={recallInput}
                              onRecallChange={(value) => {
                                setRecallInput(value);
                                setRecallChecked(false);
                              }}
                              recallChecked={recallChecked}
                              onRecallCheck={() => setRecallChecked(true)}
                            />
                          </div>
                        )}
                      </div>

                      <FlipLockedSrsBar
                        card={currentSrsCard}
                        isFlipped={srsFlipped}
                        savingReview={savingReview}
                        lang={lang}
                        onRate={(rating) => void handleSrsRate(rating)}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* MODE 3: QUIZ */}
              {mode === 'quiz' && (
                <div className="max-w-2xl mx-auto space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setQuizType((t) => (t === 'choice' ? 'typing' : 'choice'))}
                        className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-subtle border border-hairline text-ink-secondary cursor-pointer"
                      >
                        Chế độ: {quizType === 'choice' ? 'Trắc nghiệm 4 đáp án' : 'Tự luận gõ từ'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuizDirection((d) => (d === 'en_vi' ? 'vi_en' : 'en_vi'))}
                        className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-subtle border border-hairline text-ink-secondary cursor-pointer"
                      >
                        Chiều: {quizDirection === 'en_vi' ? 'Anh → Việt' : 'Việt → Anh'}
                      </button>
                    </div>
                    <span className="font-mono text-ink-muted">
                      Câu {Math.min(quizIdx + 1, cards.length)}/{cards.length} · Đúng: {quizCorrect}
                    </span>
                  </div>

                  {quizFinished || !currentQuizCard ? (
                    <div className="p-6 rounded-[var(--radius-lg)] bg-subtle border border-hairline text-center space-y-3">
                      <CheckCircle2
                        className="h-8 w-8 text-[var(--status-completed-text)] mx-auto"
                        aria-hidden="true"
                      />
                      <h3 className="text-lg font-bold text-ink">
                        Hoàn thành bài kiểm tra: {quizCorrect}/{cards.length} câu đúng
                      </h3>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setQuizIdx(0);
                          setQuizCorrect(0);
                          setQuizFinished(false);
                          setQuizSelected(null);
                          setQuizTyped('');
                          setQuizHintShown(false);
                        }}
                      >
                        Làm lại bài kiểm tra
                      </Button>
                    </div>
                  ) : (
                    <div className="p-5 rounded-[var(--radius-lg)] bg-subtle/60 border border-hairline space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs text-ink-muted">
                            {quizDirection === 'en_vi'
                              ? 'Chọn nghĩa tiếng Việt đúng cho:'
                              : 'Nhập/chọn từ tiếng Anh cho:'}
                          </p>
                          <p className="text-2xl font-bold text-ink mt-1">
                            {quizDirection === 'en_vi'
                              ? currentQuizCard.term
                              : currentQuizCard.meaningVi}
                          </p>
                          {quizDirection === 'en_vi' && currentQuizCard.ipa && (
                            <p className="font-mono text-xs text-accent mt-0.5">
                              {currentQuizCard.ipa}
                            </p>
                          )}
                        </div>
                        <Button variant="ghost" size="sm" onClick={() => setQuizHintShown(true)}>
                          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Gợi ý</span>
                        </Button>
                      </div>

                      {quizHintShown && (
                        <p className="text-xs font-mono text-accent bg-accent-soft/60 px-3 py-1.5 rounded-[var(--radius-sm)]">
                          Gợi ý bắt đầu bằng: “
                          {(quizDirection === 'en_vi'
                            ? currentQuizCard.meaningVi
                            : currentQuizCard.term
                          ).slice(0, 3)}
                          ...”
                        </p>
                      )}

                      {quizType === 'choice' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {quizOptions.map((opt) => {
                            const expected =
                              quizDirection === 'en_vi'
                                ? currentQuizCard.meaningVi
                                : currentQuizCard.term;
                            const isSelected = quizSelected === opt;
                            const isAnswer = opt === expected;
                            return (
                              <button
                                key={opt}
                                type="button"
                                disabled={quizSelected !== null}
                                onClick={() => handleSubmitQuizStep(opt)}
                                className={cn(
                                  'text-left p-3 rounded-[var(--radius-md)] border text-xs font-medium cursor-pointer ui-transition',
                                  quizSelected === null
                                    ? 'bg-surface border-hairline hover:border-accent'
                                    : isAnswer
                                      ? 'bg-[var(--status-completed-bg)] text-[var(--status-completed-text)] border-emerald-400 font-semibold'
                                      : isSelected
                                        ? 'bg-[var(--status-alert-bg)] text-[var(--status-alert-text)] border-red-400'
                                        : 'bg-surface border-hairline opacity-60',
                                )}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={quizTyped}
                            onChange={(e) => setQuizTyped(e.target.value)}
                            placeholder="Nhập đáp án..."
                            className="flex-1 px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface text-sm text-ink"
                          />
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleSubmitQuizStep()}
                          >
                            Kiểm tra
                          </Button>
                        </div>
                      )}

                      {(quizSelected !== null || quizType === 'typing') && (
                        <div className="flex justify-end">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              if (quizIdx + 1 >= cards.length) {
                                setQuizFinished(true);
                              } else {
                                setQuizIdx((i) => i + 1);
                                setQuizSelected(null);
                                setQuizTyped('');
                                setQuizHintShown(false);
                              }
                            }}
                          >
                            <span>
                              {quizIdx + 1 >= cards.length ? 'Xem kết quả' : 'Câu tiếp theo'}
                            </span>
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* MODE 4: MATCH PAIRS */}
              {mode === 'match' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3 font-mono">
                      <span className="inline-flex items-center gap-1 text-ink">
                        <Clock3 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                        {String(Math.floor(matchSeconds / 60)).padStart(2, '0')}:
                        {String(matchSeconds % 60).padStart(2, '0')}
                      </span>
                      <span className="text-ink-secondary">
                        Đã ghép: {matchedIds.length}/{matchPairs.length}
                      </span>
                      <span className="text-[var(--status-alert-text)]">Sai: {matchMistakes}</span>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setMatchedIds([]);
                        setMatchMistakes(0);
                        setMatchSeconds(0);
                        setMatchSelectedLeft(null);
                      }}
                    >
                      <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Chơi lại</span>
                    </Button>
                  </div>

                  {matchedIds.length === matchPairs.length ? (
                    <div className="p-6 rounded-[var(--radius-lg)] bg-[var(--status-completed-bg)]/60 border border-hairline text-center space-y-2">
                      <Sparkles
                        className="h-6 w-6 text-[var(--status-completed-text)] mx-auto"
                        aria-hidden="true"
                      />
                      <p className="text-base font-bold text-[var(--status-completed-text)]">
                        Hoàn thành ghép {matchPairs.length} cặp trong {matchSeconds} giây ·{' '}
                        {matchMistakes} lần sai!
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-ink-muted">1. Chọn từ tiếng Anh</p>
                        {matchPairs.map((c) => {
                          const done = matchedIds.includes(c.id);
                          const active = matchSelectedLeft === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              disabled={done}
                              onClick={() => setMatchSelectedLeft(c.id)}
                              className={cn(
                                'w-full text-left px-3.5 py-2.5 rounded-[var(--radius-md)] border text-sm font-semibold ui-transition cursor-pointer',
                                done
                                  ? 'bg-[var(--status-completed-bg)]/50 text-ink-muted border-hairline line-through opacity-50'
                                  : active
                                    ? 'bg-accent-soft text-accent border-accent'
                                    : 'bg-surface text-ink border-hairline hover:border-accent/50',
                              )}
                            >
                              {c.term}
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-ink-muted">
                          2. Chọn nghĩa tương ứng
                        </p>
                        {shuffledRightMatch.map((c) => {
                          const done = matchedIds.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              disabled={done || !matchSelectedLeft}
                              onClick={() => {
                                if (!matchSelectedLeft) return;
                                if (matchSelectedLeft === c.id) {
                                  setMatchedIds((prev) => [...prev, c.id]);
                                  setMatchSelectedLeft(null);
                                  playPronunciation(c.term, c.audioUrl);
                                } else {
                                  setMatchMistakes((m) => m + 1);
                                  setMatchSelectedLeft(null);
                                }
                              }}
                              className={cn(
                                'w-full text-left px-3.5 py-2.5 rounded-[var(--radius-md)] border text-xs ui-transition cursor-pointer',
                                done
                                  ? 'bg-[var(--status-completed-bg)]/50 text-ink-muted border-hairline opacity-50'
                                  : 'bg-surface text-ink-secondary border-hairline hover:border-accent/50',
                              )}
                            >
                              {c.meaningVi}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* MODE 5: LISTENING DRILL */}
              {mode === 'listening' && currentListenCard && (
                <div className="max-w-2xl mx-auto space-y-4">
                  <div className="flex items-center justify-between text-xs font-mono text-ink-muted">
                    <span>
                      Câu {listenIdx + 1}/{cards.length} · Đúng: {listenScore}
                    </span>
                    <span className="text-accent">
                      Đã khớp {listenLiveStats.matchedChars}/{listenLiveStats.totalChars} ký tự
                    </span>
                  </div>

                  <div className="p-6 rounded-[var(--radius-lg)] bg-subtle/60 border border-hairline space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-ink flex items-center gap-2">
                          <Headphones className="h-4 w-4 text-accent" aria-hidden="true" />
                          <span>Nghe và gõ chính xác từ/cụm từ tiếng Anh</span>
                        </p>
                        <p className="text-xs text-ink-secondary">
                          Nghĩa gợi ý: <strong>{currentListenCard.meaningVi}</strong>
                        </p>
                      </div>
                      <Button
                        variant="accent"
                        size="sm"
                        onClick={() =>
                          playPronunciation(currentListenCard.term, currentListenCard.audioUrl)
                        }
                      >
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                        <span>Phát âm</span>
                      </Button>
                    </div>

                    <input
                      type="text"
                      value={listenInput}
                      onChange={(e) => {
                        setListenInput(e.target.value);
                        setListenChecked(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !listenChecked) {
                          setListenChecked(true);
                          if (listenLiveStats.exact) setListenScore((s) => s + 1);
                        }
                      }}
                      placeholder="Nhập từ bạn nghe được..."
                      className="w-full px-3.5 py-2.5 rounded-[var(--radius-md)] border border-hairline bg-surface font-mono text-sm text-ink"
                    />

                    {listenChecked && (
                      <div
                        className={cn(
                          'p-3 rounded-[var(--radius-md)] text-xs space-y-1',
                          listenLiveStats.exact
                            ? 'bg-[var(--status-completed-bg)] text-[var(--status-completed-text)]'
                            : 'bg-[var(--status-alert-bg)] text-[var(--status-alert-text)]',
                        )}
                      >
                        <p className="font-bold">
                          {listenLiveStats.exact ? 'Chính xác tuyệt đối!' : 'Chưa khớp hoàn toàn.'}
                        </p>
                        <p className="font-mono">
                          Đáp án đúng: {currentListenCard.term}{' '}
                          {currentListenCard.ipa && `(${currentListenCard.ipa})`}
                        </p>
                      </div>
                    )}

                    <div className="flex justify-end gap-2">
                      {!listenChecked ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setListenChecked(true);
                            if (listenLiveStats.exact) setListenScore((s) => s + 1);
                          }}
                        >
                          Kiểm tra
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setListenIdx((i) => (i + 1) % cards.length);
                            setListenInput('');
                            setListenChecked(false);
                          }}
                        >
                          Câu tiếp theo →
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </Panel>
      )}

      {/* Category Filter */}
      <details className="practice-picker">
        <summary>{lang === 'vi' ? 'Chọn bộ thẻ' : 'Choose a deck'}</summary>
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORY_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setCategory(t.id)}
              className={cn(
                'px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ui-transition',
                category === t.id
                  ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                  : 'bg-surface text-ink-secondary border-hairline hover:text-ink',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Deck Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredDecks.map((deck) => {
            const isSelected = deck.id === selectedDeckId;
            const masteredPct =
              deck.cardsCount > 0
                ? Math.min(100, Math.round((deck.masteredCount / deck.cardsCount) * 100))
                : 0;
            return (
              <button
                key={deck.id}
                type="button"
                aria-pressed={isSelected}
                onClick={(event) => {
                  setSelectedDeckId(deck.id);
                  const picker = event.currentTarget.closest('details');
                  if (picker) {
                    picker.open = false;
                    picker.querySelector('summary')?.focus();
                  }
                }}
                className={cn(
                  'text-left p-4 rounded-2xl border bg-surface ui-transition cursor-pointer space-y-2.5 shadow-[0_1px_2px_rgba(28,25,23,0.03)]',
                  isSelected
                    ? 'border-accent ring-2 ring-accent/20 bg-accent-soft/20'
                    : 'border-hairline hover:border-accent-border/80',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <Badge tone={deck.category === 'session_notes' ? 'confirmed' : 'neutral'}>
                    {deck.category === 'session_notes'
                      ? 'Từ buổi học 1-1'
                      : `Trình độ ${deck.cefrLevel}`}
                  </Badge>
                  <span className="text-xs text-ink-muted tabular-nums">
                    {deck.cardsCount} thẻ ·{' '}
                    <strong className="text-accent">{deck.dueCount} cần ôn</strong>
                  </span>
                </div>
                <h2 className="text-sm font-bold text-ink leading-snug">{deck.titleVi}</h2>
                <p className="text-xs text-ink-secondary line-clamp-2">{deck.description}</p>
                <div className="pt-1 space-y-1">
                  <div className="h-1.5 rounded-full bg-subtle overflow-hidden">
                    <div
                      className="h-full bg-accent rounded-full"
                      style={{ width: `${masteredPct}%` }}
                    />
                  </div>
                  {deck.sourceName && (
                    <p className="text-[11px] text-ink-muted truncate">Nguồn: {deck.sourceName}</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            className="rounded-full bg-surface"
            disabled={syncing}
            onClick={() => void handleSyncSessionVocab()}
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5 text-accent', syncing && 'animate-spin')}
              aria-hidden="true"
            />
            <span>{syncing ? 'Đang đồng bộ...' : 'Lấy từ buổi học 1-1'}</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            className="rounded-full"
            onClick={() => setAddModalOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Thêm từ mới</span>
          </Button>
        </div>
        {activeDeck?.sourceUrl && (
          <a
            href={activeDeck?.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
          >
            <span>Nguồn mở</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
      </details>

      {/* Add Custom Vocab Card Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Thêm thẻ từ vựng cá nhân"
        subtitle="Lưu vào bộ thẻ cá nhân để ôn tập bằng Flashcard & SRS"
      >
        <div className="flex items-center gap-2 mb-4 border-b border-hairline pb-3">
          <button
            type="button"
            onClick={() => setAddModalTab('single')}
            className={cn(
              'px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer',
              addModalTab === 'single'
                ? 'bg-accent-soft text-accent border-accent-border'
                : 'bg-subtle text-ink-secondary border-hairline',
            )}
          >
            Thêm 1 thẻ
          </button>
          <button
            type="button"
            onClick={() => setAddModalTab('bulk')}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer',
              addModalTab === 'bulk'
                ? 'bg-accent-soft text-accent border-accent-border'
                : 'bg-subtle text-ink-secondary border-hairline',
            )}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nhập hàng loạt</span>
          </button>
        </div>

        {addModalTab === 'single' ? (
          <form onSubmit={(e) => void handleCreateCustomCard(e)} className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-ink" htmlFor="vocab-term">
                Từ / Cụm từ tiếng Anh *
              </label>
              <input
                type="text"
                required
                id="vocab-term"
                value={newTerm}
                onChange={(e) => setNewTerm(e.target.value)}
                placeholder="Ví dụ: mitigate congestion"
                className="mt-1 w-full px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface text-sm text-ink"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink" htmlFor="vocab-ipa">
                Phiên âm IPA
              </label>
              <input
                type="text"
                id="vocab-ipa"
                value={newIpa}
                onChange={(e) => setNewIpa(e.target.value)}
                placeholder="/ˈmɪt.ɪ.ɡeɪt/"
                className="mt-1 w-full px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface font-mono text-sm text-ink"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink" htmlFor="vocab-meaning">
                Nghĩa tiếng Việt *
              </label>
              <input
                type="text"
                required
                id="vocab-meaning"
                value={newMeaning}
                onChange={(e) => setNewMeaning(e.target.value)}
                placeholder="giảm thiểu ùn tắc"
                className="mt-1 w-full px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface text-sm text-ink"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink" htmlFor="vocab-example">
                Câu ví dụ
              </label>
              <textarea
                rows={2}
                id="vocab-example"
                value={newExample}
                onChange={(e) => setNewExample(e.target.value)}
                placeholder="Metro lines mitigate urban congestion."
                className="mt-1 w-full px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface text-sm text-ink"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setAddModalOpen(false)}
              >
                Huỷ
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={creatingCard}>
                {creatingCard ? 'Đang lưu…' : 'Lưu thẻ'}
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => void handleBulkImportCards(e)} className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-ink" htmlFor="vocab-bulk">
                Dán danh sách từ vựng (mỗi dòng 1 thẻ: Từ | Nghĩa | Ví dụ | IPA)
              </label>
              <p className="text-[11px] text-ink-muted mt-0.5">
                Hỗ trợ dấu phân cách <code>|</code>, phím Tab (copy từ Excel/Google Sheets) hoặc{' '}
                <code> - </code>. Tối đa 100 thẻ/lần.
              </p>
              <textarea
                id="vocab-bulk"
                rows={7}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={
                  'mitigate | giảm thiểu | Metro lines mitigate congestion. | /ˈmɪt.ɪ.ɡeɪt/\nsustainable | bền vững | Cities need sustainable transport.'
                }
                className="mt-2 w-full px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface font-mono text-xs text-ink"
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-secondary">
                Sẵn sàng nhập <strong className="text-accent">{parsedBulk.cards.length}</strong> thẻ
                {parsedBulk.skippedLines > 0
                  ? ` · Bỏ qua ${parsedBulk.skippedLines} dòng chưa hợp lệ/trùng`
                  : ''}
              </span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setAddModalOpen(false)}
              >
                Huỷ
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={bulkImporting || parsedBulk.cards.length === 0}
              >
                {bulkImporting
                  ? 'Đang nhập…'
                  : `Nhập ${parsedBulk.cards.length} thẻ`}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <StudyScratchpad
        storageKey={`we-scratchpad-vocab-${activeDeck?.id ?? 'default'}`}
        contextTitle={activeDeck ? (lang === 'vi' ? activeDeck.titleVi : activeDeck.title) : 'Từ vựng'}
        open={scratchpadOpen}
        onClose={() => setScratchpadOpen(false)}
        lang={lang}
      />
    </div>
  );
}
