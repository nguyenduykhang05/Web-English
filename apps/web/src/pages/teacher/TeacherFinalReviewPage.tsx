import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  MailCheck,
  Plus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  apiJson,
  downloadCourseResult,
  getAccessToken,
  type ApiCourseExamDto,
  type ApiEnrollmentDto,
} from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import type { SkillKey, SkillRatings } from '@/types/domain';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import '@/components/ops/opsWorkspace.css';

interface StudentRow {
  userId: string;
  user?: { fullName: string; email?: string; timezone?: string };
  currentCefr: string | null;
  measuredSkills?: string[];
  goal?: { goalType?: string; targetScore?: string; targetCefr?: string };
  skillScores?: SkillRatings;
  weaknesses?: string[];
  remainingSessions?: number;
}

interface DigestHighlight {
  sessionId?: string;
  summary?: string;
  strengths?: string[];
  weaknesses?: string[];
  nextFocus?: string;
  submittedAt?: string;
}

interface StudentDigestDto {
  currentCefr?: string | null;
  targetCefr?: string | null;
  paceStatus?: string;
  hasGuardianEmail?: boolean;
  attendance?: { attended?: number; upcoming?: number; missed?: number };
  homework?: { total?: number; submitted?: number; graded?: number };
  skillGrowth?: Record<string, { before?: number; current?: number; delta?: number }>;
  weaknesses?: string[];
  highlights?: DigestHighlight[];
}

type CefrChoice = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
type NextCourseRecommendation = 'accelerate' | 'keep' | 'review_weak';

const CORE_SKILLS: { key: SkillKey; label: string }[] = [
  { key: 'listening', label: 'Nghe' },
  { key: 'speaking', label: 'Nói' },
  { key: 'reading', label: 'Đọc' },
  { key: 'writing', label: 'Viết' },
];

const STRENGTH_TAGS = ['Phát âm rõ', 'Nhớ từ nhanh', 'Chủ động nói', 'Chăm làm bài tập'];
const IMPROVE_TAGS = ['Viết câu', 'Chính tả', 'Nghe câu dài', 'Phản xạ nói'];
const CEFR_OPTIONS: CefrChoice[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const DOT_LABELS: Record<number, string> = {
  1: 'Cần kèm sát',
  2: 'Cơ bản',
  3: 'Khá',
  4: 'Tốt',
  5: 'Xuất sắc',
};

function normalizeCefr(val?: string | null): CefrChoice {
  const upper = (val ?? '').toUpperCase();
  if (CEFR_OPTIONS.includes(upper as CefrChoice)) return upper as CefrChoice;
  return 'B1';
}

function toDotRating(score?: number): number {
  if (typeof score !== 'number' || Number.isNaN(score) || score <= 0) return 3;
  return Math.max(1, Math.min(5, Math.round(score / 20)));
}

export default function TeacherFinalReviewPage() {
  const pushToast = useUIStore((s) => s.pushToast);

  const [students, setStudents] = useState<StudentRow[]>([]);
  const [enrollments, setEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [loading, setLoading] = useState(false);

  const [digest, setDigest] = useState<StudentDigestDto | null>(null);
  const [exams, setExams] = useState<ApiCourseExamDto[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');

  // Step 1: Comprehension assessment (Item 17)
  const [skillDots, setSkillDots] = useState<Record<'listening' | 'speaking' | 'reading' | 'writing', number>>({
    listening: 4,
    speaking: 4,
    reading: 4,
    writing: 3,
  });
  const [reviewComment, setReviewComment] = useState('');
  const [selectedStrengths, setSelectedStrengths] = useState<string[]>(['Phát âm rõ', 'Chủ động nói']);
  const [selectedImprovements, setSelectedImprovements] = useState<string[]>(['Viết câu']);
  const [nextPace, setNextPace] = useState<NextCourseRecommendation>('keep');

  // Step 2: Create / Grade Final Exam (Item 18)
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createOralOnly, setCreateOralOnly] = useState(true);
  const [createTitle, setCreateTitle] = useState('Kiểm tra tổng kết cuối khóa 1-1');
  const [createCourseTitle, setCreateCourseTitle] = useState('');
  const [createInstructions, setCreateInstructions] = useState(
    'Đánh giá tổng hợp 4 kỹ năng Nghe - Nói - Đọc - Viết và mức độ đạt mục tiêu đầu ra cuối khóa.',
  );
  const [createTargetCefr, setCreateTargetCefr] = useState<CefrChoice>('B1');
  const [createPassingScore, setCreatePassingScore] = useState(70);
  const [createQuestionsText, setCreateQuestionsText] = useState(
    'Giới thiệu bản thân và tóm tắt chủ đề bạn tự tin nhất sau khóa học (3–5 câu).\nNêu 2 điểm ngữ pháp trọng tâm đã luyện và đặt 2 câu ví dụ.',
  );
  const [createEnrollmentId, setCreateEnrollmentId] = useState('');
  const [creatingExam, setCreatingExam] = useState(false);

  // Grading fields
  const [gradeScore, setGradeScore] = useState<number>(80);
  const [gradeCefr, setGradeCefr] = useState<CefrChoice>('B1');
  const [gradeSkills, setGradeSkills] = useState<Partial<SkillRatings>>({
    listening: 80,
    speaking: 80,
    reading: 80,
    writing: 70,
  });
  const [gradeEvalText, setGradeEvalText] = useState('');
  const [gradeNextSteps, setGradeNextSteps] = useState('');
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [notifySms, setNotifySms] = useState(true);
  const [markEnrollmentCompleted, setMarkEnrollmentCompleted] = useState(true);
  const [submittingGrade, setSubmittingGrade] = useState(false);

  // Step 3 Retake
  const [retakeQuestionsText, setRetakeQuestionsText] = useState(
    'Trả lời phỏng vấn ngắn 1-1 về chủ đề trọng tâm còn yếu.\nHoàn thành bài viết ngắn 60–80 từ theo cấu trúc đã ôn.',
  );
  const [submittingRetake, setSubmittingRetake] = useState(false);

  // Step 4 Parent Delivery (Item 19)
  const [sendingDigest, setSendingDigest] = useState(false);
  const [retryingDelivery, setRetryingDelivery] = useState(false);
  const [guardianShareUrl, setGuardianShareUrl] = useState('');
  const [generatingLink, setGeneratingLink] = useState(false);

  const selectedStudent = useMemo(
    () => students.find((s) => s.userId === selectedStudentId) ?? students[0] ?? null,
    [selectedStudentId, students],
  );

  const studentEnrollments = useMemo(
    () => enrollments.filter((e) => e.studentId === selectedStudent?.userId),
    [enrollments, selectedStudent?.userId],
  );

  const activeEnrollment = useMemo(
    () =>
      studentEnrollments.find((e) => e.status === 'active') ??
      studentEnrollments[0] ??
      null,
    [studentEnrollments],
  );

  const activeExam = useMemo(
    () => exams.find((ex) => ex.id === selectedExamId) ?? exams[0] ?? null,
    [exams, selectedExamId],
  );

  const loadStudentReviewData = useCallback(async (studentId: string) => {
    if (!studentId || !getAccessToken()) return;
    setLoading(true);
    const [digestRes, examsRes] = await Promise.all([
      apiJson<StudentDigestDto>(`/api/v1/reports/students/${encodeURIComponent(studentId)}/digest?days=180`),
      apiJson<ApiCourseExamDto[]>(`/api/v1/learning-paths/final-exams?studentId=${encodeURIComponent(studentId)}`),
    ]);
    setLoading(false);

    if (digestRes.ok) {
      setDigest(digestRes.data);
      const sg = digestRes.data.skillGrowth ?? {};
      const l = toDotRating(sg.listening?.current);
      const s = toDotRating(sg.speaking?.current);
      const r = toDotRating(sg.reading?.current);
      const w = toDotRating(sg.writing?.current);
      setSkillDots({ listening: l, speaking: s, reading: r, writing: w });
      setGradeSkills({
        listening: Math.round(sg.listening?.current ?? l * 20),
        speaking: Math.round(sg.speaking?.current ?? s * 20),
        reading: Math.round(sg.reading?.current ?? r * 20),
        writing: Math.round(sg.writing?.current ?? w * 20),
      });
      const firstHighlight = digestRes.data.highlights?.[0];
      if (firstHighlight?.summary) {
        setReviewComment(firstHighlight.summary);
      }
      if (digestRes.data.targetCefr) {
        setGradeCefr(normalizeCefr(digestRes.data.targetCefr));
        setCreateTargetCefr(normalizeCefr(digestRes.data.targetCefr));
      }
    } else {
      setDigest(null);
    }

    if (examsRes.ok) {
      setExams(examsRes.data);
      const latest = examsRes.data[0];
      setSelectedExamId(latest?.id ?? '');
      if (latest) {
        setGradeScore(
          typeof latest.overallScore === 'number'
            ? latest.overallScore
            : typeof latest.autoSuggestedScore === 'number'
              ? Math.round(latest.autoSuggestedScore)
              : 80,
        );
        setGradeCefr(normalizeCefr(latest.cefrResult ?? latest.targetCefr));
        if (latest.teacherEvaluation) setGradeEvalText(latest.teacherEvaluation);
        if (latest.nextSteps) setGradeNextSteps(latest.nextSteps);
      }
    } else {
      setExams([]);
      setSelectedExamId('');
    }
    setGuardianShareUrl('');
  }, []);

  const loadInitialData = useCallback(async () => {
    if (!getAccessToken()) return;
    setLoading(true);
    const [stuRes, enrRes] = await Promise.all([
      apiJson<{ items: StudentRow[] }>('/api/v1/students'),
      apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
    ]);
    setLoading(false);

    if (enrRes.ok) setEnrollments(enrRes.data);
    if (stuRes.ok && stuRes.data.items.length > 0) {
      setStudents(stuRes.data.items);
      const firstId = stuRes.data.items[0].userId;
      setSelectedStudentId(firstId);
      await loadStudentReviewData(firstId);
    }
  }, [loadStudentReviewData]);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    if (!selectedStudent) return;
    setCreateCourseTitle(
      activeEnrollment?.courseTitle ||
        activeEnrollment?.packageName ||
        `Khóa học 1-1 (${selectedStudent.currentCefr ?? 'Tiếng Anh tổng quát'})`,
    );
    setCreateEnrollmentId(activeEnrollment?.id ?? '');
  }, [activeEnrollment, selectedStudent]);

  const handleDotChange = (skill: 'listening' | 'speaking' | 'reading' | 'writing', dots: number) => {
    setSkillDots((prev) => ({ ...prev, [skill]: dots }));
    setGradeSkills((prev) => ({ ...prev, [skill]: dots * 20 }));
  };

  const toggleTag = (list: string[], setList: (next: string[]) => void, value: string) => {
    setList(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const buildComposedEvaluation = () => {
    const parts: string[] = [];
    if (reviewComment.trim()) parts.push(reviewComment.trim());
    if (selectedStrengths.length > 0) parts.push(`Điểm mạnh: ${selectedStrengths.join(', ')}.`);
    if (selectedImprovements.length > 0) parts.push(`Cần cải thiện: ${selectedImprovements.join(', ')}.`);
    const paceLabel =
      nextPace === 'accelerate'
        ? 'Đề xuất tăng tốc lên chặng tiếp theo (3 buổi/tuần).'
        : nextPace === 'review_weak'
          ? 'Đề xuất thêm buổi ôn luyện kỹ năng còn yếu trước khi lên khóa mới.'
          : 'Tiếp tục giữ ổn định lộ trình chuẩn 2 buổi/tuần ở cấp độ kế tiếp.';
    parts.push(paceLabel);
    return parts.join(' ');
  };

  const handleGoToStep2 = () => {
    if (!gradeEvalText.trim()) {
      setGradeEvalText(buildComposedEvaluation());
    }
    if (!gradeNextSteps.trim()) {
      setGradeNextSteps(
        nextPace === 'accelerate'
          ? 'Chuyển lên khóa tiếp theo với tốc độ tăng cường 3 buổi/tuần.'
          : nextPace === 'review_weak'
            ? `Ôn tập trọng tâm (${selectedImprovements.join(', ') || 'kỹ năng nền tảng'}) thêm 2 buổi trước khi lên khóa mới.`
            : 'Tiếp tục lộ trình chuẩn ở cấp độ kế tiếp, duy trì đều đặn 2 buổi/tuần.',
      );
    }
    setStep(2);
  };

  const handleCreateFinalExam = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !getAccessToken()) return;
    const prompts = createOralOnly
      ? []
      : createQuestionsText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);

    if (!createOralOnly && prompts.length === 0) {
      pushToast({ tone: 'danger', title: 'Hãy nhập ít nhất 1 câu hỏi hoặc chọn Chấm vấn đáp 1-1' });
      return;
    }
    setCreatingExam(true);
    const res = await apiJson<ApiCourseExamDto>('/api/v1/learning-paths/final-exams', {
      method: 'POST',
      body: JSON.stringify({
        studentId: selectedStudent.userId,
        enrollmentId: createEnrollmentId || undefined,
        courseTitle: createCourseTitle.trim() || 'Khóa học 1-1',
        title: createTitle.trim() || 'Kiểm tra tổng kết cuối khóa',
        instructions: createInstructions.trim(),
        targetCefr: createTargetCefr,
        passingScore: createPassingScore,
        questions: prompts.map((prompt, idx) => ({
          id: `final-q-${idx + 1}`,
          prompt,
          maxPoints: Math.max(10, Math.round(100 / prompts.length)),
        })),
      }),
    });
    setCreatingExam(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Tạo đề cuối khóa thất bại', description: res.message });
      return;
    }
    pushToast({
      tone: 'success',
      title: createOralOnly
        ? 'Đã tạo phiên chấm vấn đáp cuối khóa 1-1'
        : 'Đã giao đề kiểm tra cuối khóa cho học viên',
    });
    setShowCreateForm(false);
    await loadStudentReviewData(selectedStudent.userId);
    setSelectedExamId(res.data.id);
  };

  const handleSubmitGrade = async () => {
    if (!activeExam || !selectedStudent || !getAccessToken()) return;
    const evalText = (gradeEvalText.trim() || buildComposedEvaluation()).trim();
    if (evalText.length < 5) {
      pushToast({ tone: 'danger', title: 'Vui lòng nhập nhận xét tối thiểu 5 ký tự' });
      return;
    }
    const willPass = gradeScore >= activeExam.passingScore;
    setSubmittingGrade(true);
    const res = await apiJson<ApiCourseExamDto>(
      `/api/v1/learning-paths/final-exams/${activeExam.id}/grade`,
      {
        method: 'POST',
        body: JSON.stringify({
          overallScore: Number(gradeScore),
          passingScore: activeExam.passingScore,
          passed: willPass,
          cefrResult: gradeCefr,
          teacherEvaluation: evalText,
          nextSteps: gradeNextSteps.trim() || undefined,
          skillScores: gradeSkills,
          markEnrollmentCompleted: willPass ? markEnrollmentCompleted : false,
          notifyEmail,
          notifySms,
        }),
      },
    );
    setSubmittingGrade(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Lưu kết quả chấm thất bại', description: res.message });
      return;
    }
    pushToast({
      tone: 'success',
      title: willPass ? 'Đã xác nhận ĐẠT cuối khóa' : 'Đã lưu kết quả CHƯA ĐẠT (cần ôn/thi lại)',
    });
    await loadStudentReviewData(selectedStudent.userId);
    setStep(4);
  };

  const handleCreateRetake = async () => {
    if (!activeExam || !selectedStudent || !getAccessToken()) return;
    const prompts = retakeQuestionsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (prompts.length === 0) {
      pushToast({ tone: 'danger', title: 'Đề thi lại cần ít nhất 1 câu hỏi kiểm tra' });
      return;
    }
    setSubmittingRetake(true);
    const res = await apiJson<ApiCourseExamDto>(
      `/api/v1/learning-paths/final-exams/${activeExam.id}/retake`,
      {
        method: 'POST',
        body: JSON.stringify({
          title: `${activeExam.title} (Thi lại)`,
          instructions: `Bài kiểm tra bổ sung sau lần chấm chưa đạt. ${activeExam.instructions}`,
          targetCefr: normalizeCefr(activeExam.targetCefr),
          passingScore: activeExam.passingScore,
          questions: prompts.map((prompt, idx) => ({
            id: `retake-q-${idx + 1}`,
            prompt,
            maxPoints: Math.max(10, Math.round(100 / prompts.length)),
          })),
        }),
      },
    );
    setSubmittingRetake(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Cấp đề thi lại thất bại', description: res.message });
      return;
    }
    pushToast({ tone: 'success', title: 'Đã giao đề thi lại cho học viên' });
    await loadStudentReviewData(selectedStudent.userId);
    setSelectedExamId(res.data.id);
    setStep(2);
  };

  const handleSendParentDigest = async () => {
    if (!selectedStudent || !getAccessToken()) return;
    setSendingDigest(true);
    const res = await apiJson<{ sent: boolean; reason?: string }>(
      `/api/v1/reports/students/${selectedStudent.userId}/digest/send`,
      { method: 'POST', body: JSON.stringify({ days: 90 }) },
    );
    setSendingDigest(false);
    if (res.ok && res.data.sent) {
      pushToast({ tone: 'success', title: 'Đã gửi báo cáo tiến bộ cuối khóa cho phụ huynh' });
    } else {
      pushToast({
        tone: 'neutral',
        title: 'Chưa gửi được email tự động cho phụ huynh',
        description:
          (res.ok && res.data.reason) ||
          'Vui lòng kiểm tra email phụ huynh hoặc dùng liên kết báo cáo trực tiếp bên dưới.',
      });
    }
  };

  const handleCopyGuardianLink = async () => {
    if (!selectedStudent || !getAccessToken()) return;
    setGeneratingLink(true);
    const res = await apiJson<{ url?: string; shareUrl?: string; path?: string }>(
      `/api/v1/students/${selectedStudent.userId}/guardian-link`,
      { method: 'POST' },
    );
    setGeneratingLink(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Không tạo được liên kết phụ huynh', description: res.message });
      return;
    }
    const raw =
      res.data.url ||
      res.data.shareUrl ||
      (res.data.path ? `${window.location.origin}${res.data.path}` : '');
    if (raw) {
      setGuardianShareUrl(raw);
      await navigator.clipboard?.writeText(raw).catch(() => undefined);
      pushToast({ tone: 'success', title: 'Đã tạo & sao chép liên kết báo cáo cho phụ huynh' });
    }
  };

  const handleRetryDelivery = async () => {
    if (!activeExam || !selectedStudent || !getAccessToken()) return;
    setRetryingDelivery(true);
    const res = await apiJson(`/api/v1/learning-paths/final-exams/${activeExam.id}/retry-delivery`, {
      method: 'POST',
    });
    setRetryingDelivery(false);
    pushToast({
      tone: res.ok ? 'success' : 'danger',
      title: res.ok ? 'Đã thử gửi lại thông báo kết quả' : 'Thử gửi lại thất bại',
    });
    if (res.ok) await loadStudentReviewData(selectedStudent.userId);
  };

  // Derive chart columns from session highlights or current skill snapshot
  const sessionTrendBars = useMemo(() => {
    const highlights = digest?.highlights ?? [];
    if (highlights.length > 0) {
      return highlights
        .slice(0, 8)
        .reverse()
        .map((h, idx) => ({
          label: `B${idx + 1}`,
          score: Math.min(5, Math.max(2, (h.strengths?.length ?? 1) + 3)),
          caption: h.summary ?? 'Buổi học',
        }));
    }
    return [];
  }, [digest?.highlights]);

  const currentOverallStatusBadge = () => {
    if (!activeExam) return { tone: 'proposed' as const, label: 'Chờ tạo bài đánh giá' };
    if (activeExam.status === 'graded') {
      return activeExam.passed
        ? { tone: 'completed' as const, label: `Đã chấm đạt (${activeExam.overallScore ?? 0}/100)` }
        : { tone: 'alert' as const, label: `Chưa đạt (${activeExam.overallScore ?? 0}/100)` };
    }
    if (activeExam.status === 'submitted') {
      return { tone: 'confirmed' as const, label: 'Học viên đã nộp · Chờ chấm' };
    }
    return { tone: 'proposed' as const, label: 'Chờ hoàn thành đánh giá' };
  };

  const statusBadge = currentOverallStatusBadge();
  const stepItems: { num: 1 | 2 | 3 | 4; label: string }[] = [
    { num: 1, label: 'Đánh giá tiếp thu' },
    { num: 2, label: 'Giao và chấm test cuối khóa' },
    { num: 3, label: 'Xác nhận đạt hoặc chưa đạt' },
    { num: 4, label: 'Gửi kết quả cho phụ huynh' },
  ];

  const canDirectGrade =
    Boolean(activeExam) &&
    activeExam?.status !== 'graded' &&
    (activeExam?.status === 'submitted' || (activeExam?.examQuestions.length ?? 0) === 0);

  return (
    <div className="space-y-5">
      <header className="ops-head">
        <div>
          <div className="ops-breadcrumb">
            <Link to="/teacher/students">Học viên của tôi</Link>
            <span>/</span>
            <span>{selectedStudent?.user?.fullName ?? 'Đang tải'}</span>
            <span>/</span>
            <span>Đánh giá cuối khóa</span>
          </div>
          <div className="ops-head-title-row">
            <h1>Đánh giá cuối khóa</h1>
            <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>
          </div>
          <p>
            Tổng hợp mức độ tiếp thu sau từng buổi học, chấm test cuối khóa và gửi báo cáo cho phụ huynh.
          </p>
        </div>

        <div className="ops-head-actions">
          {step > 1 && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3 | 4) : 1))}
            >
              <ArrowLeft size={14} />
              Quay lại
            </Button>
          )}
          {step === 1 && (
            <Button type="button" onClick={handleGoToStep2} disabled={!selectedStudent}>
              Tiếp: Chấm test cuối khóa
              <ArrowRight size={14} />
            </Button>
          )}
          {step === 2 && (
            <Button type="button" onClick={() => setStep(3)} disabled={!selectedStudent}>
              Tiếp: Xác nhận kết quả
              <ArrowRight size={14} />
            </Button>
          )}
          {step === 3 && (
            <Button type="button" variant="secondary" onClick={() => setStep(4)} disabled={!selectedStudent}>
              Sang bước gửi phụ huynh
              <ArrowRight size={14} />
            </Button>
          )}
          {activeExam?.status === 'graded' && (
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                const ok = await downloadCourseResult(activeExam.id);
                if (!ok) {
                  pushToast({ tone: 'danger', title: 'Không tải được bảng điểm CSV' });
                }
              }}
            >
              <Download size={14} />
              Tải CSV
            </Button>
          )}
        </div>
      </header>

      {!selectedStudent ? (
        <div className="ops-surface">
          <div className="ops-section text-sm text-ink-secondary py-10 text-center">
            {loading
              ? 'Đang tải danh sách học viên...'
              : 'Chưa có học viên nào được phân công cho tài khoản giáo viên này.'}
          </div>
        </div>
      ) : (
        <div className="ops-split">
          {/* Left Rail: Student Picker + 4-Step Flow */}
          <aside className="ops-surface">
            <div className="ops-section">
              <div className="ops-section-head">
                <h2 className="ops-section-title">Học viên của tôi</h2>
                <span className="ops-section-sub">{students.length}</span>
              </div>
              <div className="ops-pick-list">
                {students.map((stu) => {
                  const active = stu.userId === selectedStudent.userId;
                  const stuEnr = enrollments.find((e) => e.studentId === stu.userId);
                  return (
                    <button
                      key={stu.userId}
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(stu.userId);
                        void loadStudentReviewData(stu.userId);
                      }}
                      className={`ops-pick-btn ${active ? 'ops-pick-btn--active' : ''}`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink truncate">
                          {stu.user?.fullName ?? stu.userId}
                        </div>
                        <div className="text-[11px] text-ink-secondary truncate">
                          {stuEnr?.courseTitle ?? stuEnr?.packageName ?? 'Lộ trình 1-1'} · CEFR {stu.currentCefr ?? '—'}
                        </div>
                      </div>
                      <Badge tone={active ? 'confirmed' : 'neutral'}>
                        {stu.remainingSessions ?? stuEnr?.remainingSessions ?? 0}b
                      </Badge>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="ops-section">
              <div className="ops-section-head">
                <h2 className="ops-section-title">Các bước cuối khóa</h2>
              </div>
              <nav className="ops-stepper" aria-label="Quy trình 4 bước đánh giá cuối khóa">
                {stepItems.map((item) => (
                  <button
                    key={item.num}
                    type="button"
                    onClick={() => setStep(item.num)}
                    className={`ops-step-btn ${step === item.num ? 'ops-step-btn--active' : ''}`}
                  >
                    <span className="ops-step-num">{item.num}</span>
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>
          </aside>

          {/* Right Main Workspace */}
          <section className="ops-surface">
            {/* Persistent Student Context Strip */}
            <div className="ops-section">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="ops-avatar">
                    {(selectedStudent.user?.fullName ?? 'HV').slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-base font-semibold text-ink truncate">
                      {selectedStudent.user?.fullName ?? 'Học viên'}
                    </div>
                    <div className="text-xs text-ink-secondary truncate">
                      {activeEnrollment?.courseTitle ?? activeEnrollment?.packageName ?? 'Khóa học cá nhân hóa'} ·{' '}
                      Đầu vào: CEFR {digest?.currentCefr ?? selectedStudent.currentCefr ?? '—'} → Mục tiêu:{' '}
                      {digest?.targetCefr ?? selectedStudent.goal?.targetCefr ?? '—'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone="neutral">
                    Đã học {digest?.attendance?.attended ?? 0} buổi
                  </Badge>
                  <Badge tone="neutral">
                    Bài tập {digest?.homework?.graded ?? 0}/{digest?.homework?.total ?? 0}
                  </Badge>
                  <Badge tone={digest?.hasGuardianEmail ? 'completed' : 'proposed'}>
                    {digest?.hasGuardianEmail ? 'Có email phụ huynh' : 'Chưa có email phụ huynh'}
                  </Badge>
                </div>
              </div>
            </div>

            {/* STEP 1 — ITEM 17: Comprehension Review */}
            {step === 1 && (
              <>
                <div className="ops-section">
                  <div className="ops-section-head">
                    <div>
                      <h2 className="ops-section-title">Tiếp thu từng buổi học gần đây</h2>
                      <div className="ops-section-sub">Lấy từ ghi nhận và đánh giá sau buổi học</div>
                    </div>
                    <Badge tone="confirmed">{digest?.highlights?.length ?? 0} buổi đã ghi nhận</Badge>
                  </div>
                  {sessionTrendBars.length === 0 ? (
                    <div className="text-xs text-ink-secondary py-3">
                      Chưa có nhật ký buổi học gần đây cho học viên này. Bạn vẫn có thể chấm mức tiếp thu tổng quan từng kỹ năng bên dưới.
                    </div>
                  ) : (
                    <div className="ops-chart-cols">
                      {sessionTrendBars.map((bar, idx) => (
                        <div key={idx} className="ops-chart-col" title={bar.caption}>
                          <span className="ops-chart-val">{bar.score}/5</span>
                          <div className="ops-chart-bar" style={{ height: `${bar.score * 16}px` }} />
                          <span className="ops-chart-lbl">{bar.label}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="ops-section">
                  <div className="ops-section-head">
                    <h2 className="ops-section-title">Mức tiếp thu theo kỹ năng (thang 1–5)</h2>
                    <span className="ops-section-sub">Chạm để chấm từng kỹ năng</span>
                  </div>
                  <div className="space-y-3">
                    {CORE_SKILLS.map((sk) => {
                      const key = sk.key as 'listening' | 'speaking' | 'reading' | 'writing';
                      const rating = skillDots[key];
                      return (
                        <div
                          key={sk.key}
                          className="flex flex-wrap items-center justify-between gap-3 py-1.5"
                        >
                          <span className="text-sm font-medium text-ink w-24">{sk.label}</span>
                          <div className="flex items-center gap-3">
                            <div className="ops-dots" role="radiogroup" aria-label={`Mức tiếp thu ${sk.label}`}>
                              {[1, 2, 3, 4, 5].map((val) => (
                                <button
                                  key={val}
                                  type="button"
                                  aria-label={`${sk.label} ${val} trên 5`}
                                  onClick={() => handleDotChange(key, val)}
                                  className={`ops-dot-btn ${val <= rating ? 'ops-dot-btn--filled' : ''}`}
                                />
                              ))}
                            </div>
                            <span className="text-xs font-medium text-ink-secondary w-20 text-right">
                              {DOT_LABELS[rating]}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="ops-section space-y-4">
                  <h2 className="ops-section-title">Nhận xét tổng kết gửi phụ huynh</h2>
                  <div>
                    <label htmlFor="final-review-comment" className="block text-xs font-medium text-ink-secondary mb-1.5">
                      Nhận xét chi tiết của giáo viên
                    </label>
                    <textarea
                      id="final-review-comment"
                      rows={3}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Ghi nhận sự tiến bộ nổi bật, thái độ học tập và điểm cần lưu ý ở khóa tiếp theo..."
                      className="w-full p-2.5 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm text-ink"
                    />
                  </div>

                  <div>
                    <div className="text-xs font-medium text-ink-secondary mb-2">Điểm mạnh</div>
                    <div className="ops-pill-group">
                      {STRENGTH_TAGS.map((tag) => {
                        const active = selectedStrengths.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleTag(selectedStrengths, setSelectedStrengths, tag)}
                            className={`ops-pill-btn ${active ? 'ops-pill-btn--active' : ''}`}
                          >
                            {active ? '✓ ' : ''}
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-medium text-ink-secondary mb-2">Cần cải thiện</div>
                    <div className="ops-pill-group">
                      {IMPROVE_TAGS.map((tag) => {
                        const active = selectedImprovements.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleTag(selectedImprovements, setSelectedImprovements, tag)}
                            className={`ops-pill-btn ${active ? 'ops-pill-btn--active' : ''}`}
                          >
                            {active ? '✓ ' : ''}
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="ops-section">
                  <div className="ops-section-head">
                    <div>
                      <h2 className="ops-section-title">Gợi ý cho khóa tiếp theo</h2>
                      <div className="ops-section-sub">Áp dụng nếu học viên đạt bài test cuối khóa</div>
                    </div>
                  </div>
                  <div className="ops-pace-grid">
                    {[
                      {
                        id: 'accelerate' as const,
                        title: 'Tăng tốc',
                        desc: 'Lên trình độ tiếp theo với 3 buổi mỗi tuần.',
                      },
                      {
                        id: 'keep' as const,
                        title: 'Giữ nguyên',
                        desc: 'Lên trình độ tiếp theo theo nhịp chuẩn 2 buổi/tuần.',
                      },
                      {
                        id: 'review_weak' as const,
                        title: 'Ôn lại bài yếu',
                        desc: 'Bổ sung 2 buổi củng cố kỹ năng yếu trước khi lên khóa mới.',
                      },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNextPace(opt.id)}
                        className={`ops-pace-opt ${nextPace === opt.id ? 'ops-pace-opt--active' : ''}`}
                      >
                        <div className="text-sm font-semibold text-ink">{opt.title}</div>
                        <div className="text-xs text-ink-secondary">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* STEP 2 — ITEM 18: Assign & Grade Final Exam */}
            {step === 2 && (
              <>
                <div className="ops-section">
                  <div className="ops-section-head">
                    <div>
                      <h2 className="ops-section-title">Đề kiểm tra cuối khóa ({exams.length})</h2>
                      <div className="ops-section-sub">Chọn đề để chấm điểm hoặc tạo phiên đánh giá mới</div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={showCreateForm ? 'secondary' : 'primary'}
                      onClick={() => setShowCreateForm((v) => !v)}
                    >
                      <Plus size={14} />
                      {showCreateForm ? 'Đóng biểu mẫu' : 'Tạo bài test cuối khóa'}
                    </Button>
                  </div>

                  {showCreateForm && (
                    <form
                      onSubmit={handleCreateFinalExam}
                      className="p-4 mb-4 rounded-[var(--radius-md)] border border-hairline bg-surface-elevated space-y-3"
                    >
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        <label className="inline-flex items-center gap-2 font-medium text-ink cursor-pointer">
                          <input
                            type="checkbox"
                            checked={createOralOnly}
                            onChange={(e) => setCreateOralOnly(e.target.checked)}
                          />
                          Chấm vấn đáp trực tiếp 1-1 (không cần học viên tự nộp form)
                        </label>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-ink-secondary mb-1">
                            Tên bài đánh giá
                          </label>
                          <input
                            required
                            minLength={2}
                            value={createTitle}
                            onChange={(e) => setCreateTitle(e.target.value)}
                            className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-ink-secondary mb-1">
                            Khóa học / Gói áp dụng
                          </label>
                          <input
                            required
                            minLength={2}
                            value={createCourseTitle}
                            onChange={(e) => setCreateCourseTitle(e.target.value)}
                            className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-ink-secondary mb-1">
                            Mục tiêu CEFR
                          </label>
                          <select
                            value={createTargetCefr}
                            onChange={(e) => setCreateTargetCefr(e.target.value as CefrChoice)}
                            className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                          >
                            {CEFR_OPTIONS.map((c) => (
                              <option key={c} value={c}>
                                CEFR {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-ink-secondary mb-1">
                            Điểm đạt tối thiểu (40–100)
                          </label>
                          <input
                            type="number"
                            min={40}
                            max={100}
                            value={createPassingScore}
                            onChange={(e) => setCreatePassingScore(Number(e.target.value) || 70)}
                            className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                          />
                        </div>
                        {studentEnrollments.length > 0 && (
                          <div>
                            <label className="block text-xs font-medium text-ink-secondary mb-1">
                              Gói đăng ký liên kết
                            </label>
                            <select
                              value={createEnrollmentId}
                              onChange={(e) => setCreateEnrollmentId(e.target.value)}
                              className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                            >
                              {studentEnrollments.map((enr) => (
                                <option key={enr.id} value={enr.id}>
                                  {enr.courseTitle || enr.packageName || enr.id}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-ink-secondary mb-1">
                          Hướng dẫn &amp; tiêu chí đánh giá
                        </label>
                        <textarea
                          rows={2}
                          required
                          minLength={5}
                          value={createInstructions}
                          onChange={(e) => setCreateInstructions(e.target.value)}
                          className="w-full p-2.5 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                        />
                      </div>

                      {!createOralOnly && (
                        <div>
                          <label className="block text-xs font-medium text-ink-secondary mb-1">
                            Danh sách câu hỏi (mỗi dòng 1 câu)
                          </label>
                          <textarea
                            rows={3}
                            value={createQuestionsText}
                            onChange={(e) => setCreateQuestionsText(e.target.value)}
                            className="w-full p-2.5 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                          />
                        </div>
                      )}

                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="secondary" size="sm" onClick={() => setShowCreateForm(false)}>
                          Hủy
                        </Button>
                        <Button type="submit" size="sm" disabled={creatingExam}>
                          {creatingExam ? 'Đang tạo...' : 'Xác nhận tạo bài test'}
                        </Button>
                      </div>
                    </form>
                  )}

                  {exams.length === 0 ? (
                    <div className="text-sm text-ink-secondary py-4">
                      Học viên chưa có bài kiểm tra cuối khóa nào. Nhấn &ldquo;Tạo bài test cuối khóa&rdquo; để khởi tạo đề vấn đáp 1-1 hoặc đề tự luận.
                    </div>
                  ) : (
                    <div className="ops-row-list">
                      {exams.map((ex) => {
                        const selected = ex.id === activeExam?.id;
                        const label =
                          ex.status === 'graded'
                            ? ex.passed
                              ? `Đạt · ${ex.overallScore ?? 0}/100`
                              : `Chưa đạt · ${ex.overallScore ?? 0}/100`
                            : ex.status === 'submitted'
                              ? 'Đã nộp bài'
                              : ex.examQuestions.length === 0
                                ? 'Vấn đáp 1-1 · Sẵn sàng chấm'
                                : 'Đã giao · Chờ học viên nộp';
                        return (
                          <div key={ex.id} className="ops-row">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="text-sm font-semibold text-ink">
                                  {ex.title}{' '}
                                  {ex.attemptNumber && ex.attemptNumber > 1 ? `(Lần ${ex.attemptNumber})` : ''}
                                </div>
                                <div className="text-xs text-ink-secondary">
                                  {ex.courseTitle} · Mục tiêu CEFR {ex.targetCefr} · Ngưỡng đạt {ex.passingScore}/100
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge
                                  tone={
                                    ex.status === 'graded'
                                      ? ex.passed
                                        ? 'completed'
                                        : 'alert'
                                      : ex.status === 'submitted'
                                        ? 'confirmed'
                                        : 'proposed'
                                  }
                                >
                                  {label}
                                </Badge>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={selected ? 'primary' : 'secondary'}
                                  onClick={() => {
                                    setSelectedExamId(ex.id);
                                    if (typeof ex.overallScore === 'number') setGradeScore(ex.overallScore);
                                    if (ex.teacherEvaluation) setGradeEvalText(ex.teacherEvaluation);
                                    if (ex.cefrResult) setGradeCefr(normalizeCefr(ex.cefrResult));
                                  }}
                                >
                                  {selected ? 'Đang chọn' : 'Chọn chấm'}
                                </Button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {activeExam && (
                  <div className="ops-section space-y-4">
                    <div className="ops-section-head">
                      <div>
                        <h2 className="ops-section-title">Chấm điểm bài: {activeExam.title}</h2>
                        <div className="ops-section-sub">
                          {activeExam.examQuestions.length > 0
                            ? `${activeExam.submittedAnswers.length}/${activeExam.examQuestions.length} câu trả lời đã nộp`
                            : 'Đánh giá trực tiếp kỹ năng thực hành 1-1 cùng giáo viên'}
                        </div>
                      </div>
                      {typeof activeExam.autoSuggestedScore === 'number' && (
                        <Badge tone="confirmed">Điểm gợi ý: {Math.round(activeExam.autoSuggestedScore)}/100</Badge>
                      )}
                    </div>

                    {activeExam.examQuestions.length > 0 && activeExam.status === 'assigned' && (
                      <div className="ops-notice">
                        Bài thi viết này có {activeExam.examQuestions.length} câu hỏi và học viên chưa nộp bài. Hệ thống chỉ cho phép lưu điểm sau khi học viên nộp bài, hoặc bạn có thể tạo một phiên &ldquo;Chấm vấn đáp trực tiếp 1-1&rdquo; ở trên để chấm ngay.
                      </div>
                    )}

                    {activeExam.examQuestions.length > 0 && activeExam.submittedAnswers.length > 0 && (
                      <div className="ops-row-list">
                        {activeExam.examQuestions.map((q, idx) => {
                          const ans = activeExam.submittedAnswers.find((a) => a.questionId === q.id);
                          return (
                            <div key={q.id} className="ops-row">
                              <div className="text-xs font-semibold text-ink">
                                Câu {idx + 1}: {q.prompt}
                              </div>
                              <div className="text-xs text-ink-secondary">
                                Trả lời của học viên: {ans?.answer || '(Bỏ trống)'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-ink-secondary mb-1">
                          Tổng điểm cuối khóa (0–100)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          value={gradeScore}
                          onChange={(e) => setGradeScore(Number(e.target.value))}
                          className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm text-ink"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-ink-secondary mb-1">
                          Trình độ CEFR đạt được
                        </label>
                        <select
                          value={gradeCefr}
                          onChange={(e) => setGradeCefr(e.target.value as CefrChoice)}
                          className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm text-ink"
                        >
                          {CEFR_OPTIONS.map((c) => (
                            <option key={c} value={c}>
                              CEFR {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-medium text-ink-secondary mb-2">
                        Điểm chi tiết 4 kỹ năng (thang 100)
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        {CORE_SKILLS.map((sk) => (
                          <label key={sk.key} className="text-xs text-ink-secondary">
                            {SKILL_LABELS[sk.key]?.vi ?? sk.label}
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={gradeSkills[sk.key] ?? ''}
                              onChange={(e) =>
                                setGradeSkills((prev) => ({
                                  ...prev,
                                  [sk.key]: e.target.value === '' ? undefined : Number(e.target.value),
                                }))
                              }
                              className="w-full h-9 px-2.5 mt-1 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm text-ink"
                            />
                          </label>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ink-secondary mb-1">
                        Nhận xét kết quả bài thi cuối khóa
                      </label>
                      <textarea
                        rows={3}
                        value={gradeEvalText}
                        onChange={(e) => setGradeEvalText(e.target.value)}
                        placeholder="Đánh giá kết quả thực tế của bài thi và tiến bộ so với đầu khóa..."
                        className="w-full p-2.5 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm text-ink"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ink-secondary mb-1">
                        Đề xuất lộ trình bước tiếp theo
                      </label>
                      <input
                        value={gradeNextSteps}
                        onChange={(e) => setGradeNextSteps(e.target.value)}
                        placeholder="Ví dụ: Chuyển lên cấp độ tiếp theo với nhịp 2 buổi/tuần..."
                        className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm text-ink"
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            {/* STEP 3 — ITEM 18: Confirm Pass / Fail & Retake */}
            {step === 3 && (
              <div className="ops-section space-y-5">
                {!activeExam ? (
                  <div className="text-sm text-ink-secondary py-6">
                    Chưa có bài kiểm tra nào được chọn. Hãy quay lại Bước 2 để tạo hoặc chọn bài test cuối khóa.
                  </div>
                ) : (
                  <>
                    <div className="ops-section-head">
                      <div>
                        <h2 className="ops-section-title">Xác nhận kết quả Đạt / Chưa đạt</h2>
                        <div className="ops-section-sub">
                          Đối chiếu điểm chấm với ngưỡng đạt {activeExam.passingScore}/100 của khóa {activeExam.courseTitle}
                        </div>
                      </div>
                      <Badge tone={gradeScore >= activeExam.passingScore ? 'completed' : 'alert'}>
                        {gradeScore >= activeExam.passingScore ? 'ĐẠT KHÓA HỌC' : 'CHƯA ĐẠT · CẦN ÔN / THI LẠI'}
                      </Badge>
                    </div>

                    <div className="ops-kv-list p-4 rounded-[var(--radius-md)] border border-hairline bg-surface-elevated">
                      <div className="ops-kv-row">
                        <span className="ops-kv-lbl">Điểm tổng kết dự kiến</span>
                        <span className="ops-kv-val font-mono">
                          {gradeScore}/100 (Ngưỡng: {activeExam.passingScore}/100)
                        </span>
                      </div>
                      <div className="ops-kv-row">
                        <span className="ops-kv-lbl">Trình độ CEFR</span>
                        <span className="ops-kv-val">
                          {selectedStudent.currentCefr ?? '—'} → {gradeCefr}
                        </span>
                      </div>
                      <div className="ops-kv-row">
                        <span className="ops-kv-lbl">Nhận xét tổng hợp</span>
                        <span className="ops-kv-val max-w-md truncate">
                          {gradeEvalText.trim() || buildComposedEvaluation()}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs text-ink">
                      {gradeScore >= activeExam.passingScore && (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={markEnrollmentCompleted}
                            onChange={(e) => setMarkEnrollmentCompleted(e.target.checked)}
                          />
                          Đánh dấu gói học hiện tại đã hoàn thành mục tiêu đầu ra
                        </label>
                      )}
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={notifyEmail}
                          onChange={(e) => setNotifyEmail(e.target.checked)}
                        />
                        Gửi thông báo kết quả tự động qua Email học viên / phụ huynh
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={notifySms}
                          onChange={(e) => setNotifySms(e.target.checked)}
                        />
                        Ghi nhận thông báo kết quả qua kênh SMS (nếu có số điện thoại)
                      </label>
                    </div>

                    {activeExam.status === 'graded' ? (
                      <div className="space-y-4 pt-2 border-t border-hairline">
                        <div className="text-xs text-ink-secondary">
                          Bài test này đã được chấm lúc {activeExam.gradedAt ? new Date(activeExam.gradedAt).toLocaleString('vi-VN') : 'gần đây'}.
                          Nếu học viên chưa đạt hoặc cần kiểm tra bổ sung, giáo viên có thể cấp đề thi lại bên dưới.
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-ink-secondary mb-1">
                            Câu hỏi cho đề thi lại (mỗi dòng 1 câu)
                          </label>
                          <textarea
                            rows={2}
                            value={retakeQuestionsText}
                            onChange={(e) => setRetakeQuestionsText(e.target.value)}
                            className="w-full p-2.5 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm text-ink"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" variant="secondary" onClick={handleCreateRetake} disabled={submittingRetake}>
                            <RotateCcw size={14} />
                            {submittingRetake ? 'Đang tạo đề thi lại...' : 'Cấp đề thi lại'}
                          </Button>
                          <Button type="button" onClick={() => setStep(4)}>
                            Sang bước Gửi kết quả cho phụ huynh
                            <ArrowRight size={14} />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-hairline">
                        <Button
                          type="button"
                          disabled={!canDirectGrade || submittingGrade}
                          onClick={handleSubmitGrade}
                        >
                          <Check size={14} />
                          {submittingGrade ? 'Đang lưu kết quả...' : 'Xác nhận & Lưu điểm cuối khóa'}
                        </Button>
                        {!canDirectGrade && (
                          <span className="text-xs text-ink-secondary self-center">
                            Bài thi đang chờ học viên nộp bài trước khi lưu điểm.
                          </span>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* STEP 4 — ITEM 19: Parent Delivery */}
            {step === 4 && (
              <div className="ops-section space-y-5">
                <div className="ops-section-head">
                  <div>
                    <h2 className="ops-section-title">Gửi kết quả &amp; báo cáo cho phụ huynh</h2>
                    <div className="ops-section-sub">
                      Tổng hợp điểm đầu vào – cuối khóa, nhận xét giáo viên và lộ trình gợi ý tiếp theo
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-[var(--radius-md)] border border-hairline bg-surface-elevated space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">
                      Báo cáo tổng kết — {selectedStudent.user?.fullName ?? 'Học viên'}
                    </span>
                    <Badge tone={activeExam?.passed ? 'completed' : 'confirmed'}>
                      {activeExam?.status === 'graded'
                        ? `${activeExam.overallScore ?? 0}/100 · CEFR ${activeExam.cefrResult ?? gradeCefr}`
                        : `CEFR ${selectedStudent.currentCefr ?? '—'}`}
                    </Badge>
                  </div>

                  <p className="text-xs text-ink-secondary leading-relaxed">
                    {activeExam?.teacherEvaluation || gradeEvalText.trim() || buildComposedEvaluation()}
                  </p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-hairline text-xs">
                    {CORE_SKILLS.map((sk) => {
                      const val =
                        activeExam?.assessedSkillScores?.[sk.key] ??
                        gradeSkills[sk.key] ??
                        skillDots[sk.key as 'listening' | 'speaking' | 'reading' | 'writing'] * 20;
                      return (
                        <div key={sk.key}>
                          <div className="text-ink-muted">{sk.label}</div>
                          <div className="font-mono font-semibold text-ink mt-0.5">{Math.round(val)}/100</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {activeExam && activeExam.deliveryReceipts.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-ink">Trạng thái gửi thông báo bài test</span>
                      {activeExam.deliveryReceipts.some((r) => !r.delivered) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={handleRetryDelivery}
                          disabled={retryingDelivery}
                        >
                          <RefreshCw size={13} />
                          Thử gửi lại
                        </Button>
                      )}
                    </div>
                    <div className="ops-row-list">
                      {activeExam.deliveryReceipts.map((r, idx) => (
                        <div key={`${r.channel}-${idx}`} className="ops-row">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-ink">
                              {r.channel === 'in_app' ? 'Ứng dụng học viên' : r.channel.toUpperCase()} · {r.target}
                            </span>
                            <Badge tone={r.delivered ? 'completed' : 'alert'}>
                              {r.delivered ? 'Đã gửi' : 'Chưa gửi được'}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-hairline">
                  <Button type="button" onClick={handleSendParentDigest} disabled={sendingDigest}>
                    <MailCheck size={14} />
                    {sendingDigest ? 'Đang gửi báo cáo...' : 'Gửi báo cáo tiến bộ cho phụ huynh'}
                  </Button>
                  <Button type="button" variant="secondary" onClick={handleCopyGuardianLink} disabled={generatingLink}>
                    <Copy size={14} />
                    {generatingLink ? 'Đang tạo liên kết...' : 'Tạo liên kết xem báo cáo'}
                  </Button>
                  {activeExam?.status === 'graded' && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void downloadCourseResult(activeExam.id)}
                    >
                      <Download size={14} />
                      Xuất CSV
                    </Button>
                  )}
                </div>

                {guardianShareUrl && (
                  <div className="text-xs text-ink-secondary break-all p-3 rounded-[var(--radius-md)] border border-hairline bg-surface-elevated">
                    Liên kết chia sẻ cho phụ huynh:{' '}
                    <span className="text-accent-text font-mono">{guardianShareUrl}</span>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
