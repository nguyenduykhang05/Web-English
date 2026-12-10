import { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  FileText,
  Send,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { apiJson } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';

export interface ApiPlacementSubmissionItem {
  _id: string;
  testId: string;
  testTitle: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  targetGoal: string;
  submissionNote?: string;
  status: 'submitted' | 'assigned' | 'graded';
  submittedAt: string;
  assignedTeacherName?: string;
  gradedTeacherName?: string;
  gradedAt?: string;
  overallScore?: number;
  cefrLevel?: string;
  teacherFeedback?: string;
  strengths?: string[];
  weaknesses?: string[];
  recommendedCoursePackage?: string;
  recommendedSessionsCount?: number;
  answers?: Record<string, string>;
  gradingQuestions?: { id: string; prompt: string; correctAnswer?: string; points?: number }[];
  assessedSkillScores?: Record<string, number>;
}

interface TeacherPlacementGradingModalProps {
  submission: ApiPlacementSubmissionItem | null;
  onClose: () => void;
  onGraded: () => void;
}

function checkQuestionCorrect(correctAnswer?: string, studentAnswer?: string): boolean {
  if (!correctAnswer || !studentAnswer) return false;
  const c = correctAnswer.trim().toLowerCase();
  const s = studentAnswer.trim().toLowerCase();
  if (c === s) return true;
  if (/^[a-f]$/.test(c) && s.startsWith(`${c}. `)) return true;
  if (/^[a-f]$/.test(s) && c.startsWith(`${s}. `)) return true;
  return false;
}

export function calculateIeltsBandFromCorrect(correct: number, total: number) {
  if (total <= 0 || correct <= 0) {
    return { band: 1.0, cefr: 'A1' as const, normalized: 0 };
  }
  const normalized = Math.round((correct / total) * 40);
  let band = 1.0;
  if (normalized >= 39) band = 9.0;
  else if (normalized >= 37) band = 8.5;
  else if (normalized >= 35) band = 8.0;
  else if (normalized >= 33) band = 7.5;
  else if (normalized >= 30) band = 7.0;
  else if (normalized >= 27) band = 6.5;
  else if (normalized >= 23) band = 6.0;
  else if (normalized >= 19) band = 5.5;
  else if (normalized >= 15) band = 5.0;
  else if (normalized >= 13) band = 4.5;
  else if (normalized >= 10) band = 4.0;
  else if (normalized >= 8) band = 3.5;
  else if (normalized >= 6) band = 3.0;
  else if (normalized >= 4) band = 2.5;
  else if (normalized >= 1) band = 2.0;

  let cefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' = 'A1';
  if (band >= 8.5) cefr = 'C2';
  else if (band >= 7.0) cefr = 'C1';
  else if (band >= 5.5) cefr = 'B2';
  else if (band >= 4.0) cefr = 'B1';
  else if (band >= 3.0) cefr = 'A2';

  return { band, cefr, normalized };
}

const BAND_OPTIONS = [1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0];
const CEFR_OPTIONS: ('A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2')[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export function TeacherPlacementGradingModal({
  submission,
  onClose,
  onGraded,
}: TeacherPlacementGradingModalProps) {
  const { pushToast } = useUIStore();
  const [feedback, setFeedback] = useState('');
  const [selectedBand, setSelectedBand] = useState<number>(1.0);
  const [selectedCefr, setSelectedCefr] = useState<'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'>('A1');
  const [submitting, setSubmitting] = useState(false);
  const [skillScores, setSkillScores] = useState<Record<string, number>>({});
  const [confirmed, setConfirmed] = useState(false);

  // Auto calculate results from questions & answers
  const questions = submission?.gradingQuestions || [];
  const correctCount = questions.filter((q) =>
    checkQuestionCorrect(q.correctAnswer, submission?.answers?.[q.id]),
  ).length;
  const totalQuestions = questions.length;
  const autoScore = calculateIeltsBandFromCorrect(correctCount, totalQuestions);

  useEffect(() => {
    if (!submission) return;
    const isGraded = submission.status === 'graded';
    const initialBand = isGraded ? (submission.overallScore ?? autoScore.band) : autoScore.band;
    const initialCefr = (isGraded ? submission.cefrLevel : autoScore.cefr) as 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

    setSelectedBand(initialBand);
    setSelectedCefr(initialCefr || 'A1');

    setFeedback(submission.teacherFeedback ?? '');
    setSkillScores(submission.assessedSkillScores ?? {}); setConfirmed(false);
  }, [submission, autoScore.band, autoScore.cefr, correctCount, totalQuestions]);

  if (!submission) return null;

  const handleGrade = async () => {
    if (feedback.trim().length < 5 || !Object.keys(skillScores).length || !confirmed) {
      pushToast({
        tone: 'danger',
        title: 'Chưa đủ dữ liệu đánh giá',
        description: 'Hãy chấm các kỹ năng đã quan sát, nhập nhận xét và xác nhận kết luận CEFR trước khi lưu.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiJson(
        `/api/v1/learning-paths/placement-submissions/${submission._id}/grade`,
        {
          method: 'POST',
          body: JSON.stringify({
            overallScore: Number(selectedBand),
            cefrLevel: selectedCefr,
            skillScores,
            teacherFeedback: feedback.trim(),
            strengths: [],
            weaknesses: [],
            approveLearningPath: false,
          }),
        },
      );

      if (res.ok) {
        pushToast({
          tone: 'success',
          title: 'Đã lưu nhận xét và gửi kết quả về Admin & Học viên',
          description: `Kết quả IELTS Band ${selectedBand} (${selectedCefr}) đã được cập nhật vào hồ sơ của học viên ${submission.studentName} và hệ thống Admin.`,
        });
        onGraded();
        onClose();
      } else {
        pushToast({ tone: 'danger', title: 'Lỗi lưu đánh giá', description: res.message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Đánh giá đầu vào của học viên" className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[var(--modal-backdrop)] overflow-y-auto">
      <div className="relative w-full max-w-2xl rounded-[12px] bg-surface border border-hairline shadow-[0_24px_48px_rgba(0,0,0,0.45)] p-6 space-y-5 my-auto max-h-[92vh] overflow-y-auto text-xs">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-hairline pb-3">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-ink flex items-center gap-2">
              <Award className="h-5 w-5 text-accent" />
              <span>Đánh giá &amp; Lời khuyên Lộ trình 1–1: {submission.studentName}</span>
            </h3>
            <p className="text-xs text-ink-secondary">
              Đề thi: <strong>{submission.testTitle}</strong> · Mục tiêu:{' '}
              <strong>{submission.targetGoal?.toUpperCase() || 'IELTS'}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-subtle text-ink-muted hover:text-ink cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Auto-Graded Result Card & Score Selector */}
        <div className="p-4 rounded-2xl bg-accent-soft/30 border border-accent-border/70 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" />
              <span className="font-bold text-sm text-ink">Kết quả bài làm (Hệ thống tự động chấm)</span>
            </div>
            <Badge tone="confirmed" className="font-bold">
              Chuẩn Cambridge IELTS
            </Badge>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
            <div className="p-3 rounded-xl bg-surface border border-hairline space-y-1">
              <label htmlFor="select-band" className="text-[11px] text-ink-muted block font-medium">
                IELTS Band
              </label>
              <select
                id="select-band"
                value={selectedBand}
                onChange={(e) => setSelectedBand(Number(e.target.value))}
                className="w-full text-base font-extrabold text-accent font-mono bg-subtle/50 px-2 py-1 rounded-lg border border-hairline focus:outline-hidden focus:border-accent"
              >
                {BAND_OPTIONS.map((b) => (
                  <option key={b} value={b}>
                    Band {b.toFixed(1)}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3 rounded-xl bg-surface border border-hairline space-y-1">
              <label htmlFor="select-cefr" className="text-[11px] text-ink-muted block font-medium">
                Trình độ CEFR
              </label>
              <select
                id="select-cefr"
                value={selectedCefr}
                onChange={(e) => setSelectedCefr(e.target.value as 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2')}
                className="w-full text-base font-extrabold text-ink font-mono bg-subtle/50 px-2 py-1 rounded-lg border border-hairline focus:outline-hidden focus:border-accent"
              >
                {CEFR_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c} {c === 'A1' ? '(Mất gốc / Cơ bản)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3 rounded-xl bg-surface border border-hairline space-y-1 col-span-2 sm:col-span-1">
              <span className="text-[11px] text-ink-muted block font-medium">Độ chính xác</span>
              <span className="text-xl font-extrabold text-ink font-mono block pt-0.5">
                {correctCount} / {totalQuestions} câu khách quan · kết quả tham khảo
              </span>
            </div>
          </div>

          {submission.submissionNote && (
            <p className="text-[11px] text-ink-secondary italic pt-1 border-t border-accent-border/40">
              Ghi chú của học viên: &quot;{submission.submissionNote}&quot;
            </p>
          )}
        </div>

        {/* Question-by-Question Breakdown */}
        {questions.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-ink flex items-center gap-1.5">
                <FileText className="h-4 w-4 text-ink-muted" />
                <span>Chi tiết bài làm từng câu ({correctCount}/{totalQuestions} câu đúng)</span>
              </h4>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2 pr-1 divide-y divide-hairline">
              {questions.map((q, idx) => {
                const studentAns = submission.answers?.[q.id]?.trim();
                const isCorrect = checkQuestionCorrect(q.correctAnswer, studentAns);

                return (
                  <div
                    key={q.id}
                    className={`p-3 rounded-xl border pt-2.5 space-y-1.5 ${
                      isCorrect
                        ? 'bg-emerald-500/5 border-emerald-500/30'
                        : 'bg-rose-500/5 border-rose-500/20'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-ink text-xs">
                        Câu {idx + 1}: {q.prompt}
                      </p>
                      {isCorrect ? (
                        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-700 text-[10px] font-bold">
                          <CheckCircle2 className="h-3 w-3" /> Đúng (+1)
                        </span>
                      ) : (
                        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-700 text-[10px] font-bold">
                          <XCircle className="h-3 w-3" /> Sai
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                      <span className="text-ink">
                        Học viên làm:{' '}
                        <strong className={isCorrect ? 'text-emerald-700' : 'text-rose-600'}>
                          {studentAns || '(Chưa điền đáp án)'}
                        </strong>
                      </span>
                      {!isCorrect && q.correctAnswer && (
                        <span className="text-ink-muted">
                          Đáp án đúng: <strong className="text-ink">{q.correctAnswer}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Teacher Feedback & Advice Form */}
        <section className="space-y-3"><h3 className="font-bold">Kết quả kỹ năng đã đánh giá thực tế</h3>
          <p className="text-sm">Chỉ nhập kỹ năng đã kiểm tra, thang điểm 0–100. Kỹ năng để trống sẽ cần đánh giá bổ sung.</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{Object.entries({ listening: 'Nghe', speaking: 'Nói', reading: 'Đọc', writing: 'Viết', vocabulary: 'Từ vựng', grammar: 'Ngữ pháp', pronunciation: 'Phát âm' }).map(([key, label]) => <label key={key} className="text-sm">{label}
            <input type="number" min={0} max={100} value={skillScores[key] ?? ''} placeholder="Chưa đánh giá" onChange={(e) => {
              const next = { ...skillScores }; if (e.target.value === '') delete next[key]; else next[key] = Number(e.target.value); setSkillScores(next);
            }} className="block w-full p-2 rounded-lg border border-hairline bg-surface" />
          </label>)}</div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />Tôi đã kiểm tra căn cứ thực tế và xác nhận mức CEFR đã chọn.</label>
          <p className="text-sm">Lộ trình được đề xuất theo kết quả này và cần được rà soát, duyệt riêng từng chặng.</p>
        </section>
        <div className="space-y-2 pt-2 border-t border-hairline">
          <label className="block font-semibold text-ink">
            Nhận xét chuyên môn &amp; Lời khuyên phương pháp học 1–1 *
          </label>
          <textarea
            rows={4}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Nhận xét chi tiết về phản xạ, từ vựng, ngữ pháp và lời khuyên để bứt phá mục tiêu..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-subtle border border-hairline text-ink text-xs focus:outline-hidden focus:border-accent leading-relaxed"
          />
          <p className="text-[11px] text-ink-muted">
            Nhận xét và kết quả này sẽ được lưu vào hệ thống, gửi thông báo trực tiếp đến học viên{' '}
            <strong className="text-accent">{submission.studentName}</strong> và đồng bộ với ban quản trị Admin.
          </p>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 border-t border-hairline pt-3">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={submitting}>
            <span>Đóng</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handleGrade()}
            disabled={submitting}
            className="font-bold shadow-md bg-accent text-white hover:opacity-95"
          >
            <Send className="h-4 w-4 mr-1.5" />
            <span>
              {submitting ? 'Đang gửi kết quả...' : 'Lưu nhận xét & Gửi kết quả về Admin & Học viên'}
            </span>
          </Button>
        </div>
      </div>
    </div>
  );
}
