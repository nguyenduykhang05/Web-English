import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  RotateCcw,
  Video,
  Volume2,
} from 'lucide-react';
import { apiJson, type ApiVocabCardDto, type ApiVocabDeckDto } from '@/lib/apiClient';
import {
  buildYouGlishUrl,
  isRecallExactMatch,
  maskTermInExample,
  playPronunciation,
  type SrsRatingKey,
} from '@/lib/practiceHelpers';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';

interface RoadmapVocabModalProps {
  deckId: string | null;
  lessonTitle: string;
  cardIds?: string[];
  onClose: () => void;
  onReviewed: () => void;
  onFlashcardsCompleted?: () => void;
  onStartLessonExercise?: () => void;
}

export function RoadmapVocabModal({
  deckId,
  lessonTitle,
  cardIds,
  onClose,
  onReviewed,
  onFlashcardsCompleted,
  onStartLessonExercise,
}: RoadmapVocabModalProps) {
  const { pushToast } = useUIStore();
  const [deck, setDeck] = useState<ApiVocabDeckDto | null>(null);
  const [allCards, setAllCards] = useState<ApiVocabCardDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [direction, setDirection] = useState<'en_vi' | 'vi_en'>('en_vi');
  const [recallInput, setRecallInput] = useState('');
  const [recallChecked, setRecallChecked] = useState(false);
  const [showFullExample, setShowFullExample] = useState(false);
  const [saving, setSaving] = useState(false);
  const [completedInModal, setCompletedInModal] = useState(0);
  const [seenCardIds, setSeenCardIds] = useState<string[]>([]);
  const completedFiredRef = useRef(false);

  const loadDeck = useCallback(async (targetId: string) => {
    setLoading(true);
    setError('');
    const res = await apiJson<{ deck: ApiVocabDeckDto; cards: ApiVocabCardDto[] }>(
      `/api/v1/practice/decks/${targetId}`,
    );
    setLoading(false);
    if (!res.ok) {
      setError(res.message || 'Không tải được bộ thẻ từ vựng');
      setAllCards([]);
      return;
    }
    setDeck(res.data.deck);
    setAllCards(res.data.cards);
    setIdx(0);
    setFlipped(false);
    setRecallInput('');
    setRecallChecked(false);
    setShowFullExample(false);
    setCompletedInModal(0);
    setSeenCardIds([]);
    completedFiredRef.current = false;
  }, []);

  useEffect(() => {
    if (!deckId) {
      setDeck(null);
      setAllCards([]);
      setSeenCardIds([]);
      completedFiredRef.current = false;
      return;
    }
    void loadDeck(deckId);
  }, [deckId, loadDeck]);

  const cards = useMemo(() => {
    if (!cardIds?.length) return allCards;
    const setIds = new Set(cardIds);
    const filtered = allCards.filter((c) => setIds.has(c.id));
    return filtered.length ? filtered : allCards;
  }, [allCards, cardIds]);

  const currentCard = cards[idx] ?? null;
  const allSeen = cards.length > 0 && seenCardIds.length >= cards.length;

  useEffect(() => {
    setSeenCardIds([]);
    completedFiredRef.current = false;
  }, [deckId, cardIds]);

  useEffect(() => {
    if (!currentCard || !flipped) return;
    setSeenCardIds((prev) => (prev.includes(currentCard.id) ? prev : [...prev, currentCard.id]));
  }, [currentCard, flipped]);

  useEffect(() => {
    if (!allSeen || completedFiredRef.current) return;
    completedFiredRef.current = true;
    onFlashcardsCompleted?.();
  }, [allSeen, onFlashcardsCompleted]);

  useEffect(() => {
    setRecallInput('');
    setRecallChecked(false);
    setShowFullExample(false);
  }, [idx, direction]);

  const handleRate = useCallback(
    async (rating: SrsRatingKey) => {
      if (!currentCard || !flipped || saving) return;
      setSaving(true);
      const res = await apiJson<{
        nextLabelVi: string;
        intervalDays: number;
        repetitions: number;
        dueAt: string;
      }>('/api/v1/practice/srs/review', {
        method: 'POST',
        body: JSON.stringify({ cardId: currentCard.id, rating }),
      });
      setSaving(false);
      if (!res.ok) {
        pushToast({ tone: 'danger', title: 'Chưa lưu được lượt ôn', description: res.message });
        return;
      }
      setAllCards((prev) =>
        prev.map((c) =>
          c.id === currentCard.id
            ? {
                ...c,
                intervalDays: res.data.intervalDays,
                repetitions: res.data.repetitions,
                dueAt: res.data.dueAt,
                isDue: Date.parse(res.data.dueAt) <= Date.now(),
              }
            : c,
        ),
      );
      setCompletedInModal((c) => c + 1);
      setFlipped(false);
      setIdx((i) => (i + 1) % Math.max(1, cards.length));
      pushToast({
        tone: 'success',
        title: `Đã lưu "${currentCard.term}": ${res.data.nextLabelVi}`,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('practice-srs-updated'));
      }
      onReviewed();
    },
    [currentCard, flipped, saving, pushToast, cards.length, onReviewed],
  );

  useEffect(() => {
    if (!deckId || !currentCard || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const onInteractive = Boolean(target?.closest('button, a, summary'));

      if (e.code === 'Space' && !onInteractive) {
        e.preventDefault();
        setFlipped((f) => {
          const next = !f;
          if (next) playPronunciation(currentCard.term, currentCard.audioUrl);
          return next;
        });
      } else if (e.code === 'KeyA') {
        e.preventDefault();
        playPronunciation(currentCard.term, currentCard.audioUrl);
      } else if (e.code === 'ArrowRight' && cards.length > 0) {
        setIdx((i) => (i + 1) % cards.length);
        setFlipped(false);
      } else if (e.code === 'ArrowLeft' && cards.length > 0) {
        setIdx((i) => Math.max(0, i - 1));
        setFlipped(false);
      } else if (
        flipped &&
        !saving &&
        (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4')
      ) {
        e.preventDefault();
        const map: Record<string, SrsRatingKey> = {
          Digit1: 'again',
          Digit2: 'hard',
          Digit3: 'good',
          Digit4: 'easy',
        };
        const rating = map[e.code];
        if (rating) void handleRate(rating);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deckId, currentCard, cards.length, flipped, saving, handleRate]);

  const exact = currentCard ? isRecallExactMatch(currentCard.term, recallInput) : false;
  const maskedExample =
    currentCard?.exampleEn ? maskTermInExample(currentCard.exampleEn, currentCard.term) : '';
  const hasBlank = Boolean(currentCard?.exampleEn && maskedExample !== currentCard.exampleEn);

  const ratingButtons = currentCard
    ? ([
        { key: 'again', shortcut: '1', label: 'Quên', hint: currentCard.intervalPreviews.again, tone: 'danger' },
        { key: 'hard', shortcut: '2', label: 'Khó', hint: currentCard.intervalPreviews.hard, tone: 'secondary' },
        { key: 'good', shortcut: '3', label: 'Được', hint: currentCard.intervalPreviews.good, tone: 'accent' },
        { key: 'easy', shortcut: '4', label: 'Dễ', hint: currentCard.intervalPreviews.easy, tone: 'primary' },
      ] as const)
    : [];

  return (
    <Modal
      open={Boolean(deckId)}
      onClose={onClose}
      title={lessonTitle || deck?.titleVi || 'Học thẻ từ vựng'}
      subtitle={
        deck
          ? `Bước 1: Đã lật ${Math.min(seenCardIds.length, cards.length)}/${cards.length} thẻ · Đã lưu SRS: ${completedInModal}`
          : undefined
      }
      maxWidthClass="max-w-2xl"
    >
      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorNotice message={error} onRetry={() => deckId && void loadDeck(deckId)} />
      ) : !currentCard ? (
        <p className="text-sm text-ink-secondary py-6 text-center">
          Chưa có thẻ từ vựng trong chặng này.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setDirection((d) => (d === 'en_vi' ? 'vi_en' : 'en_vi'));
                setFlipped(false);
              }}
              className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-subtle border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
            >
              Chiều: <strong>{direction === 'en_vi' ? 'Anh → Việt' : 'Việt → Gõ Anh'}</strong>
            </button>
            <span className="font-mono text-ink-muted">
              Thẻ {idx + 1}/{cards.length} · Space lật · A nghe · 1–4 chấm SRS
            </span>
          </div>

          <div className="relative min-h-[240px] p-6 rounded-[10px] bg-subtle border border-hairline flex flex-col justify-between">
            <button
              type="button"
              className="absolute inset-0 rounded-[10px] cursor-pointer"
              aria-label={`Lật thẻ ${currentCard.term}`}
              aria-pressed={flipped}
              onClick={() => setFlipped((f) => !f)}
            />
            <div className="relative z-10 flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-ink-muted">
                CEFR {currentCard.cefrLevel} · {currentCard.partOfSpeech || 'word'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playPronunciation(currentCard.term, currentCard.audioUrl);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-xs font-medium text-accent cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Nghe</span>
                </button>
                <a
                  href={buildYouGlishUrl(currentCard.term)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface border border-hairline text-xs font-medium text-ink-secondary hover:text-accent"
                >
                  <Video className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>YouGlish</span>
                </a>
              </div>
            </div>

            {!flipped ? (
              <div className="py-6 text-center space-y-2 pointer-events-none">
                {direction === 'en_vi' ? (
                  <>
                    <p lang="en" className="text-2xl font-semibold text-ink">
                      {currentCard.term}
                    </p>
                    {currentCard.ipa && (
                      <p className="font-mono text-sm text-accent">{currentCard.ipa}</p>
                    )}
                  </>
                ) : (
                  <p className="text-xl font-semibold text-ink">{currentCard.meaningVi}</p>
                )}
              </div>
            ) : (
              <div
                className="relative z-10 py-3 space-y-3 text-center"
                onClick={(e) => e.stopPropagation()}
              >
                <div>
                  <p lang="en" className="text-lg font-extrabold text-accent">
                    {currentCard.term}
                  </p>
                  {currentCard.ipa && (
                    <p className="font-mono text-xs text-ink-muted">{currentCard.ipa}</p>
                  )}
                  <p className="text-xl font-bold text-ink mt-1">{currentCard.meaningVi}</p>
                </div>

                {currentCard.exampleEn && (
                  <div className="p-3 rounded-xl bg-surface border border-hairline text-xs text-ink-secondary space-y-1">
                    <p className="italic">
                      “{showFullExample || !hasBlank ? currentCard.exampleEn : maskedExample}”
                    </p>
                    {hasBlank && (
                      <button
                        type="button"
                        onClick={() => setShowFullExample((s) => !s)}
                        className="text-[11px] font-semibold text-accent hover:underline cursor-pointer"
                      >
                        {showFullExample ? 'Ẩn từ khóa' : 'Hiện đủ câu'}
                      </button>
                    )}
                  </div>
                )}

                <div className="max-w-md mx-auto flex items-center gap-2">
                  <input
                    type="text"
                    value={recallInput}
                    onChange={(e) => {
                      setRecallInput(e.target.value);
                      setRecallChecked(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setRecallChecked(true);
                        if (isRecallExactMatch(currentCard.term, recallInput)) {
                          playPronunciation(currentCard.term, currentCard.audioUrl);
                        }
                      }
                    }}
                    placeholder="Gõ lại từ tiếng Anh rồi nhấn Enter..."
                    className={cn(
                      'flex-1 px-3 py-1.5 rounded-lg border bg-surface font-mono text-xs text-ink',
                      recallChecked
                        ? exact
                          ? 'border-emerald-500'
                          : 'border-amber-500'
                        : 'border-hairline',
                    )}
                  />
                  <Button type="button" variant="secondary" size="sm" onClick={() => setRecallChecked(true)}>
                    Kiểm tra
                  </Button>
                </div>
                {recallChecked && (
                  <p className={cn('text-[11px] font-mono', exact ? 'text-emerald-600 font-semibold' : 'text-ink-muted')}>
                    {exact ? '✓ Chính xác!' : `Đáp án đúng: ${currentCard.term}`}
                  </p>
                )}
              </div>
            )}

            <p className="text-center text-xs text-ink-muted pointer-events-none">
              {flipped ? 'Bấm vùng trống để lật lại' : 'Bấm thẻ hoặc nhấn Space để xem đáp án'}
            </p>
          </div>

          <div className="space-y-2">
            {!flipped && (
              <p className="flex items-center justify-center gap-1.5 text-xs text-ink-muted">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Lật thẻ (Space) để mở khóa đánh giá SRS</span>
              </p>
            )}
            <div className={cn('grid grid-cols-2 sm:grid-cols-4 gap-2', !flipped && 'opacity-55')}>
              {ratingButtons.map((btn) => (
                <Button
                  key={btn.key}
                  type="button"
                  variant={btn.tone}
                  size="sm"
                  className="flex-col h-auto py-2.5 gap-0.5"
                  disabled={!flipped || saving}
                  onClick={() => void handleRate(btn.key)}
                >
                  <span className="font-bold">
                    [{btn.shortcut}] {btn.label}
                  </span>
                  <span className="font-mono text-[11px] opacity-85">{btn.hint}</span>
                </Button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-hairline">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={idx === 0}
              onClick={() => {
                setIdx((i) => Math.max(0, i - 1));
                setFlipped(false);
              }}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>Thẻ trước</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setIdx(0);
                setFlipped(false);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Từ đầu</span>
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                setIdx((i) => (i + 1) % cards.length);
                setFlipped(false);
              }}
            >
              <span>Thẻ tiếp theo</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          {allSeen && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-ink">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                <span>Đã hoàn thành Bước 1 (Học thẻ · +1★)</span>
              </span>
              {onStartLessonExercise && (
                <Button type="button" size="sm" onClick={onStartLessonExercise}>
                  <span>Làm Bước 2: Bài tập</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
