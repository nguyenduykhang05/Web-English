import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Bell, BellOff, Check, Mic, RotateCcw, Volume2, X } from 'lucide-react';
import { apiJson, type ApiVocabCardDto } from '@/lib/apiClient';
import {
  evaluatePracticeTextClient,
  playPronunciation,
  type SrsRatingKey,
} from '@/lib/practiceHelpers';
import {
  buildVocabQuizQuestions,
  formatQuizClock,
  isVocabAnswerCorrect,
  type VocabQuizMode,
  type VocabQuizOptionKey,
  type VocabQuizQuestion,
} from '@/lib/vocabQuizHelpers';
import { cn } from '@/lib/utils';
import './vocabQuiz.css';

interface BrowserSpeechAlternative {
  transcript: string;
  confidence: number;
}

interface BrowserSpeechResultEvent {
  results: ArrayLike<ArrayLike<BrowserSpeechAlternative>>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: BrowserSpeechResultEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export interface VocabQuizSummaryPayload {
  mode: VocabQuizMode;
  correctCount: number;
  totalCount: number;
  accuracyPct: number;
  passed: boolean;
}

export interface VocabQuizRunnerProps {
  title: string;
  mode: VocabQuizMode;
  cards: ApiVocabCardDto[];
  distractorPool: ApiVocabCardDto[];
  onExit: () => void;
  onSyncComplete: () => void;
  onQuizFinished?: (summary: VocabQuizSummaryPayload) => void;
}

interface QuestionOutcome {
  question: VocabQuizQuestion;
  isCorrect: boolean;
  timedOut: boolean;
  selectedKey?: VocabQuizOptionKey;
  typedAnswer?: string;
}

export function VocabQuizRunner({
  title,
  mode,
  cards,
  distractorPool,
  onExit,
  onSyncComplete,
  onQuizFinished,
}: VocabQuizRunnerProps) {
  const [attemptKey, setAttemptKey] = useState(0);
  const questions = useMemo(() => {
    void attemptKey;
    return buildVocabQuizQuestions(cards, distractorPool, mode);
  }, [cards, distractorPool, mode, attemptKey]);

  const [questionIndex, setQuestionIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(() => questions[0]?.timeLimitSec ?? 15);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [selectedKey, setSelectedKey] = useState<VocabQuizOptionKey | null>(null);
  const [typedInput, setTypedInput] = useState('');
  const [listeningMic, setListeningMic] = useState(false);
  const [spokenTranscript, setSpokenTranscript] = useState('');
  const [micError, setMicError] = useState('');
  const [outcome, setOutcome] = useState<QuestionOutcome | null>(null);
  const [history, setHistory] = useState<QuestionOutcome[]>([]);
  const [finished, setFinished] = useState(false);
  const [syncingSrs, setSyncingSrs] = useState(false);
  const [syncedCount, setSyncedCount] = useState<number | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const justRevealedRef = useRef(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const currentQuestion = questions[questionIndex] ?? null;
  const revealed = outcome !== null;

  const stopSpeechRecognition = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore already-stopped recognition errors
      }
      recognitionRef.current = null;
    }
    setListeningMic(false);
  }, []);

  useEffect(() => {
    return () => stopSpeechRecognition();
  }, [stopSpeechRecognition]);

  useEffect(() => {
    if (
      !finished &&
      !revealed &&
      (currentQuestion?.type === 'fill_blank' || currentQuestion?.type === 'dictation')
    ) {
      inputRef.current?.focus();
    }
  }, [finished, currentQuestion, revealed, questionIndex]);

  useEffect(() => {
    if (!finished && !revealed && currentQuestion?.type === 'dictation' && soundEnabled) {
      playPronunciation(currentQuestion.card.term, currentQuestion.card.audioUrl, 1.0);
    }
  }, [finished, revealed, currentQuestion, soundEnabled, attemptKey]);

  const syncHistoryToSrs = useCallback(
    async (items: QuestionOutcome[]) => {
      if (!items.length) return;
      const perCardRight = new Map<string, boolean>();
      for (const item of items) {
        const prev = perCardRight.get(item.question.card.id);
        perCardRight.set(
          item.question.card.id,
          prev === undefined ? item.isCorrect : prev && item.isCorrect,
        );
      }

      setSyncingSrs(true);
      try {
        const results = await Promise.all(
          Array.from(perCardRight.entries()).map(([cardId, allRight]) => {
            const rating: SrsRatingKey = allRight ? 'good' : 'again';
            return apiJson('/api/v1/practice/srs/review', {
              method: 'POST',
              body: JSON.stringify({ cardId, rating }),
            });
          }),
        );
        const okCount = results.filter((r) => r.ok).length;
        setSyncedCount(okCount);
        if (okCount > 0) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('practice-srs-updated'));
          }
          onSyncComplete();
        }
      } finally {
        setSyncingSrs(false);
      }
    },
    [onSyncComplete],
  );

  const recordOutcome = useCallback(
    (entry: QuestionOutcome) => {
      stopSpeechRecognition();
      justRevealedRef.current = true;
      window.setTimeout(() => {
        justRevealedRef.current = false;
      }, 0);
      setOutcome(entry);
      setHistory((prev) => [...prev, entry]);
      if (soundEnabled && entry.question.type !== 'dictation') {
        playPronunciation(entry.question.card.term, entry.question.card.audioUrl);
      }
    },
    [soundEnabled, stopSpeechRecognition],
  );

  const handleSelectMcq = useCallback(
    (optKey: VocabQuizOptionKey) => {
      if (!currentQuestion || currentQuestion.type !== 'mcq_meaning' || revealed) return;
      const picked = currentQuestion.options.find((o) => o.key === optKey);
      if (!picked) return;
      setSelectedKey(optKey);
      recordOutcome({
        question: currentQuestion,
        isCorrect: picked.isCorrect,
        timedOut: false,
        selectedKey: optKey,
      });
    },
    [currentQuestion, revealed, recordOutcome],
  );

  const handleSubmitTyped = useCallback(() => {
    if (!currentQuestion || revealed) return;
    if (currentQuestion.type !== 'fill_blank' && currentQuestion.type !== 'dictation') return;
    if (!typedInput.trim()) return;

    const expectedPrimary =
      currentQuestion.type === 'fill_blank'
        ? currentQuestion.blankAnswer
        : currentQuestion.answer;

    const ok = isVocabAnswerCorrect(expectedPrimary, currentQuestion.card.term, typedInput);
    recordOutcome({
      question: currentQuestion,
      isCorrect: ok,
      timedOut: false,
      typedAnswer: typedInput.trim(),
    });
  }, [currentQuestion, revealed, typedInput, recordOutcome]);

  const handleStartMic = () => {
    if (!currentQuestion || currentQuestion.type !== 'pronunciation' || revealed) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMicError('Trình duyệt không hỗ trợ nhận diện giọng nói. Hãy dùng nút xác nhận bên dưới.');
      return;
    }

    stopSpeechRecognition();
    setMicError('');
    setSpokenTranscript('');

    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;
    setListeningMic(true);

    rec.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript?.trim() ?? '';
      setSpokenTranscript(transcript);
      setListeningMic(false);
      recognitionRef.current = null;
      if (!transcript) return;

      const evalRes = evaluatePracticeTextClient(currentQuestion.targetTerm, transcript);
      const passedSpeech =
        evalRes.accuracyPct >= 70 ||
        isVocabAnswerCorrect(currentQuestion.targetTerm, undefined, transcript);
      recordOutcome({
        question: currentQuestion,
        isCorrect: passedSpeech,
        timedOut: false,
        typedAnswer: transcript,
      });
    };

    rec.onerror = (ev) => {
      setListeningMic(false);
      recognitionRef.current = null;
      setMicError(
        ev.error === 'not-allowed'
          ? 'Chưa có quyền micro. Bạn có thể tự luyện đọc theo mẫu và nhấn xác nhận.'
          : 'Không thu được giọng nói rõ ràng. Hãy thử nói lại hoặc dùng nút xác nhận.',
      );
    };

    rec.onend = () => {
      setListeningMic(false);
      recognitionRef.current = null;
    };

    try {
      rec.start();
    } catch {
      setListeningMic(false);
      setMicError('Không khởi động được micro. Bạn có thể dùng nút xác nhận bên dưới.');
    }
  };

  const handleManualConfirmPronunciation = () => {
    if (!currentQuestion || currentQuestion.type !== 'pronunciation' || revealed) return;
    recordOutcome({
      question: currentQuestion,
      isCorrect: true,
      timedOut: false,
      typedAnswer: 'Tự đọc theo mẫu',
    });
  };

  const handleAdvance = useCallback(() => {
    if (!revealed) return;
    stopSpeechRecognition();
    if (questionIndex + 1 >= questions.length) {
      const correctCount = history.filter((h) => h.isCorrect).length;
      const totalCount = questions.length;
      const accuracyPct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
      const passed = accuracyPct >= 80;
      setFinished(true);
      onQuizFinished?.({ mode, correctCount, totalCount, accuracyPct, passed });
      void syncHistoryToSrs(history);
      return;
    }
    const nextIdx = questionIndex + 1;
    const nextQuestion = questions[nextIdx];
    setQuestionIndex(nextIdx);
    setSelectedKey(null);
    setTypedInput('');
    setSpokenTranscript('');
    setMicError('');
    setOutcome(null);
    setSecondsLeft(nextQuestion?.timeLimitSec ?? 15);
  }, [
    revealed,
    stopSpeechRecognition,
    questionIndex,
    questions,
    history,
    mode,
    onQuizFinished,
    syncHistoryToSrs,
  ]);

  const handleRestart = () => {
    stopSpeechRecognition();
    const nextAttempt = attemptKey + 1;
    setAttemptKey(nextAttempt);
    setQuestionIndex(0);
    setSelectedKey(null);
    setTypedInput('');
    setSpokenTranscript('');
    setMicError('');
    setOutcome(null);
    setHistory([]);
    setFinished(false);
    setSyncedCount(null);
    setSecondsLeft(questions[0]?.timeLimitSec ?? 15);
  };

  const handleExit = () => {
    stopSpeechRecognition();
    if (history.length > 0 && syncedCount === null && !syncingSrs) {
      void syncHistoryToSrs(history);
    }
    onExit();
  };

  // Live 1s countdown while waiting for user answer
  useEffect(() => {
    if (finished || revealed || !currentQuestion) return undefined;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [finished, revealed, currentQuestion, questionIndex, attemptKey]);

  // Auto-reveal as timed out when countdown hits 0
  useEffect(() => {
    if (finished || revealed || !currentQuestion || secondsLeft > 0) return;
    recordOutcome({
      question: currentQuestion,
      isCorrect: false,
      timedOut: true,
      ...((currentQuestion.type === 'fill_blank' || currentQuestion.type === 'dictation') &&
      typedInput.trim()
        ? { typedAnswer: typedInput.trim() }
        : {}),
    });
  }, [finished, revealed, currentQuestion, secondsLeft, typedInput, recordOutcome]);

  // Keyboard shortcuts (1-4 / A-D for MCQ, Enter for next after reveal)
  useEffect(() => {
    if (finished || !currentQuestion || typeof window === 'undefined') return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (revealed) {
        if (e.key === 'Enter' && !justRevealedRef.current) {
          const target = e.target as HTMLElement | null;
          if (target?.closest('button, a')) return;
          e.preventDefault();
          handleAdvance();
        }
        return;
      }

      if (currentQuestion.type === 'mcq_meaning') {
        const keyMap: Record<string, VocabQuizOptionKey> = {
          '1': 'A',
          '2': 'B',
          '3': 'C',
          '4': 'D',
          a: 'A',
          b: 'B',
          c: 'C',
          d: 'D',
        };
        const mapped = keyMap[e.key.toLowerCase()];
        if (mapped) {
          e.preventDefault();
          handleSelectMcq(mapped);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [finished, currentQuestion, revealed, handleSelectMcq, handleAdvance]);

  if (!questions.length) {
    return (
      <div className="vq-runner">
        <div className="vq-topbar">
          <button type="button" className="vq-exit-btn" onClick={onExit}>
            <X size={14} />
            <span>Thoát</span>
          </button>
        </div>
        <div className="vq-summary">
          <h2>Chưa có câu hỏi kiểm tra cho bộ từ này</h2>
          <p className="vq-summary-sub">
            Hãy chọn bộ từ khác hoặc thêm thẻ từ vựng mới để bắt đầu kiểm tra.
          </p>
          <div className="vq-summary-actions">
            <button type="button" className="vq-next-btn" onClick={onExit}>
              <span>Quay lại lộ trình</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (finished) {
    const correctCount = history.filter((h) => h.isCorrect).length;
    const totalCount = questions.length;
    const accuracyPct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
    const passed = accuracyPct >= 80;

    return (
      <div className="vq-runner">
        <div className="vq-topbar">
          <button type="button" className="vq-exit-btn" onClick={onExit}>
            <X size={14} />
            <span>Thoát</span>
          </button>
          <span className="vq-finished-label">{title}</span>
          <span />
        </div>

        <section className="vq-summary">
          <span className={cn('vq-result-pill', passed ? 'is-pass' : 'is-review')}>
            {passed ? 'Đạt chuẩn (≥80%)' : 'Chưa đạt · Cần ≥80%'}
          </span>
          <h2>
            Hoàn thành {correctCount}/{totalCount} câu ({accuracyPct}%)
          </h2>
          <p className="vq-summary-sub">
            {syncingSrs
              ? 'Đang đồng bộ kết quả về lịch ôn tập SRS...'
              : syncedCount !== null
                ? `Đã cập nhật tiến độ SRS cho ${syncedCount} mục từ.`
                : 'Kết quả đã được lưu vào lộ trình từ vựng của bạn.'}
          </p>

          <ul className="vq-review-list">
            {history.map((item, idx) => (
              <li key={`${item.question.id}-${idx}`} className={item.isCorrect ? 'is-ok' : 'is-bad'}>
                <span className="vq-review-badge" aria-hidden="true">
                  {item.isCorrect ? <Check size={14} /> : <X size={14} />}
                </span>
                <div className="vq-review-copy">
                  <strong lang="en">{item.question.card.term}</strong>
                  <span>
                    {item.question.card.meaningVi}
                    {item.timedOut
                      ? ' · Hết giờ'
                      : !item.isCorrect && item.typedAnswer
                        ? ` · Bạn trả lời: "${item.typedAnswer}"`
                        : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className="vq-listen-btn"
                  onClick={() =>
                    playPronunciation(item.question.card.term, item.question.card.audioUrl)
                  }
                  aria-label={`Nghe phát âm ${item.question.card.term}`}
                >
                  <Volume2 size={14} />
                </button>
              </li>
            ))}
          </ul>

          <div className="vq-summary-actions">
            <button type="button" className="vq-exit-btn" onClick={handleRestart}>
              <RotateCcw size={14} />
              <span>Làm lại bài kiểm tra</span>
            </button>
            <button type="button" className="vq-next-btn" onClick={onExit}>
              <span>Quay lại lộ trình</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </section>
      </div>
    );
  }

  const timeLimit = currentQuestion.timeLimitSec;
  const pct = Math.max(0, Math.min(100, Math.round((secondsLeft / timeLimit) * 100)));
  const isDangerClock = secondsLeft <= 4 || outcome?.timedOut;

  return (
    <div className="vq-runner">
      {/* 1. Minimalist Top Bar */}
      <header className="vq-topbar">
        <button type="button" className="vq-exit-btn" onClick={handleExit}>
          <X size={14} />
          <span>Thoát</span>
        </button>

        <div className="vq-timer-box">
          <span className="vq-counter">
            CÂU {questionIndex + 1}/{questions.length}
          </span>
          <span className={cn('vq-clock', isDangerClock && 'is-danger')}>
            {formatQuizClock(secondsLeft)}
          </span>
          <div className="vq-timer-track" aria-hidden="true">
            <span className={cn(isDangerClock && 'is-danger')} style={{ width: `${pct}%` }} />
          </div>
        </div>

        <button
          type="button"
          className={cn('vq-sound-btn', !soundEnabled && 'is-muted')}
          onClick={() => setSoundEnabled((s) => !s)}
          aria-label={soundEnabled ? 'Tắt tự động phát âm' : 'Bật tự động phát âm'}
          title={soundEnabled ? 'Tắt tự động phát âm' : 'Bật tự động phát âm'}
        >
          {soundEnabled ? <Bell size={16} /> : <BellOff size={16} />}
        </button>
      </header>

      {/* 2. Question Stage */}
      <main className="vq-stage">
        {currentQuestion.type === 'mcq_meaning' && (
          <>
            <h2 className="vq-prompt-title">
              <span lang="en">“{currentQuestion.promptTerm}”</span> có nghĩa là gì?
            </h2>

            <div className="vq-options" role="group" aria-label="Chọn đáp án đúng">
              {currentQuestion.options.map((opt) => {
                const isPickedWrong = revealed && selectedKey === opt.key && !opt.isCorrect;
                const isRightHighlight = revealed && opt.isCorrect;
                const isDimmed = revealed && !isRightHighlight && !isPickedWrong;

                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={revealed}
                    onClick={() => handleSelectMcq(opt.key)}
                    className={cn(
                      'vq-option',
                      isRightHighlight && 'is-correct',
                      isPickedWrong && 'is-wrong',
                      isDimmed && 'is-dimmed',
                    )}
                  >
                    <span className="vq-opt-key" aria-hidden="true">
                      {isRightHighlight ? (
                        <Check size={15} />
                      ) : isPickedWrong ? (
                        <X size={15} />
                      ) : (
                        opt.key
                      )}
                    </span>
                    <span className="vq-opt-text">{opt.text}</span>
                  </button>
                );
              })}
            </div>

            {!revealed && (
              <p className="vq-hint">
                Chọn một đáp án để kiểm tra. Phím tắt: 1-4 hoặc A-D.
              </p>
            )}
          </>
        )}

        {currentQuestion.type === 'fill_blank' && (
          <>
            <h2 className="vq-prompt-title">Điền từ còn thiếu vào câu.</h2>

            <div className="vq-cloze-box">
              <span className="vq-cloze-eyebrow">ĐIỀN VÀO CHỖ TRỐNG</span>
              <p className="vq-cloze-sentence" lang="en">
                {currentQuestion.sentenceBefore}
                {revealed ? (
                  <span
                    className={cn(
                      'vq-blank-filled',
                      outcome?.isCorrect ? 'is-ok' : 'is-reveal',
                    )}
                  >
                    {currentQuestion.blankAnswer}
                  </span>
                ) : (
                  <span className="vq-blank-slot" aria-label="chỗ trống cần điền" />
                )}
                {currentQuestion.sentenceAfter}
              </p>
              {revealed && (
                <p className="vq-cloze-meaning">
                  Nghĩa: <strong>{currentQuestion.card.meaningVi}</strong>
                  {currentQuestion.partOfSpeechVi ? ` (${currentQuestion.partOfSpeechVi})` : ''}
                </p>
              )}
            </div>

            <div className="vq-input-group">
              <label htmlFor="vq-cloze-input">Đáp án của bạn</label>
              <div
                className={cn(
                  'vq-input-wrap',
                  revealed && (outcome?.isCorrect ? 'is-correct' : 'is-wrong'),
                )}
              >
                <input
                  id="vq-cloze-input"
                  ref={inputRef}
                  type="text"
                  value={typedInput}
                  disabled={revealed}
                  onChange={(e) => setTypedInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !revealed) {
                      e.preventDefault();
                      e.stopPropagation();
                      handleSubmitTyped();
                    }
                  }}
                  placeholder="Điền từ hoặc cụm từ rồi Enter"
                  autoComplete="off"
                  spellCheck={false}
                />
                {revealed && (
                  <span
                    className={cn('vq-input-mark', outcome?.isCorrect ? 'is-ok' : 'is-bad')}
                    aria-hidden="true"
                  >
                    {outcome?.isCorrect ? <Check size={17} /> : <X size={17} />}
                  </span>
                )}
              </div>
            </div>

            {!revealed && (
              <div className="vq-center-actions">
                <button
                  type="button"
                  className="vq-check-btn"
                  disabled={!typedInput.trim()}
                  onClick={handleSubmitTyped}
                >
                  Kiểm tra
                </button>
              </div>
            )}
          </>
        )}

        {currentQuestion.type === 'dictation' && (
          <>
            <h2 className="vq-prompt-title">Nghe và viết lại từ tiếng Anh.</h2>

            <div className="vq-cloze-box">
              <span className="vq-cloze-eyebrow">NGHE VIẾT</span>
              <div className="vq-audio-row">
                <button
                  type="button"
                  className="vq-audio-btn"
                  onClick={() =>
                    playPronunciation(
                      currentQuestion.card.term,
                      currentQuestion.card.audioUrl,
                      1.0,
                    )
                  }
                >
                  <Volume2 size={16} />
                  <span>Nghe phát âm</span>
                </button>
                <button
                  type="button"
                  className="vq-audio-btn is-secondary"
                  onClick={() =>
                    playPronunciation(
                      currentQuestion.card.term,
                      currentQuestion.card.audioUrl,
                      0.75,
                    )
                  }
                >
                  <span>Chậm 0.75x</span>
                </button>
                <span className="vq-audio-meta">
                  {currentQuestion.wordCount} từ
                  {currentQuestion.partOfSpeechVi ? ` · ${currentQuestion.partOfSpeechVi}` : ''}
                </span>
              </div>

              {revealed && (
                <p className="vq-cloze-meaning">
                  Đáp án: <strong lang="en">{currentQuestion.answer}</strong>{' '}
                  {currentQuestion.card.ipa ? `(${currentQuestion.card.ipa}) ` : ''}—{' '}
                  {currentQuestion.card.meaningVi}
                </p>
              )}
            </div>

            <div className="vq-input-group">
              <label htmlFor="vq-dictation-input">Đáp án của bạn</label>
              <div
                className={cn(
                  'vq-input-wrap',
                  revealed && (outcome?.isCorrect ? 'is-correct' : 'is-wrong'),
                )}
              >
                <input
                  id="vq-dictation-input"
                  ref={inputRef}
                  type="text"
                  value={typedInput}
                  disabled={revealed}
                  onChange={(e) => setTypedInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !revealed) {
                      e.preventDefault();
                      e.stopPropagation();
                      handleSubmitTyped();
                    }
                  }}
                  placeholder="Nghe kỹ rồi gõ lại từ tiếng Anh, nhấn Enter"
                  autoComplete="off"
                  spellCheck={false}
                />
                {revealed && (
                  <span
                    className={cn('vq-input-mark', outcome?.isCorrect ? 'is-ok' : 'is-bad')}
                    aria-hidden="true"
                  >
                    {outcome?.isCorrect ? <Check size={17} /> : <X size={17} />}
                  </span>
                )}
              </div>
            </div>

            {!revealed && (
              <div className="vq-center-actions">
                <button
                  type="button"
                  className="vq-check-btn"
                  disabled={!typedInput.trim()}
                  onClick={handleSubmitTyped}
                >
                  Kiểm tra
                </button>
              </div>
            )}
          </>
        )}

        {currentQuestion.type === 'pronunciation' && (
          <>
            <h2 className="vq-prompt-title">Đọc to từ sau và kiểm tra phát âm.</h2>

            <div className="vq-cloze-box">
              <span className="vq-cloze-eyebrow">LUYỆN PHÁT ÂM</span>
              <p className="vq-pron-term" lang="en">
                {currentQuestion.targetTerm}
              </p>
              <p className="vq-cloze-meaning">
                {currentQuestion.ipa ? (
                  <span className="vq-pron-ipa">{currentQuestion.ipa} · </span>
                ) : null}
                <strong>{currentQuestion.meaningVi}</strong>
              </p>
              <div className="vq-audio-row">
                <button
                  type="button"
                  className="vq-audio-btn"
                  onClick={() =>
                    playPronunciation(
                      currentQuestion.card.term,
                      currentQuestion.card.audioUrl,
                      1.0,
                    )
                  }
                >
                  <Volume2 size={16} />
                  <span>Nghe mẫu</span>
                </button>
                <button
                  type="button"
                  className="vq-audio-btn is-secondary"
                  onClick={() =>
                    playPronunciation(
                      currentQuestion.card.term,
                      currentQuestion.card.audioUrl,
                      0.75,
                    )
                  }
                >
                  <span>Chậm 0.75x</span>
                </button>
              </div>
            </div>

            {!revealed && (
              <div className="vq-pron-actions">
                {speechSupported && (
                  <button
                    type="button"
                    className={cn('vq-mic-btn', listeningMic && 'is-listening')}
                    onClick={handleStartMic}
                    disabled={listeningMic}
                  >
                    <Mic size={16} />
                    <span>{listeningMic ? 'Đang nghe giọng nói...' : 'Bắt đầu nói'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="vq-audio-btn is-secondary"
                  onClick={handleManualConfirmPronunciation}
                >
                  <Check size={15} />
                  <span>Xác nhận đã đọc chuẩn</span>
                </button>
              </div>
            )}

            {spokenTranscript && (
              <p className="vq-hint">
                Hệ thống nghe được: <strong lang="en">“{spokenTranscript}”</strong>
              </p>
            )}
            {micError && <p className="vq-mic-error">{micError}</p>}
          </>
        )}

        {/* 3. Explanation Strip + Next Button after Reveal */}
        {revealed && (
          <div className="vq-feedback-area">
            <div className={cn('vq-explain', outcome.isCorrect ? 'is-ok' : 'is-miss')}>
              <div className="vq-explain-head">
                <span>GIẢI THÍCH</span>
                <button
                  type="button"
                  className="vq-listen-btn"
                  onClick={() =>
                    playPronunciation(currentQuestion.card.term, currentQuestion.card.audioUrl)
                  }
                >
                  <Volume2 size={13} />
                  <span>Nghe</span>
                </button>
              </div>
              <p className="vq-explain-text">
                {currentQuestion.type === 'mcq_meaning' ? (
                  <>
                    <strong lang="en">“{currentQuestion.card.term}”</strong> có nghĩa là “
                    {currentQuestion.card.meaningVi}”.
                    {currentQuestion.card.exampleEn ? (
                      <>
                        {' '}
                        Ví dụ: <span lang="en">{currentQuestion.card.exampleEn}</span>
                      </>
                    ) : null}
                  </>
                ) : currentQuestion.type === 'fill_blank' ? (
                  <>
                    <strong lang="en">“{currentQuestion.blankAnswer}”</strong> ={' '}
                    {currentQuestion.card.meaningVi}.{' '}
                    <span lang="en">{currentQuestion.fullSentence}</span>
                  </>
                ) : (
                  <>
                    <strong lang="en">“{currentQuestion.card.term}”</strong>{' '}
                    {currentQuestion.card.ipa ? `(${currentQuestion.card.ipa}) ` : ''}= “
                    {currentQuestion.card.meaningVi}”.
                    {currentQuestion.card.exampleEn ? (
                      <>
                        {' '}
                        Ví dụ: <span lang="en">{currentQuestion.card.exampleEn}</span>
                      </>
                    ) : null}
                  </>
                )}
              </p>
            </div>

            <div className="vq-center-actions">
              <button type="button" className="vq-next-btn" onClick={handleAdvance}>
                <span>
                  {questionIndex + 1 >= questions.length ? 'Xem kết quả' : 'Câu tiếp theo'}
                </span>
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
