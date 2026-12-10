import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Highlighter,
  ListChecks,
  Send,
} from 'lucide-react';
import {
  apiJson,
  ensureSessionAccessToken,
  getStoredAuthUser,
  type ApiHomeworkDto,
} from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { MascotSvg } from '@/layout/PublicLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import './homeworkRoom.css';

type HomeworkQuestion = ApiHomeworkDto['questions'][number];

interface NumberedQuestion {
  order: number;
  question: HomeworkQuestion;
}

interface HomeworkPart {
  partNumber: number;
  title: string;
  passage?: string;
  wordBank?: string[];
  items: NumberedQuestion[];
}

type RoomPhase = 'intro' | 'doing' | 'review';

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(safe / 60)).padStart(2, '0');
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function buildHomeworkParts(hw: ApiHomeworkDto): HomeworkPart[] {
  const questions = hw.questions ?? [];
  if (questions.length === 0) {
    return [
      {
        partNumber: 1,
        title: hw.title,
        items: [],
      },
    ];
  }

  const hasExplicitParts = questions.some((q) => typeof q.partNumber === 'number');
  const map = new Map<number, NumberedQuestion[]>();

  questions.forEach((question, index) => {
    const order = index + 1;
    let pNum = 1;
    if (hasExplicitParts) {
      pNum = question.partNumber ?? 1;
    } else if (
      questions.some((q) => Boolean(q.passage || q.wordBank?.length)) &&
      !question.passage &&
      !question.wordBank?.length &&
      question.type === 'multiple_choice'
    ) {
      pNum = 2;
    }
    const bucket = map.get(pNum) ?? [];
    bucket.push({ order, question });
    map.set(pNum, bucket);
  });

  return Array.from(map.entries())
    .sort(([a], [b]) => a - b)
    .map(([partNumber, items]) => {
      const withMeta = items.find((it) => it.question.partTitle || it.question.passage || it.question.wordBank?.length);
      const passageItem = items.find((it) => Boolean(it.question.passage));
      const wordBankItem = items.find((it) => Boolean(it.question.wordBank?.length));
      return {
        partNumber,
        title:
          withMeta?.question.partTitle ??
          (passageItem?.question.passage
            ? 'Fill in the blank with a suitable word'
            : `Part ${partNumber}`),
        passage: passageItem?.question.passage,
        wordBank: wordBankItem?.question.wordBank,
        items,
      };
    });
}

function renderTextWithHighlights(
  text: string,
  highlights: string[],
  onRemoveHighlight: (phrase: string) => void,
) {
  if (!text || highlights.length === 0) return text;
  const escaped = highlights
    .filter((h) => h.trim().length > 0)
    .sort((a, b) => b.length - a.length)
    .map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return text;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const segments = text.split(regex);
  return segments.map((seg, idx) => {
    const matched = highlights.find((h) => h.toLowerCase() === seg.toLowerCase());
    if (matched) {
      return (
        <mark
          key={`${idx}-${seg}`}
          className="hwr-hl"
          title="Bấm để bỏ highlight"
          onClick={(e) => {
            e.stopPropagation();
            onRemoveHighlight(matched);
          }}
        >
          {seg}
        </mark>
      );
    }
    return <Fragment key={idx}>{seg}</Fragment>;
  });
}

export default function HomeworkRoomPage() {
  const { homeworkId } = useParams<{ homeworkId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useUIStore();
  const authUser = getStoredAuthUser();

  const [homework, setHomework] = useState<ApiHomeworkDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [phase, setPhase] = useState<RoomPhase>('intro');
  const [activePartNumber, setActivePartNumber] = useState<number>(1);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [focusedQuestionId, setFocusedQuestionId] = useState<string | null>(null);
  const [pendingScrollQuestionId, setPendingScrollQuestionId] = useState<string | null>(null);

  const [highlightMode, setHighlightMode] = useState(false);
  const [highlightsByPart, setHighlightsByPart] = useState<Record<number, string[]>>({});
  const [secondsLeft, setSecondsLeft] = useState<number>(30 * 60);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const passageContainerRef = useRef<HTMLDivElement | null>(null);

  const loadHomeworkItem = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const token = await ensureSessionAccessToken();
    if (!token) {
      navigate('/auth/login', { replace: true });
      return;
    }

    const res = await apiJson<ApiHomeworkDto[]>('/api/v1/curriculum/homework');
    if (!res.ok) {
      setLoadError(res.message || 'Không tải được danh sách bài tập.');
      setLoading(false);
      return;
    }

    const target = res.data.find((h) => h.id === homeworkId);
    if (!target) {
      setLoadError('Không tìm thấy bài tập này hoặc bạn không có quyền truy cập.');
      setLoading(false);
      return;
    }

    setHomework(target);
    setNote(target.submittedNote ?? '');
    setAnswers(
      Object.fromEntries((target.submittedAnswers ?? []).map((a) => [a.questionId, a.answer])),
    );

    const parts = buildHomeworkParts(target);
    setActivePartNumber(parts[0]?.partNumber ?? 1);
    setFocusedQuestionId(parts[0]?.items[0]?.question.id ?? null);

    const mins = target.durationMinutes ?? (target.questions.length >= 10 ? 30 : 15);
    setSecondsLeft(mins * 60);

    if (target.status === 'submitted' || target.status === 'graded') {
      setPhase('review');
    } else {
      setPhase('intro');
    }
    setLoading(false);
  }, [homeworkId, navigate]);

  useEffect(() => {
    void loadHomeworkItem();
  }, [loadHomeworkItem]);

  useEffect(() => {
    if (phase !== 'doing') return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const parts = useMemo(() => (homework ? buildHomeworkParts(homework) : []), [homework]);
  const activePart = useMemo(
    () => parts.find((p) => p.partNumber === activePartNumber) ?? parts[0] ?? null,
    [parts, activePartNumber],
  );
  const activePartIdx = parts.findIndex((p) => p.partNumber === activePart?.partNumber);

  useEffect(() => {
    if (!pendingScrollQuestionId) return;
    const el = document.querySelector(`[data-question-id="${pendingScrollQuestionId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setPendingScrollQuestionId(null);
    }
  }, [activePartNumber, pendingScrollQuestionId]);

  const totalQuestions = homework?.questions.length ?? 0;
  const answeredCount = useMemo(() => {
    if (!homework) return 0;
    return homework.questions.filter((q) => Boolean(answers[q.id]?.trim())).length;
  }, [homework, answers]);

  const durationMinutes =
    homework?.durationMinutes ?? (totalQuestions >= 10 ? 30 : 15);

  const readOnly = phase === 'review' || homework?.status === 'graded' || homework?.status === 'submitted';

  const canSubmit = useMemo(() => {
    if (!homework || readOnly) return false;
    if (homework.questions.length === 0) {
      return Boolean(note.trim());
    }
    if (homework.homeworkType === 'multiple_choice' && homework.questions.every((q) => q.type === 'multiple_choice')) {
      return homework.questions.every((q) => Boolean(answers[q.id]?.trim()));
    }
    return answeredCount > 0 || Boolean(note.trim());
  }, [homework, readOnly, note, answers, answeredCount]);

  const handlePassageMouseUp = () => {
    if (!highlightMode || !activePart || !passageContainerRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const raw = sel.toString().replace(/\s+/g, ' ').trim();
    if (raw.length < 2 || raw.length > 180) return;
    const anchorNode = sel.anchorNode;
    if (!anchorNode || !passageContainerRef.current.contains(anchorNode)) return;
    // Ignore selections across blank tokens like "(1)"
    if (/\(\d+\)/.test(raw)) {
      sel.removeAllRanges();
      return;
    }
    setHighlightsByPart((prev) => {
      const current = prev[activePart.partNumber] ?? [];
      if (current.some((item) => item.toLowerCase() === raw.toLowerCase())) return prev;
      return {
        ...prev,
        [activePart.partNumber]: [...current, raw],
      };
    });
    sel.removeAllRanges();
  };

  const removeHighlight = (phrase: string) => {
    if (!activePart) return;
    setHighlightsByPart((prev) => ({
      ...prev,
      [activePart.partNumber]: (prev[activePart.partNumber] ?? []).filter((p) => p !== phrase),
    }));
  };

  const handleWordBankClick = (word: string) => {
    if (!activePart || readOnly) return;
    const targetId =
      activePart.items.find((it) => it.question.id === focusedQuestionId)?.question.id ??
      activePart.items.find((it) => !answers[it.question.id]?.trim())?.question.id ??
      activePart.items[0]?.question.id;
    if (!targetId) return;
    setAnswers((prev) => ({ ...prev, [targetId]: word }));
    const curIdx = activePart.items.findIndex((it) => it.question.id === targetId);
    const nextItem = activePart.items.slice(curIdx + 1).find((it) => !answers[it.question.id]?.trim());
    if (nextItem) {
      setFocusedQuestionId(nextItem.question.id);
    }
  };

  const handleJumpToQuestion = (partNumber: number, questionId: string) => {
    setActivePartNumber(partNumber);
    setFocusedQuestionId(questionId);
    setPendingScrollQuestionId(questionId);
  };

  const handleSubmitHomework = async () => {
    if (!homework || submitting || readOnly) return;
    setSubmitting(true);
    const res = await apiJson<ApiHomeworkDto>(`/api/v1/curriculum/homework/${homework.id}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        note: note.trim() || undefined,
        audioUrl: homework.audioUrl,
        answers: Object.entries(answers)
          .filter(([, val]) => val.trim().length > 0)
          .map(([questionId, answer]) => ({ questionId, answer })),
      }),
    });
    setSubmitting(false);
    setConfirmOpen(false);
    if (!res.ok) {
      pushToast({
        tone: 'danger',
        title: 'Chưa nộp được bài',
        description: res.message,
      });
      return;
    }
    setHomework(res.data);
    setPhase('review');
    pushToast({
      tone: 'success',
      title: 'Đã nộp bài tập thành công',
      description: res.data.title,
    });
  };

  const renderPassageWithBlanks = (part: HomeworkPart) => {
    if (!part.passage) return null;
    const highlights = highlightsByPart[part.partNumber] ?? [];
    const paragraphs = part.passage.split(/\n+/).filter(Boolean);

    return (
      <div
        ref={passageContainerRef}
        onMouseUp={handlePassageMouseUp}
        className={`hwr-passage-body ${highlightMode ? 'hwr-passage-body--hl-mode' : ''}`}
      >
        {paragraphs.map((para, pIdx) => {
          const tokens = para.split(/(\(\d+\)(?:\s*_+)?)/g);
          return (
            <p key={pIdx}>
              {tokens.map((tok, tIdx) => {
                const match = tok.match(/^\((\d+)\)/);
                if (match) {
                  const blankOrder = Number(match[1]);
                  const matchedItem =
                    part.items.find((it) => it.order === blankOrder) ??
                    part.items[blankOrder - 1];
                  const val = matchedItem ? answers[matchedItem.question.id] : '';
                  return (
                    <button
                      key={`${pIdx}-${tIdx}`}
                      type="button"
                      onClick={() => {
                        if (matchedItem) handleJumpToQuestion(part.partNumber, matchedItem.question.id);
                      }}
                      className="hwr-blank-inline bg-transparent border-x-0 border-t-0 cursor-pointer"
                      title={`Câu ${blankOrder}`}
                    >
                      <span>({blankOrder})</span>
                      <span>{val?.trim() || '______'}</span>
                    </button>
                  );
                }
                return (
                  <Fragment key={`${pIdx}-${tIdx}`}>
                    {renderTextWithHighlights(tok, highlights, removeHighlight)}
                  </Fragment>
                );
              })}
            </p>
          );
        })}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="hwr-shell p-6 max-w-4xl mx-auto">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  if (loadError || !homework) {
    return (
      <div className="hwr-shell p-6 max-w-2xl mx-auto justify-center gap-4">
        <ErrorNotice
          message={loadError || 'Không tìm thấy bài tập.'}
          onRetry={() => void loadHomeworkItem()}
        />
        <div>
          <Link to="/student/booking?tab=homework" className="hwr-chip-btn">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Quay lại danh sách bài tập</span>
          </Link>
        </div>
      </div>
    );
  }

  // PHASE 1: INTRO SCREEN (Ebomb / IELTS Start Gate)
  if (phase === 'intro') {
    return (
      <div className="hwr-shell">
        <header className="hwr-header">
          <div className="hwr-header-left">
            <MascotSvg className="w-7 h-7 shrink-0" />
            <div className="min-w-0">
              <p className="hwr-title">{homework.title}</p>
              <p className="hwr-subtitle">
                Bài tập về nhà · {SKILL_LABELS[homework.skillFocus].vi}
              </p>
            </div>
          </div>
          <div className="hwr-header-right">
            <Link to="/student/booking?tab=homework" className="hwr-chip-btn">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Quay lại</span>
            </Link>
          </div>
        </header>

        <main className="hwr-intro-wrap">
          <section className="hwr-intro-panel" aria-label="Thông tin bài tập">
            <div className="hwr-intro-head">
              <span className="hwr-intro-eyebrow">
                {SKILL_LABELS[homework.skillFocus].vi} · {homework.maxScore} điểm
              </span>
              <h1 className="hwr-intro-title">{homework.title}</h1>
              <p className="hwr-intro-desc">{homework.prompt}</p>
            </div>

            <div className="hwr-intro-stats">
              <div className="hwr-intro-stat">
                <Clock className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                <span className="hwr-intro-stat-val">{durationMinutes} phút</span>
                <span className="hwr-intro-stat-lbl">Thời gian làm bài</span>
              </div>
              <div className="hwr-intro-stat">
                <ListChecks className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                <span className="hwr-intro-stat-val">
                  {totalQuestions > 0 ? `${totalQuestions} câu hỏi` : 'Tự luận / Nói'}
                </span>
                <span className="hwr-intro-stat-lbl">Số lượng câu</span>
              </div>
              <div className="hwr-intro-stat">
                <Highlighter className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                <span className="hwr-intro-stat-val">{parts.length} parts</span>
                <span className="hwr-intro-stat-lbl">Cấu trúc bài tập</span>
              </div>
            </div>

            <p className="text-xs text-center text-[var(--text-secondary)]">
              Hãy chọn không gian yên tĩnh để tập trung và nhấn <strong>Bắt đầu làm bài</strong> khi sẵn sàng.
            </p>

            <div className="hwr-intro-actions">
              <Button
                variant="secondary"
                onClick={() => navigate('/student/booking?tab=homework')}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Quay lại</span>
              </Button>
              <Button variant="primary" onClick={() => setPhase('doing')}>
                <span>Bắt đầu làm bài</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  // PHASE 2 & 3: FULL-PAGE EXAM / REVIEW WORKSPACE
  const isSplitPart = Boolean(activePart?.passage || activePart?.wordBank?.length);
  const currentHighlightsCount = activePart
    ? (highlightsByPart[activePart.partNumber]?.length ?? 0)
    : 0;
  const usedWordSet = new Set(
    (activePart?.items ?? [])
      .map((it) => answers[it.question.id]?.trim().toLowerCase())
      .filter(Boolean),
  );
  const isLastPart = activePartIdx === parts.length - 1;

  const renderQuestionRow = ({ order, question: q }: NumberedQuestion) => {
    const val = answers[q.id] ?? '';
    const isGraded = homework.status === 'graded';
    const isCorrect =
      isGraded && q.correctAnswer
        ? val.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase()
        : false;

    return (
      <div
        key={q.id}
        data-question-id={q.id}
        className="hwr-q-row"
      >
        <p id={`hwr-prompt-${q.id}`} className="hwr-q-prompt">
          <span className="hwr-q-num">Câu {order}.</span>
          <span>{q.prompt}</span>
        </p>

        {q.options && q.options.length > 0 ? (
          <div role="radiogroup" aria-labelledby={`hwr-prompt-${q.id}`} className="hwr-options">
            {q.options.map((opt) => {
              const selected = val === opt;
              const isAnswerKey = isGraded && q.correctAnswer === opt;
              const wrongPicked = isGraded && selected && q.correctAnswer && !isAnswerKey;
              return (
                <label
                  key={opt}
                  className={`hwr-option-row ${
                    isAnswerKey
                      ? 'hwr-option-row--correct'
                      : wrongPicked
                        ? 'hwr-option-row--wrong'
                        : selected
                          ? 'hwr-option-row--selected'
                          : ''
                  }`}
                >
                  <input
                    type="radio"
                    name={`hw-${q.id}`}
                    disabled={readOnly || submitting}
                    checked={selected}
                    onChange={() => {
                      setAnswers((prev) => ({ ...prev, [q.id]: opt }));
                      setFocusedQuestionId(q.id);
                    }}
                    className="accent-[var(--primary)]"
                  />
                  <span>{opt}</span>
                </label>
              );
            })}
          </div>
        ) : (
          <input
            type="text"
            aria-labelledby={`hwr-prompt-${q.id}`}
            disabled={readOnly || submitting}
            value={val}
            onFocus={() => setFocusedQuestionId(q.id)}
            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
            placeholder="Nhập đáp án hoặc chọn từ bên trái..."
            className="hwr-input"
          />
        )}

        {isGraded && q.correctAnswer && (
          <p
            className={`text-xs font-medium ${
              isCorrect ? 'text-[var(--success)]' : 'text-[var(--error)]'
            }`}
          >
            {isCorrect ? 'Đúng' : `Chưa đúng · Đáp án chuẩn: ${q.correctAnswer}`}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="hwr-shell hwr-shell--room">
      {/* Top Exam Bar */}
      <header className="hwr-header">
        <div className="hwr-header-left">
          <Link
            to="/student/booking?tab=homework"
            className="hwr-chip-btn"
            title="Quay lại danh sách bài tập"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Danh sách</span>
          </Link>
          <MascotSvg className="w-7 h-7 shrink-0 hidden sm:block" />
          <div className="min-w-0">
            <h1 className="hwr-title" title={homework.title}>
              {homework.title}
            </h1>
            <p className="hwr-subtitle truncate">
              {activePart ? `Part ${activePart.partNumber}: ${activePart.title}` : ''}
            </p>
          </div>
        </div>

        {/* Center: Part Prev / Badge / Next */}
        {parts.length > 1 && activePart && (
          <div className="hwr-header-center">
            <button
              type="button"
              disabled={activePartIdx <= 0}
              onClick={() => setActivePartNumber(parts[activePartIdx - 1].partNumber)}
              aria-label="Part trước"
              className="hwr-chip-btn"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="hwr-part-badge">
              PART {activePart.partNumber} / {parts.length}
            </span>
            <button
              type="button"
              disabled={activePartIdx >= parts.length - 1}
              onClick={() => setActivePartNumber(parts[activePartIdx + 1].partNumber)}
              aria-label="Part tiếp theo"
              className="hwr-chip-btn"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Right: Highlight + Count + Timer + Submit */}
        <div className="hwr-header-right">
          {isSplitPart && !readOnly && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={highlightMode}
                onClick={() => setHighlightMode((v) => !v)}
                className={`hwr-chip-btn ${highlightMode ? 'hwr-chip-btn--active' : ''}`}
                title="Bật chế độ bôi đen Highlight đoạn văn"
              >
                <Highlighter className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden md:inline">
                  {highlightMode ? 'Đang bật Highlight' : 'Bật Highlight'}
                </span>
              </button>
              {currentHighlightsCount > 0 && activePart && (
                <button
                  type="button"
                  onClick={() =>
                    setHighlightsByPart((prev) => ({ ...prev, [activePart.partNumber]: [] }))
                  }
                  className="hwr-chip-btn"
                  title="Xóa tất cả highlight ở Part này"
                >
                  <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {totalQuestions > 0 && (
            <span className="hwr-count" title="Số câu đã trả lời">
              {answeredCount}/{totalQuestions}
            </span>
          )}

          {phase === 'doing' ? (
            <span className={`hwr-timer ${secondsLeft <= 300 ? 'hwr-timer--warn' : ''}`}>
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{formatCountdown(secondsLeft)}</span>
            </span>
          ) : (
            <Badge tone={homework.status === 'graded' ? 'completed' : 'confirmed'}>
              {homework.status === 'graded'
                ? `${homework.score ?? 0}/${homework.maxScore} điểm`
                : 'Đã nộp · Chờ chấm'}
            </Badge>
          )}

          {authUser?.fullName && (
            <span className="hidden xl:inline text-xs font-medium text-[var(--text-secondary)]">
              {authUser.fullName}
            </span>
          )}

          {phase === 'doing' ? (
            <button
              type="button"
              disabled={!canSubmit || submitting}
              onClick={() => setConfirmOpen(true)}
              className="hwr-chip-btn hwr-chip-btn--primary"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{submitting ? 'Đang nộp...' : 'Nộp bài'}</span>
            </button>
          ) : (
            <Link to="/student/booking?tab=homework&list=sent" className="hwr-chip-btn">
              <span>Về danh sách</span>
            </Link>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="hwr-main">
        {readOnly && (
          <div className="hwr-result-strip">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                {homework.status === 'graded'
                  ? `Kết quả chấm: ${homework.score ?? 0}/${homework.maxScore}`
                  : 'Bài làm đã được gửi tới giảng viên'}
              </span>
              {homework.autoSuggestedScore !== undefined && (
                <span className="text-[var(--accent-text)] font-mono">
                  Điểm hệ thống gợi ý: {homework.autoSuggestedScore}/{homework.maxScore}
                </span>
              )}
              {homework.teacherFeedback && (
                <span className="text-[var(--text-secondary)]">
                  · Nhận xét: <strong className="text-[var(--text-primary)]">{homework.teacherFeedback}</strong>
                </span>
              )}
            </div>
            {homework.audioUrl && (
              <audio
                aria-label="Bản ghi âm của em"
                controls
                preload="none"
                src={homework.audioUrl}
                className="h-8"
              />
            )}
          </div>
        )}

        {activePart && isSplitPart ? (
          <div className="hwr-split">
            {/* Left Column: Word Bank + Passage */}
            <section className="hwr-col-passage" aria-label="Ngữ liệu và từ gợi ý">
              <div className="hwr-part-header">
                <h2 className="hwr-part-title">
                  Part {activePart.partNumber} · {activePart.title}
                </h2>
                {highlightMode && (
                  <span className="hwr-part-hint text-[var(--warning)]">
                    Quét chọn chữ để Highlight · Bấm lại để xóa
                  </span>
                )}
              </div>

              {activePart.wordBank && activePart.wordBank.length > 0 && (
                <div className="mb-4">
                  <p className="text-xs font-medium text-[var(--text-secondary)] mb-2">
                    Kho từ gợi ý (bấm vào từ để điền nhanh vào câu đang chọn):
                  </p>
                  <div className="hwr-wordbank">
                    {activePart.wordBank.map((word) => {
                      const used = usedWordSet.has(word.toLowerCase());
                      return (
                        <button
                          key={word}
                          type="button"
                          disabled={readOnly || submitting}
                          onClick={() => handleWordBankClick(word)}
                          className={`hwr-word-chip ${used ? 'hwr-word-chip--used' : ''}`}
                        >
                          {word}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {renderPassageWithBlanks(activePart)}
            </section>

            {/* Right Column: Questions 1-6 */}
            <section className="hwr-col-questions" aria-label="Câu hỏi phần này">
              <div className="hwr-part-header">
                <h2 className="hwr-part-title">
                  Question {activePart.items[0]?.order} –{' '}
                  {activePart.items[activePart.items.length - 1]?.order}
                </h2>
                <span className="hwr-part-hint">
                  {activePart.items.filter((it) => Boolean(answers[it.question.id]?.trim())).length}/
                  {activePart.items.length} câu đã điền
                </span>
              </div>

              <div className="hwr-q-list">{activePart.items.map(renderQuestionRow)}</div>
            </section>
          </div>
        ) : activePart ? (
          <div className="hwr-single-wrap">
            <section className="hwr-single" aria-label="Danh sách câu hỏi">
              <div className="hwr-part-header">
                <div>
                  <h2 className="hwr-part-title">
                    Part {activePart.partNumber} · {activePart.title}
                  </h2>
                  <p className="hwr-part-hint mt-1">{homework.prompt}</p>
                </div>
                {activePart.items.length > 0 && (
                  <span className="hwr-part-hint">
                    Question {activePart.items[0]?.order} –{' '}
                    {activePart.items[activePart.items.length - 1]?.order}
                  </span>
                )}
              </div>

              {activePart.items.length > 0 && (
                <div className="hwr-q-list">{activePart.items.map(renderQuestionRow)}</div>
              )}

              {(isLastPart || activePart.items.length === 0) && (
                <div className="pt-4 mt-4 border-t border-[var(--border)] space-y-2">
                  <label
                    htmlFor="hwr-student-note"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    {totalQuestions > 0
                      ? 'Lời nhắn hoặc ghi chú thêm cho giảng viên (tuỳ chọn)'
                      : 'Bài làm của em'}
                  </label>
                  <textarea
                    id="hwr-student-note"
                    rows={totalQuestions > 0 ? 3 : 7}
                    disabled={readOnly || submitting}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={
                      totalQuestions > 0
                        ? 'Ghi chú câu cần giảng viên sửa kỹ hơn trong buổi 1-1...'
                        : 'Nhập bài viết hoặc phần chuẩn bị của em tại đây...'
                    }
                    className="hwr-textarea"
                  />
                </div>
              )}
            </section>
          </div>
        ) : null}
      </main>

      {/* Bottom Question Jump Bar */}
      {totalQuestions > 0 && (
        <footer className="hwr-footer" aria-label="Thanh chuyển nhanh câu hỏi">
          {parts.map((part) => (
            <div key={part.partNumber} className="hwr-nav-group">
              <button
                type="button"
                onClick={() => setActivePartNumber(part.partNumber)}
                className={`hwr-nav-label ${
                  part.partNumber === activePart?.partNumber ? 'hwr-nav-label--active' : ''
                }`}
              >
                Part {part.partNumber}
              </button>
              {part.items.map(({ order, question: q }) => {
                const answered = Boolean(answers[q.id]?.trim());
                const isCurrent = focusedQuestionId === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleJumpToQuestion(part.partNumber, q.id)}
                    className={`hwr-q-pill ${answered ? 'hwr-q-pill--answered' : ''} ${
                      isCurrent ? 'hwr-q-pill--current' : ''
                    }`}
                  >
                    {order}
                  </button>
                );
              })}
            </div>
          ))}
        </footer>
      )}

      {/* Submit Confirmation Modal */}
      {confirmOpen && (
        <div className="hwr-modal-backdrop" role="dialog" aria-modal="true">
          <div className="hwr-modal">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-[8px] bg-[var(--primary-subtle)] border border-[var(--accent-border)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                {answeredCount < totalQuestions ? (
                  <AlertTriangle className="h-5 w-5 text-[var(--warning)]" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" />
                )}
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Xác nhận nộp bài tập?
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Đã trả lời {answeredCount}/{totalQuestions} câu hỏi
                </p>
              </div>
            </div>

            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {answeredCount < totalQuestions
                ? `Bạn vẫn còn ${totalQuestions - answeredCount} câu chưa điền đáp án. Bạn có chắc chắn muốn nộp bài ngay bây giờ không?`
                : 'Tất cả câu hỏi đã được hoàn thành. Sau khi nộp, hệ thống sẽ gửi kết quả để giảng viên nhận xét.'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
              <Button
                variant="secondary"
                size="sm"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
              >
                Làm tiếp
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={submitting}
                onClick={() => void handleSubmitHomework()}
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{submitting ? 'Đang nộp...' : 'Xác nhận nộp bài'}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
