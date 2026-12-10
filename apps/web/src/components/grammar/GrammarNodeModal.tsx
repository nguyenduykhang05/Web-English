import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  Lightbulb,
  Lock,
  Maximize2,
  Minimize2,
  NotebookPen,
  Play,
  ShieldAlert,
  Sparkles,
  Star,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type { GrammarAnswerItem, GrammarStarTier } from '@webenglish/shared';
import {
  abandonGrammarPractice,
  checkGrammarAnswer,
  fetchGrammarNodeDetail,
  submitGrammarNodePractice,
  type GrammarCheckAnswerResultDto,
  type GrammarNodeDetailDto,
  type GrammarPracticeResultDto,
} from '@/lib/grammarApi';
import {
  formatSecondsClock,
  isQuestionAnswered,
  starTierStatusText,
} from '@/lib/grammarHelpers';
import { useUIStore } from '@/stores/useUIStore';
import { StudyScratchpad } from '@/components/practice/StudyScratchpad';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { GrammarQuestionCard } from './GrammarQuestionCard';
import { cn } from '@/lib/utils';

interface GrammarNodeModalProps {
  slug: string | null;
  nextNodeSlug?: string | null;
  onClose: () => void;
  onProgressUpdated: () => Promise<void> | void;
  onOpenNode: (slug: string) => void;
}

type ModalView = 'overview' | 'theory' | 'practice' | 'summary';

function playFeedbackTone(ok: boolean, enabled: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = ok ? 660 : 240;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch {
    // ignore audio context errors in restricted browsers
  }
}

export function GrammarNodeModal({
  slug,
  nextNodeSlug,
  onClose,
  onProgressUpdated,
  onOpenNode,
}: GrammarNodeModalProps) {
  const { zenMode, setZenMode, lang } = useUIStore();
  const [detail, setDetail] = useState<GrammarNodeDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState<ModalView>('overview');
  const [selectedTier, setSelectedTier] = useState<GrammarStarTier>(1);

  // Single-question player state
  const [questionIdx, setQuestionIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, GrammarAnswerItem>>({});
  const [checkedMap, setCheckedMap] = useState<Record<string, GrammarCheckAnswerResultDto>>({});
  const [secondsLeft, setSecondsLeft] = useState(45);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [strictBlocked, setStrictBlocked] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [result, setResult] = useState<GrammarPracticeResultDto | null>(null);

  const theoryChecklistRef = useRef<Record<number, boolean>>({});
  const [checklist, setChecklist] = useState<Record<number, boolean>>({});

  const loadNode = useCallback(async (targetSlug: string) => {
    setLoading(true);
    setError('');
    const res = await fetchGrammarNodeDetail(targetSlug);
    setLoading(false);
    if (!res.ok) {
      setError(res.message || 'Không tải được chủ điểm ngữ pháp');
      setDetail(null);
      return;
    }
    setDetail(res.data);
    const preferredTier: GrammarStarTier =
      res.data.starsEarned === 0 ? 1 : res.data.starsEarned === 1 ? 2 : 3;
    setSelectedTier(preferredTier);
    setAnswers({});
    setCheckedMap({});
    setResult(null);
    setStrictBlocked(false);
    setQuestionIdx(0);
    setChecklist({});
    theoryChecklistRef.current = {};
  }, []);

  useEffect(() => {
    if (!slug) {
      setDetail(null);
      setResult(null);
      setScratchpadOpen(false);
      setZenMode(false);
      return;
    }
    setView('overview');
    void loadNode(slug);
  }, [slug, loadNode, setZenMode]);

  const activeTierObj = detail?.tiers.find((t) => t.starLevel === selectedTier);
  const questions = useMemo(() => activeTierObj?.questions ?? [], [activeTierObj]);
  const currentQuestion = questions[questionIdx];
  const currentChecked = currentQuestion ? checkedMap[currentQuestion.id] : undefined;
  const currentAnswer = currentQuestion ? answers[currentQuestion.id] : undefined;

  const startPracticeRun = useCallback(
    (tierLevel: GrammarStarTier) => {
      const targetTier = detail?.tiers.find((t) => t.starLevel === tierLevel);
      if (!targetTier || !targetTier.unlocked) return;
      setSelectedTier(tierLevel);
      setQuestionIdx(0);
      setAnswers({});
      setCheckedMap({});
      setResult(null);
      setStrictBlocked(false);
      setSecondsLeft(targetTier.timePerQuestionSec || 45);
      setView('practice');
    },
    [detail],
  );

  const handleCheckCurrent = useCallback(
    async (overrideAnswer?: GrammarAnswerItem) => {
      if (!slug || !currentQuestion || currentChecked || checking || strictBlocked) return;
      const payloadAnswer = overrideAnswer ?? currentAnswer;
      if (!isQuestionAnswered(currentQuestion, payloadAnswer)) return;

      setChecking(true);
      setError('');
      const res = await checkGrammarAnswer(slug, {
        starLevel: selectedTier,
        questionId: currentQuestion.id,
        selectedIndex: payloadAnswer?.selectedIndex,
        textAnswer: payloadAnswer?.textAnswer,
      });
      setChecking(false);

      if (!res.ok) {
        setError(res.message || 'Không kiểm tra được đáp án');
        return;
      }

      playFeedbackTone(res.data.isCorrect, soundOn);
      setCheckedMap((prev) => ({ ...prev, [currentQuestion.id]: res.data }));

      if (res.data.strictFailed) {
        setStrictBlocked(true);
        const checkedValues = Object.values(checkedMap);
        const correctSoFar = checkedValues.filter((item) => item.isCorrect).length;
        void abandonGrammarPractice(slug, {
          starLevel: selectedTier,
          answeredCount: checkedValues.length + 1,
          correctCount: correctSoFar,
          totalCount: Math.max(1, questions.length),
          reason: 'strict_mistake',
        });
      }
    },
    [
      slug,
      currentQuestion,
      currentChecked,
      checking,
      strictBlocked,
      currentAnswer,
      selectedTier,
      soundOn,
      checkedMap,
      questions.length,
    ],
  );

  const handleFinishPractice = useCallback(async () => {
    if (!slug || !activeTierObj || submitting) return;
    setSubmitting(true);
    setError('');
    const ordered = questions.map((q) => answers[q.id] ?? { questionId: q.id });
    const res = await submitGrammarNodePractice(slug, {
      starLevel: selectedTier,
      answers: ordered,
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.message || 'Không thể lưu kết quả luyện tập');
      return;
    }
    setResult(res.data);
    setView('summary');
    const refreshed = await fetchGrammarNodeDetail(slug);
    if (refreshed.ok) setDetail(refreshed.data);
    await onProgressUpdated();
  }, [slug, activeTierObj, submitting, questions, answers, selectedTier, onProgressUpdated]);

  const handleAdvanceNext = useCallback(() => {
    if (!currentChecked || strictBlocked) return;
    if (questionIdx + 1 < questions.length) {
      const nextIdx = questionIdx + 1;
      setQuestionIdx(nextIdx);
      setSecondsLeft(activeTierObj?.timePerQuestionSec ?? 45);
    } else {
      void handleFinishPractice();
    }
  }, [
    currentChecked,
    strictBlocked,
    questionIdx,
    questions.length,
    activeTierObj?.timePerQuestionSec,
    handleFinishPractice,
  ]);

  const handleExitPractice = useCallback(() => {
    if (slug && view === 'practice' && !strictBlocked) {
      const checkedValues = Object.values(checkedMap);
      if (checkedValues.length > 0 && checkedValues.length < questions.length) {
        const correctCount = checkedValues.filter((item) => item.isCorrect).length;
        void abandonGrammarPractice(slug, {
          starLevel: selectedTier,
          answeredCount: checkedValues.length,
          correctCount,
          totalCount: Math.max(1, questions.length),
          reason: 'exit',
        });
      }
    }
    setZenMode(false);
    setView('overview');
  }, [slug, view, strictBlocked, checkedMap, questions.length, selectedTier, setZenMode]);

  // Per-question countdown timer
  useEffect(() => {
    if (view !== 'practice' || !currentQuestion || currentChecked || strictBlocked) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [view, currentQuestion, currentChecked, strictBlocked]);

  // Handle timeout when secondsLeft reaches 0
  useEffect(() => {
    if (
      view !== 'practice' ||
      secondsLeft !== 0 ||
      !currentQuestion ||
      currentChecked ||
      strictBlocked ||
      checking
    ) {
      return;
    }

    const timeoutAnswer: GrammarAnswerItem =
      currentQuestion.type === 'mcq' || currentQuestion.type === 'error_correction'
        ? { questionId: currentQuestion.id, selectedIndex: 5 }
        : { questionId: currentQuestion.id, textAnswer: '' };

    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: timeoutAnswer }));
    if (slug) {
      void checkGrammarAnswer(slug, {
        starLevel: selectedTier,
        questionId: currentQuestion.id,
        selectedIndex: timeoutAnswer.selectedIndex,
        textAnswer: timeoutAnswer.textAnswer,
      }).then((res) => {
        if (!res.ok) return;
        playFeedbackTone(false, soundOn);
        setCheckedMap((prev) => ({ ...prev, [currentQuestion.id]: res.data }));
        if (res.data.strictFailed) {
          setStrictBlocked(true);
          const checkedValues = Object.values(checkedMap);
          void abandonGrammarPractice(slug, {
            starLevel: selectedTier,
            answeredCount: checkedValues.length + 1,
            correctCount: checkedValues.filter((c) => c.isCorrect).length,
            totalCount: Math.max(1, questions.length),
            reason: 'strict_mistake',
          });
        }
      });
    }
  }, [
    view,
    secondsLeft,
    currentQuestion,
    currentChecked,
    strictBlocked,
    checking,
    slug,
    selectedTier,
    soundOn,
    checkedMap,
    questions.length,
  ]);

  // Keyboard shortcuts (1-4 / A-D to select & check, Enter to advance)
  useEffect(() => {
    if (view !== 'practice' || !currentQuestion) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (currentChecked && !strictBlocked && event.key === 'Enter') {
        event.preventDefault();
        handleAdvanceNext();
        return;
      }

      if (
        !currentChecked &&
        !strictBlocked &&
        (currentQuestion.type === 'mcq' || currentQuestion.type === 'error_correction') &&
        currentQuestion.options
      ) {
        const keyMap: Record<string, number> = {
          '1': 0,
          '2': 1,
          '3': 2,
          '4': 3,
          a: 0,
          b: 1,
          c: 2,
          d: 3,
        };
        const idx = keyMap[event.key.toLowerCase()];
        if (typeof idx === 'number' && idx < currentQuestion.options.length) {
          event.preventDefault();
          const nextAns: GrammarAnswerItem = {
            questionId: currentQuestion.id,
            selectedIndex: idx,
          };
          setAnswers((prev) => ({ ...prev, [currentQuestion.id]: nextAns }));
          void handleCheckCurrent(nextAns);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    view,
    currentQuestion,
    currentChecked,
    strictBlocked,
    handleAdvanceNext,
    handleCheckCurrent,
  ]);

  const title = detail
    ? `${detail.node.cefrLevel} · ${detail.node.titleVi}`
    : 'Chủ điểm Ngữ pháp';

  const handleModalClose = () => {
    setZenMode(false);
    setScratchpadOpen(false);
    onClose();
  };

  return (
    <>
      <Modal
        isOpen={Boolean(slug)}
        onClose={handleModalClose}
        title={title}
        subtitle={
          detail
            ? `${detail.node.titleEn} · ${starTierStatusText(detail.starsEarned)}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {loading && <LoadingSkeleton rows={4} />}
        {!loading && error && (
          <ErrorNotice message={error} onRetry={() => slug && void loadNode(slug)} />
        )}

        {!loading && detail && (
          <div className="space-y-5">
            {/* View 1: Overview & 3 Free Difficulty Tiers */}
            {view === 'overview' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-ink-secondary">
                    <Badge tone="neutral">Bài {String(detail.node.order).padStart(2, '0')}</Badge>
                    <span>{detail.node.summaryVi}</span>
                  </div>
                  <div
                    className="grammar-stars-row"
                    aria-label={`Đã đạt ${detail.starsEarned} trên 3 sao`}
                  >
                    {[1, 2, 3].map((star) => (
                      <Star
                        key={star}
                        size={19}
                        className={
                          star <= detail.starsEarned ? 'grammar-star-filled' : 'grammar-star-empty'
                        }
                      />
                    ))}
                  </div>
                </div>

                {!detail.unlocked ? (
                  <div className="p-4 rounded-2xl border border-hairline bg-subtle flex items-start gap-3">
                    <Lock className="h-5 w-5 text-ink-secondary shrink-0 mt-0.5" />
                    <div className="text-sm text-ink-secondary">
                      <strong className="block text-ink">Chủ điểm này đang khóa</strong>
                      <span>{detail.lockReason}</span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-ink">
                          Chọn mức độ thử sức (mở tự do cả 3 mức)
                        </h3>
                        <span className="text-xs text-ink-muted">
                          Làm đúng để nhận 1★ / 2★ / 3★
                        </span>
                      </div>

                      <div className="grammar-tier-grid">
                        {detail.tiers.map((tier) => {
                          const isSelected = selectedTier === tier.starLevel;
                          return (
                            <button
                              key={tier.starLevel}
                              type="button"
                              onClick={() => setSelectedTier(tier.starLevel)}
                              className={cn('grammar-tier-card', isSelected && 'is-selected')}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-extrabold text-ink">
                                  {tier.labelVi}{' '}
                                  <span className="text-amber-500">
                                    {'★'.repeat(tier.starLevel)}
                                    {'☆'.repeat(3 - tier.starLevel)}
                                  </span>
                                </span>
                                {tier.passed ? (
                                  <Badge tone="completed">{tier.bestScore}%</Badge>
                                ) : (
                                  <Badge tone="neutral">{tier.questionCount} câu</Badge>
                                )}
                              </div>
                              <p className="text-xs text-ink-secondary leading-snug">
                                {tier.descriptionVi}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-hairline">
                      <Button variant="secondary" onClick={() => setView('theory')}>
                        <BookOpen size={16} />
                        Đọc Lý thuyết (9 bước)
                      </Button>
                      <Button onClick={() => startPracticeRun(selectedTier)}>
                        <Play size={16} />
                        Làm bài tập · {activeTierObj?.labelVi ?? `Sao ${selectedTier}`}
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}

            {/* View 2: Deep L1-Aware Theory Reader */}
            {view === 'theory' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-hairline">
                  <button
                    type="button"
                    onClick={() => {
                      setZenMode(false);
                      setView('overview');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <ArrowLeft size={14} />
                    Quay lại chọn mức
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setScratchpadOpen(true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-hairline bg-subtle text-xs font-semibold text-ink cursor-pointer"
                    >
                      <NotebookPen size={13} />
                      Sổ tay
                    </button>
                    <button
                      type="button"
                      onClick={() => setZenMode(!zenMode)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-hairline bg-subtle text-xs font-semibold text-ink cursor-pointer"
                    >
                      {zenMode ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                      {zenMode ? 'Thoát Zen' : 'Zen'}
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-2xl border border-accent-border bg-accent-soft space-y-1">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-accent">
                    Trọng tâm &amp; Công thức chính
                  </span>
                  <p lang="en" className="text-sm sm:text-base font-bold text-ink font-mono">
                    {detail.node.theory.formula}
                  </p>
                </div>

                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-ink">Quy tắc &amp; Cách phân tích</h3>
                  <ol className="space-y-2 text-sm text-ink-secondary">
                    {detail.node.theory.rulesVi.map((rule, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 p-2.5 rounded-xl bg-subtle/60 border border-hairline"
                      >
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white text-[11px] font-bold shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-ink">Ví dụ &amp; Giảng giải ngữ cảnh</h3>
                  <div className="grid gap-2">
                    {detail.node.theory.examples.map((ex, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl border border-hairline bg-subtle space-y-0.5"
                      >
                        <p lang="en" className="text-sm font-semibold text-ink">
                          {ex.en}
                        </p>
                        <p className="text-xs text-ink-secondary">{ex.vi}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {detail.node.theory.commonMistakes.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-ink">Đối chiếu &amp; Tự sửa lỗi hay gặp</h3>
                    <div className="grid gap-2">
                      {detail.node.theory.commonMistakes.map((mistake, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl border border-hairline bg-surface space-y-1 text-xs"
                        >
                          <p className="text-red-600 line-through" lang="en">
                            Chưa đúng: {mistake.wrong}
                          </p>
                          <p className="text-emerald-700 font-semibold" lang="en">
                            Đã sửa: {mistake.right}
                          </p>
                          <p className="text-ink-secondary">{mistake.whyVi}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-3.5 rounded-2xl border border-hairline bg-subtle flex items-start gap-2.5 text-xs text-ink-secondary">
                  <Lightbulb size={16} className="text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-ink">Mẹo ghi nhớ 1-1: </strong>
                    {detail.node.theory.tipVi}
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl border border-hairline bg-surface space-y-2">
                  <strong className="block text-xs uppercase tracking-wide text-ink-secondary">
                    Tự kiểm tra trước khi làm bài
                  </strong>
                  {[
                    'Tôi nắm được công thức khẳng định / phủ định / câu hỏi.',
                    'Tôi hiểu rõ dấu hiệu nhận biết hoặc hoàn cảnh sử dụng.',
                    'Tôi đã đọc phần lỗi thường gặp để tránh dịch từng từ từ tiếng Việt.',
                  ].map((item, idx) => (
                    <label
                      key={idx}
                      className="flex items-center gap-2 text-xs text-ink cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(checklist[idx])}
                        onChange={(e) => {
                          const next = { ...checklist, [idx]: e.target.checked };
                          theoryChecklistRef.current = next;
                          setChecklist(next);
                        }}
                      />
                      <span>{item}</span>
                    </label>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <span className="text-xs text-ink-secondary">
                    Ngưỡng đạt: {activeTierObj?.passThreshold ?? 75}% ({activeTierObj?.labelVi})
                  </span>
                  <Button onClick={() => startPracticeRun(selectedTier)}>
                    Hoàn thành lý thuyết · Làm bài {activeTierObj?.labelVi}
                    <ArrowRight size={16} />
                  </Button>
                </div>
              </div>
            )}

            {/* View 3: Single-Question Practice Player */}
            {view === 'practice' && currentQuestion && activeTierObj && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-hairline">
                  <button
                    type="button"
                    onClick={handleExitPractice}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <ArrowLeft size={14} />
                    Thoát
                  </button>

                  <div className="flex items-center gap-3 text-xs font-bold">
                    <span className="text-ink">
                      CÂU {questionIdx + 1}/{questions.length} · {activeTierObj.labelVi}
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono',
                        secondsLeft <= 8
                          ? 'bg-red-100 text-red-700'
                          : 'bg-accent-soft text-accent',
                      )}
                    >
                      <Clock3 size={12} />
                      {formatSecondsClock(secondsLeft)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSoundOn((v) => !v)}
                      aria-label={soundOn ? 'Tắt âm thanh' : 'Bật âm thanh'}
                      className="p-1.5 rounded-lg border border-hairline bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setScratchpadOpen(true)}
                      aria-label="Mở sổ tay"
                      className="p-1.5 rounded-lg border border-hairline bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      <NotebookPen size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZenMode(!zenMode)}
                      aria-label="Chế độ tập trung Zen"
                      className="p-1.5 rounded-lg border border-hairline bg-subtle text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      {zenMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    </button>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-1.5 rounded-full bg-subtle overflow-hidden">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-300"
                    style={{
                      width: `${Math.round(((questionIdx + (currentChecked ? 1 : 0)) * 100) / Math.max(1, questions.length))}%`,
                    }}
                  />
                </div>

                <GrammarQuestionCard
                  index={questionIdx}
                  question={currentQuestion}
                  answer={currentAnswer}
                  disabled={Boolean(currentChecked) || strictBlocked}
                  enableWordLookup
                  cefrLevel={detail.node.cefrLevel}
                  contextTitle={detail.node.titleVi}
                  onChange={(next) =>
                    setAnswers((prev) => ({
                      ...prev,
                      [currentQuestion.id]: next,
                    }))
                  }
                  onSelectChoice={(optIdx) => {
                    const nextAns: GrammarAnswerItem = {
                      questionId: currentQuestion.id,
                      selectedIndex: optIdx,
                    };
                    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: nextAns }));
                    void handleCheckCurrent(nextAns);
                  }}
                  onSubmitTextEnter={() => void handleCheckCurrent()}
                />

                {(currentQuestion.type === 'mcq' || currentQuestion.type === 'error_correction') &&
                  !currentChecked && (
                    <p className="text-[11px] text-ink-muted">
                      Mẹo nhanh: Bấm trực tiếp vào từ tiếng Anh trong câu để tra nghĩa, hoặc dùng phím 1–4 / A–D.
                    </p>
                  )}

                {!currentChecked &&
                  (currentQuestion.type === 'fill_blank' ||
                    currentQuestion.type === 'word_order') && (
                    <div className="flex justify-end">
                      <Button
                        disabled={checking || !isQuestionAnswered(currentQuestion, currentAnswer)}
                        onClick={() => void handleCheckCurrent()}
                      >
                        {checking ? 'Đang kiểm tra...' : 'Kiểm tra đáp án'}
                      </Button>
                    </div>
                  )}

                {currentChecked && (
                  <div
                    className={cn(
                      'p-4 rounded-2xl border space-y-2 text-xs',
                      currentChecked.isCorrect
                        ? 'border-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-red-300 bg-red-50/70 dark:bg-red-950/30',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-extrabold text-sm">
                        {currentChecked.isCorrect ? (
                          <>
                            <CheckCircle2 size={18} className="text-emerald-600" />
                            <span className="text-emerald-700">Chính xác!</span>
                          </>
                        ) : (
                          <>
                            <XCircle size={18} className="text-red-600" />
                            <span className="text-red-700">
                              {currentChecked.strictFailed
                                ? 'Chưa đúng — Chế độ Khó yêu cầu 100% chính xác!'
                                : 'Chưa đúng'}
                            </span>
                          </>
                        )}
                      </div>
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-ink-muted">
                        GIẢI THÍCH
                      </span>
                    </div>

                    {!currentChecked.isCorrect && (
                      <p>
                        Đáp án đúng:{' '}
                        <strong lang="en" className="text-emerald-700">
                          {currentChecked.correctAnswer}
                        </strong>
                      </p>
                    )}

                    <p className="text-sm text-ink-secondary">{currentChecked.explanationVi}</p>

                    <div className="flex justify-end pt-1">
                      {currentChecked.strictFailed ? (
                        <Button
                          onClick={() => {
                            setStrictBlocked(false);
                            setView('theory');
                          }}
                        >
                          <BookOpen size={15} />
                          Quay lại ôn Lý thuyết
                        </Button>
                      ) : (
                        <Button disabled={submitting} onClick={handleAdvanceNext}>
                          {submitting
                            ? 'Đang lưu kết quả...'
                            : questionIdx + 1 < questions.length
                              ? 'Câu tiếp theo'
                              : 'Hoàn tất & Lưu sao'}
                          <ArrowRight size={15} />
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* View 4: Graded Summary */}
            {view === 'summary' && result && (
              <div className="space-y-4">
                <div
                  className={cn(
                    'p-4 rounded-2xl border space-y-2',
                    result.passed
                      ? 'border-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-amber-300 bg-amber-50/70 dark:bg-amber-950/30',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      {result.passed ? (
                        <Trophy className="h-6 w-6 text-amber-500" />
                      ) : (
                        <ShieldAlert className="h-6 w-6 text-amber-600" />
                      )}
                      <div>
                        <h3 className="text-base font-extrabold text-ink">
                          {result.passed
                            ? `Hoàn thành! Bạn đạt ${result.scorePercent}% (${result.correctCount}/${result.totalCount} câu)`
                            : `Bạn đạt ${result.scorePercent}% (${result.correctCount}/${result.totalCount} câu) — Cần ≥ ${result.passThreshold}%`}
                        </h3>
                        <p className="text-xs text-ink-secondary">
                          Số sao hiện tại: {result.starsEarned}/3★ · +{result.xpEarned} XP · Chuỗi{' '}
                          {result.currentStreakDays} ngày
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => startPracticeRun(selectedTier)}>
                        Làm lại
                      </Button>
                      {result.passed && selectedTier < 3 && (
                        <Button
                          size="sm"
                          onClick={() => startPracticeRun((selectedTier + 1) as GrammarStarTier)}
                        >
                          <Sparkles size={14} />
                          Thử mức {selectedTier === 1 ? 'Vừa (2★)' : 'Khó (3★)'}
                        </Button>
                      )}
                      {result.passed && (result.unlockedNextNodeSlug || nextNodeSlug) && (
                        <Button
                          size="sm"
                          onClick={() =>
                            onOpenNode((result.unlockedNextNodeSlug || nextNodeSlug)!)
                          }
                        >
                          Sang nút tiếp theo
                          <ArrowRight size={14} />
                        </Button>
                      )}
                    </div>
                  </div>

                  {result.unlockedLevel && (
                    <div className="pt-1 text-xs font-bold text-accent">
                      Chúc mừng! Hoàn thành 6/6 nút cấp độ {result.cefrLevel} — đã mở khóa cấp độ{' '}
                      {result.unlockedLevel}!
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  {result.details.map((item, idx) => (
                    <div
                      key={item.questionId}
                      className={cn(
                        'p-3 rounded-xl border text-xs space-y-1',
                        item.isCorrect
                          ? 'border-emerald-200 bg-surface'
                          : 'border-red-200 bg-surface',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <strong className="text-ink">
                          Câu {idx + 1}: {item.prompt}
                        </strong>
                        {item.isCorrect ? (
                          <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                        ) : (
                          <XCircle size={15} className="text-red-500 shrink-0" />
                        )}
                      </div>
                      <p>
                        Bạn chọn:{' '}
                        <strong
                          lang="en"
                          className={item.isCorrect ? 'text-emerald-700' : 'text-red-600'}
                        >
                          {item.userAnswer || '(Trống)'}
                        </strong>
                        {!item.isCorrect && (
                          <>
                            {' '}
                            · Đáp án đúng:{' '}
                            <strong lang="en" className="text-emerald-700">
                              {item.correctAnswer}
                            </strong>
                          </>
                        )}
                      </p>
                      <p className="text-ink-secondary">{item.explanationVi}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <StudyScratchpad
        storageKey={`we-grammar-note:${slug ?? 'general'}`}
        contextTitle={detail?.node.titleVi ?? 'Ghi chú ngữ pháp'}
        open={scratchpadOpen}
        onClose={() => setScratchpadOpen(false)}
        lang={lang}
      />
    </>
  );
}
