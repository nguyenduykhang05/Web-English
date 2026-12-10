import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock3,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { CefrLevel, GrammarAnswerItem, GrammarSkipTargetLevel } from '@webenglish/shared';
import {
  fetchGrammarSkipExam,
  startGrammarSkipExam,
  submitGrammarSkipExam,
  type GrammarSkipExamActiveDto,
  type GrammarSkipExamResultDto,
} from '@/lib/grammarApi';
import {
  CEFR_ORDER,
  formatCountdownMmSs,
  isQuestionAnswered,
} from '@/lib/grammarHelpers';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ErrorNotice } from '@/components/ui/States';
import { GrammarQuestionCard } from './GrammarQuestionCard';
import { cn } from '@/lib/utils';

interface GrammarSkipExamModalProps {
  targetLevel: GrammarSkipTargetLevel | null;
  resumeAttemptId?: string | null;
  onClose: () => void;
  onExamCompleted: (unlockedTarget?: CefrLevel) => Promise<void> | void;
  onOpenWeakNode: (nodeSlug: string, level: CefrLevel) => void;
}

export function GrammarSkipExamModal({
  targetLevel,
  resumeAttemptId,
  onClose,
  onExamCompleted,
  onOpenWeakNode,
}: GrammarSkipExamModalProps) {
  const [activeExam, setActiveExam] = useState<GrammarSkipExamActiveDto | null>(null);
  const [result, setResult] = useState<GrammarSkipExamResultDto | null>(null);
  const [answers, setAnswers] = useState<Record<string, GrammarAnswerItem>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState('15:00');

  const isOpen = Boolean(targetLevel || resumeAttemptId);
  const testedLevel: CefrLevel = targetLevel
    ? CEFR_ORDER[Math.max(0, CEFR_ORDER.indexOf(targetLevel) - 1)]
    : activeExam?.testedLevel ?? 'A1';

  useEffect(() => {
    setActiveExam(null);
    setResult(null);
    setAnswers({});
    setError('');
    if (!resumeAttemptId) return;

    let cancelled = false;
    setLoading(true);
    void fetchGrammarSkipExam(resumeAttemptId).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) {
        setError(res.message || 'Không tải được bài thi vượt cấp');
        return;
      }
      if ('questions' in res.data && res.data.status === 'active') {
        setActiveExam(res.data);
        setCountdown(formatCountdownMmSs(res.data.expiresAt));
      } else {
        setResult(res.data as GrammarSkipExamResultDto);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [resumeAttemptId, targetLevel]);

  useEffect(() => {
    if (!activeExam) return;
    const tick = () => setCountdown(formatCountdownMmSs(activeExam.expiresAt));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [activeExam]);

  const handleStart = async () => {
    if (!targetLevel) return;
    setLoading(true);
    setError('');
    const res = await startGrammarSkipExam(targetLevel);
    setLoading(false);
    if (!res.ok) {
      setError(res.message || 'Không thể khởi tạo bài thi vượt cấp');
      return;
    }
    setActiveExam(res.data);
    setCountdown(formatCountdownMmSs(res.data.expiresAt));
    setAnswers({});
  };

  const questions = activeExam?.questions ?? [];
  const answeredCount = questions.filter((q) => isQuestionAnswered(q, answers[q.id])).length;
  const allAnswered = questions.length > 0 && answeredCount === questions.length;

  const handleSubmit = async () => {
    if (!activeExam || !allAnswered) return;
    setSubmitting(true);
    setError('');
    const orderedAnswers = questions.map((q) => answers[q.id] ?? { questionId: q.id });
    const res = await submitGrammarSkipExam(activeExam.id, orderedAnswers);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.message || 'Không thể nộp bài thi vượt cấp');
      return;
    }
    setResult(res.data);
    setActiveExam(null);
    await onExamCompleted(res.data.passed ? res.data.targetLevel : undefined);
  };

  const modalTitle = result
    ? `Kết quả Thi vượt cấp lên ${result.targetLevel}`
    : activeExam
      ? `Thi vượt cấp lên ${activeExam.targetLevel}`
      : `Thi vượt cấp lên ${targetLevel ?? ''}`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={modalTitle}
      subtitle={`Đánh giá tổng hợp 6 chủ điểm cấp độ ${activeExam?.testedLevel ?? result?.testedLevel ?? testedLevel}`}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5">
        {error && <ErrorNotice message={error} />}

        {!activeExam && !result && !loading && targetLevel && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl border border-accent-border bg-accent-soft space-y-2">
              <div className="flex items-center gap-2 text-accent font-bold text-sm">
                <Award size={18} />
                <span>Thể lệ bài Thi vượt cấp lên {targetLevel}</span>
              </div>
              <ul className="text-sm text-ink-secondary space-y-1.5 list-disc pl-5">
                <li>
                  Gồm <strong>12 câu hỏi</strong> chọn lọc từ cả 6 chủ điểm của cấp độ{' '}
                  <strong>{testedLevel}</strong>.
                </li>
                <li>
                  Thời gian làm bài: <strong>15 phút</strong>.
                </li>
                <li>
                  Điều kiện vượt cấp: đạt tối thiểu <strong>80% (10/12 câu đúng)</strong>.
                </li>
                <li>
                  <strong>Quy tắc sao &amp; XP:</strong> Bài vượt cấp mở nhanh chặng sau (và mở tự do các cấp thấp hơn) nhưng <strong>không cộng sao từng bài</strong>. Muốn lấy đủ 3★ và XP, bạn vẫn làm từng chủ điểm.
                </li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-3">
              <Button variant="ghost" onClick={onClose}>
                Quay lại bản đồ
              </Button>
              <Button onClick={() => void handleStart()}>
                Bắt đầu làm bài (15 phút)
                <ArrowRight size={16} />
              </Button>
            </div>
          </div>
        )}

        {activeExam && (
          <div className="space-y-4">
            <div className="sticky top-0 z-10 p-3.5 rounded-2xl border border-hairline bg-surface shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-bold text-ink">
                <Clock3 size={17} className="text-accent" />
                <span>Còn lại:</span>
                <span className="font-mono text-base text-accent">{countdown}</span>
              </div>
              <div className="grammar-exam-nav" aria-label="Điều hướng câu hỏi">
                {questions.map((q, idx) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() =>
                      document.getElementById(`grammar-q-${q.id}`)?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'center',
                      })
                    }
                    className={cn(
                      'grammar-exam-dot',
                      isQuestionAnswered(q, answers[q.id]) && 'is-answered',
                    )}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>
              <span className="text-xs font-semibold text-ink-secondary">
                {answeredCount}/{questions.length} câu
              </span>
            </div>

            <div className="space-y-3">
              {questions.map((question, idx) => (
                <GrammarQuestionCard
                  key={question.id}
                  index={idx}
                  question={question}
                  answer={answers[question.id]}
                  onChange={(next) =>
                    setAnswers((prev) => ({
                      ...prev,
                      [question.id]: next,
                    }))
                  }
                />
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-hairline">
              <span className="text-xs text-ink-secondary">
                {allAnswered
                  ? 'Bạn đã trả lời đủ 12 câu. Sẵn sàng nộp bài!'
                  : `Còn ${questions.length - answeredCount} câu chưa trả lời.`}
              </span>
              <Button
                disabled={!allAnswered || submitting}
                onClick={() => void handleSubmit()}
              >
                {submitting ? 'Đang chấm bài...' : 'Nộp bài thi vượt cấp'}
              </Button>
            </div>
          </div>
        )}

        {result && (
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
                <div className="flex items-center gap-3">
                  {result.passed ? (
                    <Award className="h-7 w-7 text-emerald-600 shrink-0" />
                  ) : (
                    <ShieldAlert className="h-7 w-7 text-amber-600 shrink-0" />
                  )}
                  <div>
                    <h3 className="text-base font-extrabold text-ink">
                      {result.passed
                        ? `Vượt cấp thành công! Mở khóa ${result.targetLevel}`
                        : `Chưa đạt ngưỡng vượt cấp (${result.scorePercent}% / ${result.passThreshold}%)`}
                    </h3>
                    <p className="text-xs text-ink-secondary">
                      Đúng {result.correctCount}/{result.totalCount} câu kiểm tra kiến thức {result.testedLevel}.
                    </p>
                  </div>
                </div>
                <Badge tone={result.passed ? 'completed' : 'alert'}>
                  {result.scorePercent}%
                </Badge>
              </div>
              {result.passed && result.unlockedLevels.length > 0 && (
                <p className="text-xs font-semibold text-emerald-700">
                  Các cấp vừa mở khóa: {result.unlockedLevels.join(', ')}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="text-sm font-bold text-ink">
                Phân tích theo 6 chủ điểm {result.testedLevel}
              </h4>
              <div className="grid gap-2 sm:grid-cols-2">
                {result.byNode.map((nodeStat) => (
                  <div
                    key={nodeStat.nodeSlug}
                    className="p-3 rounded-xl border border-hairline bg-subtle flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <strong className="block text-ink truncate">
                        {nodeStat.nodeTitleVi}
                      </strong>
                      <span className="text-ink-secondary">
                        {nodeStat.correct}/{nodeStat.total} câu đúng ({nodeStat.accuracyPercent}%)
                      </span>
                    </div>
                    {nodeStat.accuracyPercent < 100 && (
                      <button
                        type="button"
                        onClick={() => onOpenWeakNode(nodeStat.nodeSlug, result.testedLevel)}
                        className="shrink-0 font-bold text-accent hover:underline cursor-pointer"
                      >
                        Ôn nút này →
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <details className="workspace-disclosure">
              <summary>Xem đáp án & giải thích chi tiết ({result.details.length} câu)</summary>
              <div className="space-y-2 pt-3">
                {result.details.map((item, idx) => (
                  <div
                    key={item.questionId}
                    className="p-3 rounded-xl border border-hairline bg-surface text-xs space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <strong className="text-ink">
                        Câu {idx + 1} ({item.nodeTitleVi}): {item.prompt}
                      </strong>
                      {item.isCorrect ? (
                        <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle size={15} className="text-red-500 shrink-0" />
                      )}
                    </div>
                    <p>
                      Bạn chọn:{' '}
                      <strong lang="en" className={item.isCorrect ? 'text-emerald-700' : 'text-red-600'}>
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
            </details>

            <div className="flex justify-end">
              <Button onClick={onClose}>Đóng và quay lại bản đồ</Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
