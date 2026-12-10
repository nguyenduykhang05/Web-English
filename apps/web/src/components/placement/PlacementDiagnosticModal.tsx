import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Send,
  Shield,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { apiJson, getAccessToken, type ApiInstantDiagnosticDto } from '@/lib/apiClient';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';

export interface ApiPlacementTestDto {
  _id: string;
  title: string;
  description: string;
  targetGoal: string;
  paperLink: string;
  googleFormLink: string;
  instructions: string;
  durationMinutes: number;
}

export interface ApiPlacementSubmissionDto {
  _id: string;
  testId: string;
  testTitle: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  targetGoal: string;
  paperLink: string;
  googleFormLink: string;
  submissionNote?: string;
  googleFormResponseEmail?: string;
  status: 'submitted' | 'assigned' | 'graded';
  submittedAt: string;
  assignedTeacherName?: string;
  assignedAt?: string;
  gradedTeacherName?: string;
  gradedAt?: string;
  overallScore?: number;
  cefrLevel?: string;
  teacherFeedback?: string;
  strengths?: string[];
  weaknesses?: string[];
}

interface PlacementDiagnosticModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetGoal?: string;
  onGradedSuccess?: (cefr: string, score: number) => void;
}

export function PlacementDiagnosticModal({
  isOpen,
  onClose,
  targetGoal,
  onGradedSuccess,
}: PlacementDiagnosticModalProps) {
  const { lang, pushToast } = useUIStore();
  const navigate = useNavigate();
  const [tests, setTests] = useState<ApiPlacementTestDto[]>([]);
  const [selectedTest, setSelectedTest] = useState<ApiPlacementTestDto | null>(null);
  const [activeSubmission, setActiveSubmission] = useState<ApiPlacementSubmissionDto | null>(null);
  const [instantDiagnostic, setInstantDiagnostic] = useState<ApiInstantDiagnosticDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [generatingAiExam, setGeneratingAiExam] = useState(false);
  const [formEmail, setFormEmail] = useState('');
  const [submissionNote, setSubmissionNote] = useState('');

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const loadData = async () => {
      setLoading(true);
      try {
        const testsRes = await apiJson<ApiPlacementTestDto[]>(
          `/api/v1/learning-paths/placement-tests${targetGoal ? `?goal=${targetGoal}` : ''}`,
        );
        if (!cancelled && testsRes.ok) {
          const list = testsRes.data;
          if (list.length > 0) {
            setTests(list);
            setSelectedTest(list[0]);
          }
        }

        if (getAccessToken()) {
          const subRes = await apiJson<ApiPlacementSubmissionDto | null>(
            '/api/v1/learning-paths/placement-submissions/my-active',
          );
          if (!cancelled && subRes.ok && subRes.data) {
            const subData = subRes.data;
            setActiveSubmission(subData);
            if (subData.googleFormResponseEmail) {
              setFormEmail(subData.googleFormResponseEmail);
            }
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadData();
    return () => {
      cancelled = true;
    };
  }, [isOpen, targetGoal]);

  if (!isOpen) return null;

  const handleGenerateAiExam = async () => {
    if (!getAccessToken()) {
      pushToast({
        tone: 'danger',
        title: 'Chưa đăng nhập',
        description: 'Vui lòng đăng nhập tài khoản học viên để sinh đề kiểm tra AI.',
      });
      return;
    }
    setGeneratingAiExam(true);
    try {
      const res = await apiJson<{ testId: string; title: string; questionsCount: number }>(
        '/api/v1/ai/generate-placement-exam',
        {
          method: 'POST',
          body: JSON.stringify({ targetGoal: targetGoal || 'ielts' }),
        },
      );
      if (res.ok && res.data.testId) {
        pushToast({
          tone: 'success',
          title: 'Đã tạo đề kiểm tra đầu vào bằng AI',
          description: `${res.data.title} (${res.data.questionsCount} câu hỏi).`,
        });
        onClose();
        navigate(`/placement/exam/${res.data.testId}`);
      } else if (!res.ok) {
        pushToast({ tone: 'danger', title: 'Chưa thể tạo đề AI', description: res.message });
      }
    } finally {
      setGeneratingAiExam(false);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!selectedTest) return;
    if (!getAccessToken()) {
      pushToast({
        tone: 'danger',
        title: 'Chưa đăng nhập',
        description: 'Vui lòng đăng nhập để lưu kết quả bài kiểm tra đầu vào vào hồ sơ của bạn.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiJson<
        ApiPlacementSubmissionDto & { instantDiagnostic?: ApiInstantDiagnosticDto }
      >('/api/v1/learning-paths/placement-submissions/confirm', {
        method: 'POST',
        body: JSON.stringify({
          testId: selectedTest._id,
          googleFormResponseEmail: formEmail || undefined,
          submissionNote: submissionNote || undefined,
          targetGoal: targetGoal || selectedTest.targetGoal,
        }),
      });

      if (res.ok) {
        setActiveSubmission(res.data);
        if (res.data.instantDiagnostic) {
          setInstantDiagnostic(res.data.instantDiagnostic);
        }
        pushToast({
          tone: 'success',
          title: 'Đã xác nhận nộp bài thành công!',
          description: 'Ban học vụ sẽ phân công giáo viên chấm bài và phản hồi kết quả sớm nhất cho bạn.',
        });
      } else {
        pushToast({
          tone: 'danger',
          title: 'Lỗi nộp bài',
          description: res.message || 'Không thể xác nhận nộp bài. Vui lòng thử lại.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isGraded = activeSubmission?.status === 'graded';
  const isAssigned = activeSubmission?.status === 'assigned';
  const isSubmitted = activeSubmission?.status === 'submitted';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[var(--modal-backdrop)] overflow-y-auto animate-fadeIn"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-2xl rounded-[12px] bg-surface border border-hairline shadow-[0_24px_48px_rgba(0,0,0,0.45)] p-5 sm:p-7 space-y-6 my-auto max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent/15 text-accent">
                <Sparkles className="h-4 w-4" />
              </span>
              <h3 className="text-lg sm:text-xl font-bold text-ink">
                {lang === 'vi' ? 'Kiểm tra năng lực đầu vào 1-1' : 'Diagnostic Placement Test'}
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-ink-secondary">
              {lang === 'vi'
                ? 'Đề thi do Admin biên soạn & gửi qua Google Docs / Google Form. Giáo viên 1 kèm 1 sẽ chấm và thiết kế lộ trình riêng cho bạn.'
                : 'Curated by Admin via Google Docs & Form. Assigned teacher will grade and personalize your roadmap.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 rounded-full hover:bg-subtle text-ink-muted hover:text-ink ui-transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-ink-muted flex flex-col items-center gap-3">
            <div className="h-6 w-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
            <span>Đang tải đề kiểm tra đầu vào...</span>
          </div>
        ) : (
          <div className="space-y-5">
            {/* If Graded: Show Official Result */}
            {isGraded && (
              <div className="p-4 sm:p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-950 dark:text-emerald-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                    <span className="font-bold text-sm sm:text-base">
                      Đã hoàn thành đánh giá năng lực đầu vào!
                    </span>
                  </div>
                  <Badge tone="completed" className="text-sm font-mono font-bold">
                    CEFR {activeSubmission?.cefrLevel} · {activeSubmission?.overallScore}/100
                  </Badge>
                </div>
                <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                  Giảng viên <strong className="text-ink">{activeSubmission?.gradedTeacherName}</strong> đã chấm xong bài của bạn:
                </p>
                {activeSubmission?.teacherFeedback && (
                  <div className="p-3 rounded-xl bg-surface/80 border border-hairline text-xs sm:text-sm text-ink italic">
                    &quot;{activeSubmission.teacherFeedback}&quot;
                  </div>
                )}
                {activeSubmission?.weaknesses && activeSubmission.weaknesses.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-ink">Điểm yếu cần ưu tiên khắc phục trong lộ trình:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {activeSubmission.weaknesses.map((w) => (
                        <span key={w} className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs">
                          {w}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
                  <Link
                    to="/student/booking?view=book"
                    onClick={onClose}
                    className="px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs font-medium text-ink hover:border-accent"
                  >
                    Đặt 1 buổi học thử 1-1
                  </Link>
                  <Link
                    to="/student/billing"
                    onClick={onClose}
                    className="px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs font-medium text-ink hover:border-accent"
                  >
                    Xem gói học phù hợp
                  </Link>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      onClose();
                      if (onGradedSuccess && activeSubmission?.cefrLevel) {
                        onGradedSuccess(activeSubmission.cefrLevel, activeSubmission.overallScore ?? 80);
                      }
                    }}
                  >
                    <span>Xem lộ trình cá nhân hóa →</span>
                  </Button>
                </div>
              </div>
            )}

            {/* If In Review / Assigned: Show Waiting Status */}
            {(isSubmitted || isAssigned) && (
              <div className="p-4 sm:p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-950 dark:text-amber-200 space-y-2">
                <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
                  <Clock className="h-5 w-5 text-amber-600 shrink-0" />
                  <span>
                    {isAssigned
                      ? `Giảng viên ${activeSubmission?.assignedTeacherName || 'chuyên môn'} đang chấm bài kiểm tra của bạn`
                      : 'Đã nộp bài kiểm tra · Đang chờ Admin phân công Giáo viên chấm'}
                  </span>
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  {isAssigned
                    ? 'Giảng viên sẽ chấm điểm chi tiết 7 kỹ năng, phát hiện các điểm yếu cụ thể và thiết kế lộ trình học riêng biệt cho bạn trong 2-4 giờ tới.'
                    : 'Ban học vụ đã nhận được xác nhận nộp bài từ Google Form. Hệ thống sẽ phân công giáo viên và thông báo ngay khi có kết quả.'}
                </p>
                <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-accent" />
                    <span>Đã nộp ngày: {activeSubmission?.submittedAt ? new Date(activeSubmission.submittedAt).toLocaleString('vi-VN') : 'Gần đây'}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Link to="/student/booking?view=book" onClick={onClose} className="font-semibold text-accent hover:underline">
                      Đặt buổi học thử 1-1 →
                    </Link>
                    <Link to="/student/billing" onClick={onClose} className="font-semibold text-ink hover:underline">
                      Xem gói học →
                    </Link>
                  </div>
                </div>
                {instantDiagnostic && (
                  <div className="pt-2 border-t border-amber-500/20 text-xs space-y-1">
                    <p className="font-semibold text-ink">
                      Phân tích sơ bộ: CEFR {instantDiagnostic.estimatedCefr} · {instantDiagnostic.correctCount}/{instantDiagnostic.totalQuestions} câu đúng ({instantDiagnostic.autoScorePercent}%)
                    </p>
                    <p className="text-ink-secondary">{instantDiagnostic.aiNote}</p>
                  </div>
                )}
              </div>
            )}

            {/* 1-click AI Adaptive Placement Exam Generator */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-hairline">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Tạo đề kiểm tra đầu vào AI theo mục tiêu
                </p>
                <p className="text-xs text-ink-secondary">
                  Hệ thống sinh ngay đề thi đa kỹ năng 3 phần, chấm sơ bộ điểm mạnh/yếu và gợi ý lộ trình tức thì.
                </p>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={generatingAiExam}
                onClick={() => void handleGenerateAiExam()}
              >
                <span>{generatingAiExam ? 'Đang tạo đề AI...' : 'Tạo đề AI & Thi ngay'}</span>
              </Button>
            </div>

            {/* Placement Tests Selector if multiple */}
            {tests.length > 1 && (
              <div className="flex flex-wrap gap-2 pb-1">
                {tests.map((t) => (
                  <button
                    key={t._id}
                    type="button"
                    onClick={() => setSelectedTest(t)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-medium border ui-transition cursor-pointer',
                      selectedTest?._id === t._id
                        ? 'bg-accent-soft border-accent text-accent font-semibold'
                        : 'bg-surface border-hairline text-ink-secondary hover:text-ink',
                    )}
                  >
                    {t.title}
                  </button>
                ))}
              </div>
            )}

            {/* Placement Test Information & Action Links */}
            {selectedTest && (
              <div className="p-4 sm:p-5 rounded-2xl bg-subtle border border-hairline space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-accent shrink-0" />
                      <h4 className="font-bold text-base text-ink">{selectedTest.title}</h4>
                    </div>
                    <p className="text-xs text-ink-secondary">{selectedTest.description}</p>
                  </div>
                  <Badge tone="confirmed" className="font-mono">
                    <Clock className="h-3.5 w-3.5 mr-1" />
                    {selectedTest.durationMinutes} phút
                  </Badge>
                </div>

                {/* 1. Main Action: Dedicated Online Exam Room with Anti-Screenshot */}
                <Link
                  to={`/placement/exam/${selectedTest._id}`}
                  onClick={onClose}
                  className="w-full flex items-center justify-between p-4 rounded-[8px] bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white font-medium text-sm ui-transition group"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20 text-white">
                      <Shield className="h-5 w-5" />
                    </span>
                    <div className="text-left">
                      <p className="text-sm font-extrabold">VÀO PHÒNG THI ONLINE (TRANG RIÊNG BIỆT)</p>
                      <p className="text-[11px] opacity-90 font-normal">
                        Làm bài trực tiếp · Đề thi chuẩn IELTS · Tự động đếm giờ &amp; tính điểm Band
                      </p>
                    </div>
                  </div>
                  <span className="text-xs bg-white/25 px-2.5 py-1 rounded-lg">Bắt đầu thi →</span>
                </Link>

                {/* 2 Main External Action Links (Google Docs & Form) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <a
                    href={selectedTest.paperLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between p-3.5 rounded-xl bg-surface border border-hairline hover:border-accent hover:shadow-sm ui-transition group cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary-subtle)] text-[var(--accent-text)]">
                        <FileText className="h-4 w-4" />
                      </span>
                      <div className="text-left">
                        <p className="text-xs font-bold text-ink group-hover:text-accent">Bước 1: Link Đề thi</p>
                        <p className="text-[11px] text-ink-muted">Google Docs / Drive</p>
                      </div>
                    </div>
                    <ExternalLink className="h-4 w-4 text-ink-muted group-hover:text-accent" />
                  </a>

                  <a
                    href={selectedTest.googleFormLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between p-3.5 rounded-xl bg-surface border border-hairline hover:border-emerald-500 hover:shadow-sm ui-transition group cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
                        <Send className="h-4 w-4" />
                      </span>
                      <div className="text-left">
                        <p className="text-xs font-bold text-ink group-hover:text-emerald-600">Bước 2: Google Form</p>
                        <p className="text-[11px] text-ink-muted">Điền &amp; nộp đáp án</p>
                      </div>
                    </div>
                    <ExternalLink className="h-4 w-4 text-ink-muted group-hover:text-emerald-600" />
                  </a>
                </div>

                {selectedTest.instructions && (
                  <div className="p-3 rounded-xl bg-surface border border-hairline/80 text-xs text-ink-secondary space-y-1">
                    <span className="font-semibold text-ink flex items-center gap-1.5">
                      <AlertCircle className="h-3.5 w-3.5 text-accent" />
                      Hướng dẫn làm bài:
                    </span>
                    <p className="whitespace-pre-line leading-relaxed text-ink-secondary">
                      {selectedTest.instructions}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Confirmation Form (Step 3: Confirm Google Form Submission) */}
            {!isGraded && (
              <div className="p-4 sm:p-5 rounded-2xl bg-surface border border-hairline space-y-3">
                <h4 className="font-bold text-sm text-ink flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-accent" />
                  <span>Bước 3: Xác nhận đã nộp bài Google Form</span>
                </h4>
                <p className="text-xs text-ink-secondary">
                  Sau khi hoàn thành và bấm <strong>Gửi (Submit)</strong> trên Google Form, hãy điền email bạn đã sử dụng trong form và bấm nút xác nhận bên dưới:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">
                      Email đã điền trong Google Form
                    </label>
                    <input
                      type="email"
                      value={formEmail}
                      onChange={(e) => setFormEmail(e.target.value)}
                      placeholder="ví dụ: ban@gmail.com"
                      className="w-full px-3 py-2 rounded-xl bg-subtle border border-hairline text-xs text-ink focus:outline-hidden focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">
                      Ghi chú thêm (tùy chọn)
                    </label>
                    <input
                      type="text"
                      value={submissionNote}
                      onChange={(e) => setSubmissionNote(e.target.value)}
                      placeholder="Thời gian nộp bài, link bài nói nếu có..."
                      className="w-full px-3 py-2 rounded-xl bg-subtle border border-hairline text-xs text-ink focus:outline-hidden focus:border-accent"
                    />
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => void handleConfirmSubmit()}
                    disabled={submitting}
                    className="font-bold shadow-sm"
                  >
                    <Send className="h-4 w-4 mr-1.5" />
                    <span>
                      {submitting
                        ? 'Đang gửi xác nhận...'
                        : isSubmitted || isAssigned
                          ? 'Cập nhật lại xác nhận nộp bài'
                          : 'Xác nhận đã nộp bài Google Form'}
                    </span>
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
