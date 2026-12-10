import { useSearchParams, Link } from 'react-router-dom';
import { WorkspaceHeading } from '@/components/ui/Workspace';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  CalendarClock,
  Check,
  Copy,
  GripVertical,
  MailCheck,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';

import {
  apiJson,
  getAccessToken,
  getStoredAuthUser,
  mapApiMilestonesToView,
  type ApiAiLogDto,
  type ApiEnrollmentDto,
  type ApiCourseExamDto,
  type ApiHomeworkDto,
  type ApiLearningPathDto,
  type ApiMilestoneDto,
  type ApiPracticeAttemptDto,
  type ApiPracticeMediaLessonDto,
  type ApiPracticeStatsDto,
} from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { usePlatformStore } from '@/stores/usePlatformStore';
import { LessonContinuityPanel } from '@/components/continuity/LessonContinuityPanel';
import { PathRevisionPanel } from '@/components/continuity/PathRevisionPanel';
import { QuizBuilder, type QuizDraft } from '@/components/continuity/QuizBuilder';
import { useUIStore } from '@/stores/useUIStore';
import type { LearningMilestone, SkillKey, SkillRatings } from '@/types/domain';
import { Badge, ProposedAIBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';
import { SkillRadar } from '@/components/ui/SkillRadar';
import { CourseResultDetails } from '@/components/placement/CourseResultDetails';
import '@/components/ops/opsWorkspace.css';

interface AssignedStudentRow {
  userId: string;
  user?: { fullName: string; email?: string; timezone?: string };
  currentCefr: string | null;
  measuredSkills?: string[];
  goal?: { goalType?: string; targetScore?: string; targetCefr?: string };
  skillScores?: SkillRatings;
  weaknesses?: string[];
  remainingSessions?: number;
}

const FALLBACK_SHADOW_ATTEMPTS: ApiPracticeAttemptDto[] = [];

export default function TeacherStudentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') ?? 'overview';
  const studentTab = ['overview', 'path', 'homework', 'exams', 'requests'].includes(requestedTab)
    ? requestedTab
    : 'overview';
  const { pushToast } = useUIStore();
  const { milestones, homework, skills } = usePlatformStore();
  const hasToken = Boolean(getAccessToken());
  const [assignedStudents, setAssignedStudents] = useState<AssignedStudentRow[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [livePath, setLivePath] = useState<ApiLearningPathDto | null>(null);
  const [generatingPath, setGeneratingPath] = useState(false);
  const [plannedSessionsByMilestone, setPlannedSessionsByMilestone] = useState<
    Record<string, number>
  >({});
  const [aiProposals, setAiProposals] = useState<ApiAiLogDto[]>([]);
  const [studentHomework, setStudentHomework] = useState<ApiHomeworkDto[]>([]);
  const [shadowReviews, setShadowReviews] = useState<ApiPracticeAttemptDto[]>(() =>
    getAccessToken() ? [] : FALLBACK_SHADOW_ATTEMPTS,
  );
  const [studentPracticeStats, setStudentPracticeStats] = useState<ApiPracticeStatsDto | null>(
    null,
  );
  const [mediaLessons, setMediaLessons] = useState<ApiPracticeMediaLessonDto[]>([]);
  const [courseExams, setCourseExams] = useState<ApiCourseExamDto[]>([]);
  const [gradingId, setGradingId] = useState<string | null>(null);
  const [homeworkToGrade, setHomeworkToGrade] = useState<
    | (Pick<ApiHomeworkDto, 'id' | 'title' | 'maxScore'> &
        Partial<
          Pick<ApiHomeworkDto, 'submittedNote' | 'submittedAnswers' | 'questions' | 'audioUrl'>
        >)
    | null
  >(null);
  const [homeworkGrade, setHomeworkGrade] = useState(0);
  const [homeworkFeedback, setHomeworkFeedback] = useState('');
  const [generatingAiEx, setGeneratingAiEx] = useState(false);
  const [aiPathBusy, setAiPathBusy] = useState(false);
  const [aiWeaknessBusy, setAiWeaknessBusy] = useState(false);
  const [aiWeaknessReport, setAiWeaknessReport] = useState<{
    summary: string;
    focusAreas: string[];
  } | null>(null);

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [hwTitle, setHwTitle] = useState('');
  const [hwType, setHwType] = useState<'speaking' | 'essay' | 'fill_blank' | 'multiple_choice'>(
    'speaking',
  );
  const [hwSkill, setHwSkill] = useState<SkillKey>('speaking');
  const [hwDifficulty, setHwDifficulty] = useState('');
  const [hwPrompt, setHwPrompt] = useState('');
  const [hwMediaId, setHwMediaId] = useState('');
  const [creatingHw, setCreatingHw] = useState(false);
  const [hwQuestions, setHwQuestions] = useState<QuizDraft[]>([]);

  const [examModalOpen, setExamModalOpen] = useState(false);
  const [examCourseTitle, setExamCourseTitle] = useState('');
  const [examTitle, setExamTitle] = useState('');
  const [examInstructions, setExamInstructions] = useState('');
  const [examTargetCefr, setExamTargetCefr] = useState<'A2' | 'B1' | 'B2' | 'C1' | 'C2'>('B2');
  const [examPassingScore, setExamPassingScore] = useState(70);
  const [creatingExam, setCreatingExam] = useState(false);
  const [retakeOf, setRetakeOf] = useState<ApiCourseExamDto | null>(null);
  const [examQuestionText, setExamQuestionText] = useState('');
  const [examSkillScores, setExamSkillScores] = useState<Partial<SkillRatings>>({});
  const [examNextSteps, setExamNextSteps] = useState('');
  const [studentEnrollments, setStudentEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [examEnrollmentId, setExamEnrollmentId] = useState('');

  const [gradeExamTarget, setGradeExamTarget] = useState<ApiCourseExamDto | null>(null);
  const [examScore, setExamScore] = useState<number | ''>('');
  const [examCefrResult, setExamCefrResult] = useState<
    'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | ''
  >('');
  const [examEvalText, setExamEvalText] = useState('');
  const [examNotifyEmail, setExamNotifyEmail] = useState(true);
  const [examNotifySms, setExamNotifySms] = useState(true);
  const [gradingExam, setGradingExam] = useState(false);

  // Item 15: Personalized Path Builder state
  const [pathGoalFocus, setPathGoalFocus] = useState<'communication' | 'kids' | 'ielts' | 'business'>('communication');
  const [pathPacePerWeek, setPathPacePerWeek] = useState<1 | 2 | 3>(2);
  const [pathStartCefr, setPathStartCefr] = useState<string>('A2');
  const [pathTargetCefr, setPathTargetCefr] = useState<string>('B1');
  const [pathMilestonesDraft, setPathMilestonesDraft] = useState<ApiMilestoneDto[]>([]);
  const [dragMilestoneId, setDragMilestoneId] = useState<string | null>(null);
  const [showAddMilestoneForm, setShowAddMilestoneForm] = useState(false);
  const [newMsTitle, setNewMsTitle] = useState('');
  const [newMsSkill, setNewMsSkill] = useState<SkillKey>('speaking');
  const [newMsCefr, setNewMsCefr] = useState<'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'>('A2');
  const [newMsSessions, setNewMsSessions] = useState(2);
  const [newMsDesc, setNewMsDesc] = useState('');
  const [suggestedFirstSlots, setSuggestedFirstSlots] = useState<
    { startAt: string; endAt: string; label: string; selected: boolean }[]
  >([]);
  const [loadingFirstSlots, setLoadingFirstSlots] = useState(false);
  const [pathSavingPlan, setPathSavingPlan] = useState(false);
  const [pathSendingParent, setPathSendingParent] = useState(false);
  const [pathDigest, setPathDigest] = useState<{
    hasGuardianEmail?: boolean;
    attendance?: { attended?: number; upcoming?: number };
    highlights?: { summary?: string; strengths?: string[]; weaknesses?: string[]; nextFocus?: string }[];
  } | null>(null);

  const loadStudentWorkspace = useCallback(async (studentUserId: string) => {
    const [pathRes, aiLogsRes, hwRes, shadowRes, statsRes, examsRes, enrollmentsRes] =
      await Promise.all([
        apiJson<ApiLearningPathDto | null>(`/api/v1/learning-paths/student/${studentUserId}`),
        apiJson<ApiAiLogDto[]>(`/api/v1/ai/logs?studentId=${studentUserId}&status=proposed`),
        apiJson<ApiHomeworkDto[]>(`/api/v1/curriculum/homework?studentId=${studentUserId}`),
        apiJson<ApiPracticeAttemptDto[]>(
          `/api/v1/practice/attempts?studentId=${studentUserId}&proposedStatus=proposed`,
        ),
        apiJson<ApiPracticeStatsDto>(
          `/api/v1/practice/stats?studentId=${encodeURIComponent(studentUserId)}`,
        ),
        apiJson<ApiCourseExamDto[]>(
          `/api/v1/learning-paths/final-exams?studentId=${encodeURIComponent(studentUserId)}`,
        ),
        apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
      ]);
    if (enrollmentsRes.ok) {
      const enrollments = enrollmentsRes.data.filter(
        (enrollment) => enrollment.studentId === studentUserId,
      );
      setStudentEnrollments(enrollments);
      setExamEnrollmentId(
        enrollments.find((enrollment) => enrollment.status === 'active')?.id ?? '',
      );
    }
    if (pathRes.ok) {
      setLivePath(pathRes.data);
    }
    if (aiLogsRes.ok) {
      setAiProposals(aiLogsRes.data);
    }
    if (hwRes.ok) {
      setStudentHomework(hwRes.data);
    }
    if (shadowRes.ok) {
      setShadowReviews(shadowRes.data);
    }
    if (statsRes.ok) {
      setStudentPracticeStats(statsRes.data);
    }
    if (examsRes.ok) {
      setCourseExams(examsRes.data);
    }
  }, []);

  const loadAssignedPath = useCallback(async () => {
    if (!getAccessToken()) return;
    const [stuRes, mediaRes] = await Promise.all([
      apiJson<{ items: AssignedStudentRow[] }>('/api/v1/students'),
      apiJson<ApiPracticeMediaLessonDto[]>('/api/v1/practice/media'),
    ]);
    if (mediaRes.ok) {
      setMediaLessons(mediaRes.data);
    }
    if (stuRes.ok && stuRes.data.items.length > 0) {
      setAssignedStudents(stuRes.data.items);
      const targetId =
        selectedStudentId && stuRes.data.items.some((s) => s.userId === selectedStudentId)
          ? selectedStudentId
          : stuRes.data.items[0].userId;
      setSelectedStudentId(targetId);
      await loadStudentWorkspace(targetId);
    }
  }, [loadStudentWorkspace, selectedStudentId]);

  const liveStudent =
    assignedStudents.find((s) => s.userId === selectedStudentId) ?? assignedStudents[0] ?? null;

  const handleAssignHomework = async (e: FormEvent) => {
    e.preventDefault();
    if (!hwTitle.trim() || !hwPrompt.trim()) return;
    if (hwType === 'multiple_choice' && !hwQuestions.length) {
      pushToast({ tone: 'danger', title: 'Hãy thêm câu hỏi và đáp án trắc nghiệm' });
      return;
    }
    if (!liveStudent || !getAccessToken()) {
      pushToast({
        tone: 'danger',
        title: 'Vui lòng chọn học viên và đăng nhập trước khi giao bài.',
      });
      return;
    }
    setCreatingHw(true);
    const res = await apiJson<ApiHomeworkDto>('/api/v1/curriculum/homework', {
      method: 'POST',
      body: JSON.stringify({
        studentId: liveStudent.userId,
        title: hwTitle.trim(),
        homeworkType: hwType,
        questions:
          hwType === 'multiple_choice'
            ? hwQuestions.map((q) => ({
                id: q.id,
                type: 'multiple_choice',
                prompt: q.prompt,
                options: q.options,
                correctAnswer: q.options[q.correctIndex],
                maxPoints: 10,
              }))
            : [],
        skillFocus: hwSkill,
        difficultyCefr: hwDifficulty || undefined,
        prompt: hwPrompt.trim(),
        practiceMediaId: hwMediaId || undefined,
        maxScore: 100,
      }),
    });
    setCreatingHw(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Giao bài tập thất bại', description: res.message });
      return;
    }
    pushToast({
      tone: 'success',
      title: 'Đã giao bài tập 1-1 mới cho học viên',
      description: hwTitle.trim(),
    });
    setAssignModalOpen(false);
    setHwTitle('');
    setHwPrompt('');
    setHwMediaId('');
    await loadStudentWorkspace(liveStudent.userId);
  };

  const handleAssignCourseExam = async (event: FormEvent) => {
    event.preventDefault();
    if (!liveStudent || !getAccessToken()) {
      pushToast({
        tone: 'danger',
        title: 'Vui lòng đăng nhập và chọn học viên trước khi giao bài.',
      });
      return;
    }
    const prompts = examQuestionText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (
      prompts.length === 0 ||
      prompts.length > 20 ||
      prompts.some((prompt) => prompt.length < 2 || prompt.length > 1000)
    ) {
      pushToast({
        tone: 'danger',
        title: 'Nhập từ 1 đến 20 câu hỏi, mỗi dòng một câu (2–1000 ký tự).',
      });
      return;
    }
    setCreatingExam(true);
    const endpoint = retakeOf
      ? `/api/v1/learning-paths/final-exams/${retakeOf.id}/retake`
      : '/api/v1/learning-paths/final-exams';
    const response = await apiJson<ApiCourseExamDto>(endpoint, {
      method: 'POST',
      body: JSON.stringify({
        studentId: liveStudent.userId,
        enrollmentId: examEnrollmentId || undefined,
        courseTitle: examCourseTitle.trim(),
        title: examTitle.trim(),
        instructions: examInstructions.trim(),
        targetCefr: examTargetCefr,
        passingScore: examPassingScore,
        questions: prompts.map((prompt, index) => ({
          id: `question-${index + 1}`,
          prompt,
          maxPoints: 20,
        })),
      }),
    });
    setCreatingExam(false);
    if (!response.ok) {
      pushToast({
        tone: 'danger',
        title: 'Giao bài kiểm tra thất bại',
        description: response.message,
      });
      return;
    }
    pushToast({
      tone: 'success',
      title: retakeOf ? 'Đã giao đề thi lại mới' : 'Đã giao bài kiểm tra cuối khóa',
    });
    setExamModalOpen(false);
    setRetakeOf(null);
    setExamTitle('');
    setExamInstructions('');
    setExamQuestionText('');
    await loadStudentWorkspace(liveStudent.userId);
  };

  const handleGradeCourseExam = async (event: FormEvent) => {
    event.preventDefault();
    if (!gradeExamTarget || !examEvalText.trim() || !getAccessToken()) return;
    setGradingExam(true);
    const response = await apiJson<ApiCourseExamDto>(
      `/api/v1/learning-paths/final-exams/${gradeExamTarget.id}/grade`,
      {
        method: 'POST',
        body: JSON.stringify({
          overallScore: examScore,
          cefrResult: examCefrResult || undefined,
          teacherEvaluation: examEvalText.trim(),
          skillScores: examSkillScores,
          nextSteps: examNextSteps.trim() || undefined,
          notifyEmail: examNotifyEmail,
          notifySms: examNotifySms,
        }),
      },
    );
    setGradingExam(false);
    if (!response.ok) {
      pushToast({
        tone: 'danger',
        title: 'Chấm điểm cuối khóa thất bại',
        description: response.message,
      });
      return;
    }
    pushToast({
      tone: 'success',
      title: `Đã trả kết quả ${response.data.passed ? 'ĐẠT (PASS)' : 'CHƯA ĐẠT'} (${response.data.overallScore}/100) cho học viên`,
      description: 'Kết quả đã lưu vào hồ sơ. Xem trạng thái từng kênh gửi trên phiếu kết quả.',
    });
    setGradeExamTarget(null);
    if (liveStudent) await loadStudentWorkspace(liveStudent.userId);
  };

  const handleGenerateAiExercise = async () => {
    if (!liveStudent || !getAccessToken()) {
      pushToast({ tone: 'danger', title: 'Hãy chọn một học viên trước khi tạo đề xuất.' });
      return;
    }
    setGeneratingAiEx(true);
    const res = await apiJson<ApiAiLogDto>('/api/v1/ai/exercise-generation', {
      method: 'POST',
      body: JSON.stringify({
        studentId: liveStudent.userId,
        skillFocus: 'vocabulary',
        cefrLevel: 'B2',
        homeworkType: 'multiple_choice',
        topic: 'IELTS Speaking Part 3 Fluency',
      }),
    });
    setGeneratingAiEx(false);
    if (res.ok) {
      pushToast({
        tone: 'success',
        title: 'AI đã sinh đề xuất bài tập (trạng thái proposed)',
        description: 'Vui lòng kiểm tra và bấm Duyệt bên dưới để giao cho học viên.',
      });
      await loadAssignedPath();
    } else {
      pushToast({ tone: 'danger', title: 'Không thể gọi AI', description: res.message });
    }
  };

  const handleAiProposalDecision = async (logId: string, decision: 'approved' | 'rejected') => {
    if (!getAccessToken()) {
      pushToast({ tone: 'danger', title: 'Vui lòng đăng nhập lại để xử lý đề xuất.' });
      return;
    }
    const res = await apiJson<ApiAiLogDto>(`/api/v1/ai/logs/${logId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    if (res.ok) {
      pushToast({
        tone: decision === 'approved' ? 'success' : 'neutral',
        title: decision === 'approved' ? 'Đã duyệt đề xuất AI' : 'Đã từ chối đề xuất AI',
      });
      await loadAssignedPath();
    } else {
      pushToast({ tone: 'danger', title: 'Thao tác thất bại', description: res.message });
    }
  };

  useEffect(() => {
    void loadAssignedPath();
  }, [loadAssignedPath]);

  const currentStudentIdForPath = assignedStudents.find((s) => s.userId === selectedStudentId)?.userId ?? assignedStudents[0]?.userId ?? '';

  useEffect(() => {
    const stu = assignedStudents.find((s) => s.userId === currentStudentIdForPath);
    if (!stu) return;
    setPathStartCefr(stu.currentCefr || 'A2');
    setPathTargetCefr(livePath?.targetCefr || stu.goal?.targetCefr || 'B1');
    const spw = livePath?.sessionsPerWeek;
    if (spw === 1 || spw === 2 || spw === 3) {
      setPathPacePerWeek(spw);
    }
    const goalRaw = (livePath?.goalType ?? stu.goal?.goalType ?? '').toLowerCase();
    if (goalRaw === 'ielts' || goalRaw === 'toeic' || goalRaw.includes('cert')) {
      setPathGoalFocus('ielts');
    } else if (goalRaw === 'kids' || goalRaw.includes('school')) {
      setPathGoalFocus('kids');
    } else if (goalRaw === 'business') {
      setPathGoalFocus('business');
    } else {
      setPathGoalFocus('communication');
    }
  }, [assignedStudents, currentStudentIdForPath, livePath?.goalType, livePath?.sessionsPerWeek, livePath?.targetCefr]);

  useEffect(() => {
    setPathMilestonesDraft(livePath?.milestones ?? []);
  }, [livePath?._id, livePath?.milestones]);

  useEffect(() => {
    if (studentTab !== 'path' || !currentStudentIdForPath || !getAccessToken()) return;
    let active = true;
    void apiJson<{
      hasGuardianEmail?: boolean;
      attendance?: { attended?: number; upcoming?: number };
      highlights?: { summary?: string; strengths?: string[]; weaknesses?: string[]; nextFocus?: string }[];
    }>(`/api/v1/reports/students/${currentStudentIdForPath}/digest?days=90`).then((res) => {
      if (active && res.ok) setPathDigest(res.data);
    });
    return () => {
      active = false;
    };
  }, [currentStudentIdForPath, studentTab]);

  useEffect(() => {
    if (studentTab !== 'path' || !currentStudentIdForPath || !getAccessToken()) return;
    const teacherId =
      livePath?.assignedTeacherId ||
      studentEnrollments.find((e) => e.teacherId)?.teacherId ||
      getStoredAuthUser()?.id ||
      '';
    if (!teacherId) return;

    let active = true;
    setLoadingFirstSlots(true);
    void apiJson<{
      slots?: { startAt: string; endAt: string; teacherLocalLabel?: string }[];
    }>(
      `/api/v1/sessions/available-slots?teacherId=${encodeURIComponent(teacherId)}&studentId=${encodeURIComponent(currentStudentIdForPath)}&days=14&durationMinutes=60`,
    ).then((res) => {
      if (!active) return;
      setLoadingFirstSlots(false);
      if (res.ok && Array.isArray(res.data.slots)) {
        setSuggestedFirstSlots(
          res.data.slots.slice(0, 3).map((s) => ({
            startAt: s.startAt,
            endAt: s.endAt,
            label: new Date(s.startAt).toLocaleString('vi-VN', {
              weekday: 'short',
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            }),
            selected: true,
          })),
        );
      } else {
        setSuggestedFirstSlots([]);
      }
    });
    return () => {
      active = false;
    };
  }, [currentStudentIdForPath, livePath?.assignedTeacherId, studentEnrollments, studentTab]);

  const displayedMilestones: LearningMilestone[] = livePath
    ? mapApiMilestonesToView(livePath.milestones)
    : hasToken
      ? []
      : milestones;

  const handleDecision = async (milestoneId: string, decision: 'accepted' | 'rejected') => {
    if (livePath && getAccessToken()) {
      const res = await apiJson<ApiLearningPathDto>(
        `/api/v1/learning-paths/${livePath._id}/milestones/${milestoneId}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({
            decision,
            editedPlannedSessions:
              decision === 'accepted' ? plannedSessionsByMilestone[milestoneId] : undefined,
          }),
        },
      );
      if (res.ok) {
        setLivePath(res.data);
        pushToast({
          tone: decision === 'accepted' ? 'success' : 'neutral',
          title:
            decision === 'accepted'
              ? 'Đã phê duyệt đề xuất lộ trình lên hệ thống'
              : 'Đã từ chối đề xuất & giữ nguyên lộ trình',
        });
      } else {
        pushToast({ tone: 'danger', title: 'Phê duyệt thất bại', description: res.message });
      }
      return;
    }

    pushToast({ tone: 'danger', title: 'Chưa chọn được lộ trình để phê duyệt' });
    return;
  };

  if (!liveStudent)
    return (
      <div className="workspace-stack">
        <WorkspaceHeading
          title="Học viên & giảng dạy"
          description="Duyệt yêu cầu học để bắt đầu đồng hành với học viên."
          visual="team"
        />
        <LessonContinuityPanel />
        <Panel>
          <h2>Chưa có học viên được phân công</h2>
          <p>
            Sau khi yêu cầu được xác nhận, hồ sơ, lộ trình và bài tập của học viên sẽ xuất hiện tại
            đây.
          </p>
        </Panel>
      </div>
    );
  return (
    <div className="workspace-stack">
      <WorkspaceHeading
        title="Học viên & giảng dạy"
        description="Theo sát lộ trình, giao bài tập và ghi nhận tiến bộ của từng học viên."
        visual="team"
      />
      <nav className="workspace-tabs" aria-label="Quản lý học viên">
        {Object.entries({
          overview: 'Hồ sơ',
          path: 'Lộ trình',
          homework: 'Bài tập',
          exams: 'Kiểm tra',
          requests: 'Yêu cầu học',
        }).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-current={studentTab === key ? 'page' : undefined}
            onClick={() => setSearchParams({ tab: key })}
          >
            {label}
          </button>
        ))}
      </nav>
      {studentTab === 'requests' && <LessonContinuityPanel />}
      {studentTab === 'path' && (
        <section className="space-y-5" aria-label="Lập lộ trình cá nhân hóa">
          <header className="ops-head">
            <div>
              <div className="ops-breadcrumb">
                <button type="button" onClick={() => setSearchParams({ tab: 'overview' })}>
                  Học viên của tôi
                </button>
                <span>/</span>
                <span>{liveStudent.user?.fullName ?? 'Học viên'}</span>
                <span>/</span>
                <span>Lộ trình cá nhân hóa</span>
              </div>
              <div className="ops-head-title-row">
                <h2>Lộ trình của {liveStudent.user?.fullName ?? 'Học viên'}</h2>
                <Badge tone={livePath && livePath.milestones.length > 0 ? 'confirmed' : 'proposed'}>
                  {livePath && livePath.milestones.length > 0
                    ? `Mục tiêu CEFR ${livePath.targetCefr}`
                    : 'Chưa có lộ trình'}
                </Badge>
              </div>
              <p>
                Xây dựng từ kết quả đánh giá đầu vào ({liveStudent.currentCefr ?? 'Chưa đo'}) và mục tiêu học 1-1.
              </p>
            </div>
            <div className="ops-head-actions">
              {assignedStudents.length > 1 && (
                <select
                  aria-label="Chọn học viên"
                  value={selectedStudentId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedStudentId(nextId);
                    void loadStudentWorkspace(nextId);
                  }}
                  className="h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs font-semibold text-ink"
                >
                  {assignedStudents.map((stu) => (
                    <option key={stu.userId} value={stu.userId}>
                      {stu.user?.fullName ?? stu.userId} (CEFR {stu.currentCefr ?? '—'})
                    </option>
                  ))}
                </select>
              )}
              <Button
                type="button"
                variant="secondary"
                disabled={aiPathBusy || generatingPath}
                onClick={async () => {
                  if (!getAccessToken()) return;
                  if (!livePath || livePath.milestones.length === 0) {
                    setGeneratingPath(true);
                    const genRes = await apiJson<ApiLearningPathDto>('/api/v1/learning-paths/generate', {
                      method: 'POST',
                      body: JSON.stringify({ studentId: liveStudent.userId }),
                    });
                    setGeneratingPath(false);
                    pushToast({
                      tone: genRes.ok ? 'success' : 'danger',
                      title: genRes.ok ? 'AI đã tạo lộ trình khởi đầu' : 'Chưa tạo được lộ trình',
                      description: genRes.ok ? undefined : genRes.message,
                    });
                    if (genRes.ok) await loadStudentWorkspace(liveStudent.userId);
                    return;
                  }
                  setAiPathBusy(true);
                  const res = await apiJson('/api/v1/ai/path-proposal', {
                    method: 'POST',
                    body: JSON.stringify({
                      studentId: liveStudent.userId,
                      focusGoal: liveStudent.goal?.goalType ?? pathGoalFocus,
                    }),
                  });
                  setAiPathBusy(false);
                  pushToast({
                    tone: res.ok ? 'success' : 'danger',
                    title: res.ok ? 'AI đã đề xuất thêm chặng bổ sung chờ duyệt' : 'Chưa tạo được đề xuất AI',
                    description: res.ok ? undefined : res.message,
                  });
                  if (res.ok) await loadStudentWorkspace(liveStudent.userId);
                }}
              >
                <Sparkles size={14} />
                {aiPathBusy || generatingPath ? 'Đang đề xuất...' : 'AI đề xuất lộ trình'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={pathSavingPlan || !livePath || pathMilestonesDraft.length === 0}
                onClick={async () => {
                  if (!livePath || !getAccessToken()) return;
                  setPathSavingPlan(true);
                  const res = await apiJson<ApiLearningPathDto>(
                    `/api/v1/learning-paths/${livePath._id}/plan`,
                    {
                      method: 'PUT',
                      body: JSON.stringify({
                        goalType: pathGoalFocus,
                        targetCefr: pathTargetCefr,
                        sessionsPerWeek: pathPacePerWeek,
                        milestones: pathMilestonesDraft.map((ms) => ({
                          id: ms.id,
                          title: ms.title,
                          description: ms.description,
                          cefrTarget: ms.cefrTarget,
                          skillFocus: ms.skillFocus,
                          plannedSessions: plannedSessionsByMilestone[ms.id] ?? ms.plannedSessions,
                          status: ms.status,
                          source: ms.source,
                          aiReason: ms.aiReason,
                        })),
                        notifyStudent: false,
                      }),
                    },
                  );
                  setPathSavingPlan(false);
                  if (res.ok) {
                    pushToast({
                      tone: 'success',
                      title: 'Đã lưu cấu trúc lộ trình cá nhân hóa',
                    });
                    await loadStudentWorkspace(liveStudent.userId);
                  } else {
                    pushToast({
                      tone: 'danger',
                      title: 'Chưa lưu được thay đổi lộ trình',
                      description: res.message,
                    });
                  }
                }}
              >
                {pathSavingPlan ? 'Đang lưu...' : 'Lưu nháp'}
              </Button>
              <Button
                type="button"
                disabled={pathSendingParent || !livePath || pathMilestonesDraft.length === 0}
                onClick={async () => {
                  if (!livePath || !getAccessToken()) return;
                  setPathSendingParent(true);
                  const chosenSlots = suggestedFirstSlots
                    .filter((s) => s.selected)
                    .map(({ startAt, endAt, label }) => ({ startAt, endAt, label }));
                  const planRes = await apiJson<ApiLearningPathDto>(
                    `/api/v1/learning-paths/${livePath._id}/plan`,
                    {
                      method: 'PUT',
                      body: JSON.stringify({
                        goalType: pathGoalFocus,
                        targetCefr: pathTargetCefr,
                        sessionsPerWeek: pathPacePerWeek,
                        milestones: pathMilestonesDraft.map((ms) => ({
                          id: ms.id,
                          title: ms.title,
                          description: ms.description,
                          cefrTarget: ms.cefrTarget,
                          skillFocus: ms.skillFocus,
                          plannedSessions: plannedSessionsByMilestone[ms.id] ?? ms.plannedSessions,
                          status: ms.status,
                          source: ms.source,
                          aiReason: ms.aiReason,
                        })),
                        suggestedSlots: chosenSlots,
                        notifyStudent: true,
                      }),
                    },
                  );
                  if (!planRes.ok) {
                    setPathSendingParent(false);
                    pushToast({
                      tone: 'danger',
                      title: 'Xác nhận lộ trình thất bại',
                      description: planRes.message,
                    });
                    return;
                  }
                  const sendRes = await apiJson<{ sent: boolean; reason?: string }>(
                    `/api/v1/reports/students/${liveStudent.userId}/digest/send`,
                    { method: 'POST', body: JSON.stringify({ days: 90 }) },
                  );
                  setPathSendingParent(false);
                  if (sendRes.ok && sendRes.data.sent) {
                    pushToast({
                      tone: 'success',
                      title: 'Đã xác nhận lộ trình & gửi báo cáo cho phụ huynh',
                      description:
                        chosenSlots.length > 0
                          ? `Kèm gợi ý ${chosenSlots.length} khung giờ buổi đầu tiên.`
                          : undefined,
                    });
                  } else {
                    pushToast({
                      tone: 'neutral',
                      title: 'Đã xác nhận lộ trình và gửi thông báo cho học viên',
                      description:
                        sendRes.ok && sendRes.data.reason
                          ? `Chưa gửi email phụ huynh: ${sendRes.data.reason}`
                          : 'Học viên chưa có email phụ huynh nên chỉ gửi thông báo trong ứng dụng.',
                    });
                  }
                  await loadStudentWorkspace(liveStudent.userId);
                }}
              >
                <MailCheck size={14} />
                {pathSendingParent ? 'Đang gửi...' : 'Xác nhận và gửi phụ huynh'}
              </Button>
            </div>
          </header>

          {(() => {
            const visibleMilestones = pathMilestonesDraft;
            const activeMilestones = visibleMilestones.filter((m) => m.status !== 'rejected');
            const totalPlanned = activeMilestones.reduce(
              (acc, ms) => acc + (plannedSessionsByMilestone[ms.id] ?? ms.plannedSessions),
              0,
            );
            const totalWeeks = Math.max(1, Math.ceil(totalPlanned / pathPacePerWeek));
            const remainingPackage = studentEnrollments.reduce((acc, e) => acc + (e.remainingSessions ?? 0), 0);
            const scoreEntries: { key: SkillKey; label: string; score: number }[] = [
              { key: 'listening', label: 'Nghe', score: Math.round(liveStudent.skillScores?.listening ?? 0) },
              { key: 'speaking', label: 'Nói', score: Math.round(liveStudent.skillScores?.speaking ?? 0) },
              { key: 'reading', label: 'Đọc', score: Math.round(liveStudent.skillScores?.reading ?? 0) },
              { key: 'writing', label: 'Viết', score: Math.round(liveStudent.skillScores?.writing ?? 0) },
            ];
            const goalChoices: { id: 'communication' | 'kids' | 'ielts' | 'business'; label: string }[] = [
              { id: 'communication', label: 'Nói tự tin & Giao tiếp' },
              { id: 'kids', label: 'Theo kịp chương trình' },
              { id: 'ielts', label: 'Chuẩn bị thi chứng chỉ' },
              { id: 'business', label: 'Tiếng Anh công việc' },
            ];
            const paceChoices: { val: 1 | 2 | 3; label: string }[] = [
              { val: 1, label: 'Chậm · 1 buổi/tuần' },
              { val: 2, label: 'Chuẩn · 2 buổi/tuần' },
              { val: 3, label: 'Nhanh · 3 buổi/tuần' },
            ];
            const cefrLevels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

            const moveMilestone = (fromIdx: number, toIdx: number) => {
              if (toIdx < 0 || toIdx >= pathMilestonesDraft.length || fromIdx === toIdx) return;
              setPathMilestonesDraft((prev) => {
                const copy = [...prev];
                const [moved] = copy.splice(fromIdx, 1);
                copy.splice(toIdx, 0, moved);
                return copy;
              });
            };

            const toggleMilestoneActive = (msId: string) => {
              setPathMilestonesDraft((prev) =>
                prev.map((m) => {
                  if (m.id !== msId || m.status === 'completed') return m;
                  return {
                    ...m,
                    status: m.status === 'rejected' ? 'pending' : 'rejected',
                  };
                }),
              );
            };

            const handleAddCustomMilestone = (e: FormEvent) => {
              e.preventDefault();
              if (!newMsTitle.trim()) return;
              const customId = `teacher-ms-${Date.now()}`;
              setPathMilestonesDraft((prev) => [
                ...prev,
                {
                  id: customId,
                  title: newMsTitle.trim(),
                  description: newMsDesc.trim() || `Chặng bổ sung kỹ năng ${SKILL_LABELS[newMsSkill]?.vi ?? newMsSkill}`,
                  cefrTarget: newMsCefr,
                  skillFocus: newMsSkill,
                  plannedSessions: Math.max(1, Math.min(20, newMsSessions)),
                  completedSessions: 0,
                  status: 'pending',
                  source: 'teacher',
                },
              ]);
              setNewMsTitle('');
              setNewMsDesc('');
              setNewMsSessions(2);
              setShowAddMilestoneForm(false);
              pushToast({ tone: 'neutral', title: 'Đã thêm chặng vào bản nháp. Nhớ bấm Lưu nháp hoặc Xác nhận để ghi nhận.' });
            };

            return (
              <div className="ops-split">
                {/* Left Rail: Student Info, Placement Scores, AI Rationale */}
                <aside className="ops-surface">
                  <div className="ops-section">
                    <div className="ops-identity">
                      <div className="ops-avatar">
                        {(liveStudent.user?.fullName ?? 'HV').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink truncate">
                          {liveStudent.user?.fullName ?? 'Học viên'}
                        </div>
                        <div className="text-xs text-ink-secondary truncate">
                          {liveStudent.user?.email ?? 'Chưa cập nhật email'}
                        </div>
                      </div>
                    </div>
                    <div className="ops-kv-list">
                      <div className="ops-kv-row">
                        <span className="ops-kv-lbl">Trình độ hiện tại</span>
                        <span className="ops-kv-val">CEFR {liveStudent.currentCefr ?? 'Chưa đo'}</span>
                      </div>
                      <div className="ops-kv-row">
                        <span className="ops-kv-lbl">Mục tiêu đầu ra</span>
                        <span className="ops-kv-val">
                          {liveStudent.goal?.targetCefr ?? livePath?.targetCefr ?? 'Chưa đặt'}
                          {liveStudent.goal?.targetScore ? ` (${liveStudent.goal.targetScore})` : ''}
                        </span>
                      </div>
                      <div className="ops-kv-row">
                        <span className="ops-kv-lbl">Số buổi còn lại</span>
                        <span className="ops-kv-val">{remainingPackage || liveStudent.remainingSessions || 0} buổi</span>
                      </div>
                      <div className="ops-kv-row">
                        <span className="ops-kv-lbl">Email phụ huynh</span>
                        <span className="ops-kv-val">
                          {pathDigest?.hasGuardianEmail ? 'Đã liên kết' : 'Chưa cập nhật'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="ops-section">
                    <div className="ops-section-head">
                      <h2 className="ops-section-title">Kết quả năng lực đầu vào</h2>
                      <span className="ops-section-sub">Thang 100</span>
                    </div>
                    <div className="ops-skill-list">
                      {scoreEntries.map((item) => (
                        <div key={item.key} className="ops-skill-row">
                          <div className="ops-skill-meta">
                            <span className="ops-skill-name">{item.label}</span>
                            <span className="ops-skill-score">{item.score}%</span>
                          </div>
                          <div className="ops-bar-track">
                            <div className="ops-bar-fill" style={{ width: `${Math.min(100, Math.max(4, item.score))}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-4 pt-3 border-t border-hairline">
                      <div className="text-xs font-medium text-ink-secondary mb-2">Mức khởi điểm tham chiếu</div>
                      <div className="ops-pill-group">
                        {cefrLevels.map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setPathStartCefr(lvl)}
                            className={`ops-pill-btn ${pathStartCefr === lvl ? 'ops-pill-btn--active' : ''}`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="ops-section">
                    <div className="ops-section-head">
                      <h2 className="ops-section-title">Phân tích &amp; ghi nhận AI</h2>
                      <button
                        type="button"
                        disabled={aiWeaknessBusy}
                        onClick={async () => {
                          if (!getAccessToken()) return;
                          setAiWeaknessBusy(true);
                          const res = await apiJson<{
                            summary: string;
                            result?: { focusAreas?: string[] };
                          }>('/api/v1/ai/weakness-analysis', {
                            method: 'POST',
                            body: JSON.stringify({ studentId: liveStudent.userId }),
                          });
                          setAiWeaknessBusy(false);
                          if (!res.ok) {
                            pushToast({
                              tone: 'danger',
                              title: 'Chưa chạy được phân tích điểm yếu AI',
                              description: res.message,
                            });
                            return;
                          }
                          setAiWeaknessReport({
                            summary: res.data.summary,
                            focusAreas: Array.isArray(res.data.result?.focusAreas) ? res.data.result.focusAreas : [],
                          });
                        }}
                        className="text-xs font-medium text-accent-text hover:underline cursor-pointer bg-transparent border-0 p-0"
                      >
                        {aiWeaknessBusy ? 'Đang phân tích...' : 'Phân tích lại'}
                      </button>
                    </div>
                    {livePath?.evaluationNotes && (
                      <div className="ops-notice mb-3">{livePath.evaluationNotes}</div>
                    )}
                    {livePath?.monitoring?.warnings && livePath.monitoring.warnings.length > 0 && (
                      <ul className="space-y-1.5 text-xs text-ink-secondary pl-4 list-disc mb-3">
                        {livePath.monitoring.warnings.slice(0, 3).map((warn, idx) => (
                          <li key={idx}>{warn}</li>
                        ))}
                      </ul>
                    )}
                    {aiWeaknessReport ? (
                      <div className="text-xs text-ink-secondary space-y-1.5">
                        <p className="text-ink font-medium">{aiWeaknessReport.summary}</p>
                        {aiWeaknessReport.focusAreas.length > 0 && (
                          <p>Trọng tâm: {aiWeaknessReport.focusAreas.join(' · ')}</p>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-ink-secondary">
                        Giáo viên kiểm tra gợi ý AI từ điểm đầu vào và tự quyết định số buổi từng chặng trước khi xác nhận.
                      </p>
                    )}
                  </div>
                </aside>

                {/* Right Main Workspace: Goal/Pace + Editable Milestones */}
                <section className="ops-surface">
                  <div className="ops-section">
                    <div className="ops-section-head">
                      <h2 className="ops-section-title">Mục tiêu và tốc độ học</h2>
                      <span className="ops-section-sub">Ước lượng thời lượng lộ trình</span>
                    </div>
                    <div className="space-y-4">
                      <div>
                        <div className="text-xs font-medium text-ink-secondary mb-2">Mục tiêu học tập</div>
                        <div className="ops-pill-group">
                          {goalChoices.map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => setPathGoalFocus(g.id)}
                              className={`ops-pill-btn ${pathGoalFocus === g.id ? 'ops-pill-btn--active' : ''}`}
                            >
                              {g.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-medium text-ink-secondary mb-2">Tốc độ học</div>
                        <div className="ops-pill-group">
                          {paceChoices.map((p) => (
                            <button
                              key={p.val}
                              type="button"
                              onClick={() => setPathPacePerWeek(p.val)}
                              className={`ops-pill-btn ${pathPacePerWeek === p.val ? 'ops-pill-btn--active' : ''}`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="ops-section">
                    <div className="ops-section-head">
                      <div>
                        <h2 className="ops-section-title">
                          Lộ trình đề xuất ({activeMilestones.length} chặng đang bật)
                        </h2>
                        <div className="ops-section-sub mt-0.5">
                          Tổng {totalPlanned} buổi · khoảng {totalWeeks} tuần (gói hiện có {remainingPackage} buổi khả dụng) · Kéo thả để đổi thứ tự
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {livePath && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setShowAddMilestoneForm((v) => !v)}
                          >
                            <Plus size={14} />
                            {showAddMilestoneForm ? 'Đóng thêm bài' : 'Thêm bài'}
                          </Button>
                        )}
                        {!livePath || visibleMilestones.length === 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={generatingPath}
                            onClick={async () => {
                              if (!getAccessToken()) return;
                              setGeneratingPath(true);
                              const res = await apiJson<ApiLearningPathDto>('/api/v1/learning-paths/generate', {
                                method: 'POST',
                                body: JSON.stringify({ studentId: liveStudent.userId }),
                              });
                              setGeneratingPath(false);
                              if (res.ok) {
                                setLivePath(res.data);
                                pushToast({ tone: 'success', title: 'Đã khởi tạo lộ trình cá nhân hóa' });
                              } else {
                                pushToast({ tone: 'danger', title: 'Không thể tạo lộ trình', description: res.message });
                              }
                            }}
                          >
                            <Plus size={14} />
                            Khởi tạo lộ trình
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {showAddMilestoneForm && (
                      <form
                        onSubmit={handleAddCustomMilestone}
                        className="p-3.5 mb-4 rounded-[var(--radius-md)] border border-hairline bg-surface-elevated space-y-3"
                      >
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                          <div className="md:col-span-2">
                            <label className="block text-xs font-medium text-ink-secondary mb-1">
                              Tên bài / Chặng học
                            </label>
                            <input
                              required
                              minLength={2}
                              value={newMsTitle}
                              onChange={(e) => setNewMsTitle(e.target.value)}
                              placeholder="Ví dụ: Luyện phản xạ giao tiếp chủ đề Gia đình"
                              className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-ink-secondary mb-1">Kỹ năng</label>
                            <select
                              value={newMsSkill}
                              onChange={(e) => setNewMsSkill(e.target.value as SkillKey)}
                              className="w-full h-9 px-2.5 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                            >
                              {(Object.keys(SKILL_LABELS) as SkillKey[]).map((k) => (
                                <option key={k} value={k}>
                                  {SKILL_LABELS[k].vi}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-ink-secondary mb-1">
                              CEFR &amp; Số buổi
                            </label>
                            <div className="flex gap-2">
                              <select
                                value={newMsCefr}
                                onChange={(e) => setNewMsCefr(e.target.value as typeof newMsCefr)}
                                className="h-9 px-2 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                              >
                                {cefrLevels.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                min={1}
                                max={20}
                                value={newMsSessions}
                                onChange={(e) => setNewMsSessions(Number(e.target.value) || 1)}
                                className="w-full h-9 px-2 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                              />
                            </div>
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-ink-secondary mb-1">Mô tả ngắn</label>
                          <input
                            value={newMsDesc}
                            onChange={(e) => setNewMsDesc(e.target.value)}
                            placeholder="Mục tiêu cụ thể của chặng này..."
                            className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface text-sm text-ink"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="secondary" size="sm" onClick={() => setShowAddMilestoneForm(false)}>
                            Hủy
                          </Button>
                          <Button type="submit" size="sm">
                            Thêm vào lộ trình
                          </Button>
                        </div>
                      </form>
                    )}

                    {visibleMilestones.length === 0 ? (
                      <div className="text-sm text-ink-secondary py-6">
                        Học viên này chưa có lộ trình chi tiết. Nhấn &ldquo;AI đề xuất lộ trình&rdquo; hoặc &ldquo;Khởi tạo lộ trình&rdquo; để tạo các chặng học theo năng lực đầu vào.
                      </div>
                    ) : (
                      <div className="ops-row-list">
                        {visibleMilestones.map((ms, idx) => {
                          const plannedVal = plannedSessionsByMilestone[ms.id] ?? ms.plannedSessions;
                          const isProposed = ms.status === 'proposed';
                          const isExcluded = ms.status === 'rejected';
                          const isCompleted = ms.status === 'completed';
                          const originalSessions = livePath?.milestones.find((m) => m.id === ms.id)?.plannedSessions;
                          const sessionDelta =
                            typeof originalSessions === 'number' ? plannedVal - originalSessions : 0;

                          const statusLabel = isCompleted
                            ? 'Đã hoàn thành'
                            : ms.status === 'in_progress'
                              ? 'Đang học'
                              : isProposed
                                ? 'Chờ duyệt'
                                : isExcluded
                                  ? 'Tạm tắt'
                                  : 'Đang bật';
                          const statusTone = isCompleted
                            ? 'completed'
                            : ms.status === 'in_progress'
                              ? 'confirmed'
                              : isProposed
                                ? 'proposed'
                                : 'neutral';

                          return (
                            <div
                              key={ms.id}
                              draggable
                              onDragStart={() => setDragMilestoneId(ms.id)}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={() => {
                                if (!dragMilestoneId || dragMilestoneId === ms.id) return;
                                const fromIdx = pathMilestonesDraft.findIndex((m) => m.id === dragMilestoneId);
                                if (fromIdx >= 0) moveMilestone(fromIdx, idx);
                                setDragMilestoneId(null);
                              }}
                              onDragEnd={() => setDragMilestoneId(null)}
                              className={`ops-row ${isExcluded ? 'opacity-60' : ''}`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  <span
                                    className="pt-0.5 text-ink-muted cursor-grab select-none"
                                    title="Kéo thả để đổi thứ tự chặng"
                                    aria-hidden="true"
                                  >
                                    <GripVertical size={15} />
                                  </span>
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono text-xs text-ink-muted">#{idx + 1}</span>
                                      <span className="text-sm font-semibold text-ink">{ms.title}</span>
                                      <Badge tone={statusTone}>{statusLabel}</Badge>
                                      {sessionDelta !== 0 && (
                                        <span className="text-[11px] font-medium text-accent-text">
                                          {sessionDelta > 0 ? `+${sessionDelta} buổi` : `Bớt ${Math.abs(sessionDelta)} buổi`}
                                        </span>
                                      )}
                                      <span className="text-xs text-ink-muted">
                                        CEFR {ms.cefrTarget} · {SKILL_LABELS[ms.skillFocus]?.vi ?? ms.skillFocus}
                                      </span>
                                    </div>
                                    <p className="text-xs text-ink-secondary">{ms.description}</p>
                                    {ms.aiReason && (
                                      <p className="text-xs text-accent-text">Gợi ý AI: {ms.aiReason}</p>
                                    )}
                                    <p className="text-xs text-ink-muted">
                                      Tiến độ: {ms.completedSessions}/{plannedVal} buổi đã hoàn thành
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveMilestone(idx, idx - 1)}
                                    aria-label={`Đưa chặng ${ms.title} lên`}
                                    className="h-7 w-7 inline-flex items-center justify-center rounded-[6px] border border-hairline bg-surface-elevated text-ink-secondary hover:text-ink disabled:opacity-40 cursor-pointer"
                                  >
                                    <ArrowUp size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === visibleMilestones.length - 1}
                                    onClick={() => moveMilestone(idx, idx + 1)}
                                    aria-label={`Đưa chặng ${ms.title} xuống`}
                                    className="h-7 w-7 inline-flex items-center justify-center rounded-[6px] border border-hairline bg-surface-elevated text-ink-secondary hover:text-ink disabled:opacity-40 cursor-pointer"
                                  >
                                    <ArrowDown size={13} />
                                  </button>

                                  <div className="ops-qty" aria-label={`Số buổi chặng ${ms.title}`}>
                                    <button
                                      type="button"
                                      aria-label={`Giảm số buổi ${ms.title}`}
                                      onClick={() =>
                                        setPlannedSessionsByMilestone((prev) => ({
                                          ...prev,
                                          [ms.id]: Math.max(Math.max(1, ms.completedSessions), plannedVal - 1),
                                        }))
                                      }
                                    >
                                      -
                                    </button>
                                    <span>{plannedVal} buổi</span>
                                    <button
                                      type="button"
                                      aria-label={`Tăng số buổi ${ms.title}`}
                                      onClick={() =>
                                        setPlannedSessionsByMilestone((prev) => ({
                                          ...prev,
                                          [ms.id]: Math.min(40, plannedVal + 1),
                                        }))
                                      }
                                    >
                                      +
                                    </button>
                                  </div>

                                  {!isCompleted && !isProposed && (
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={!isExcluded}
                                      aria-label={isExcluded ? `Bật lại chặng ${ms.title}` : `Tắt tạm thời chặng ${ms.title}`}
                                      onClick={() => toggleMilestoneActive(ms.id)}
                                      className={`ops-pill-btn ${!isExcluded ? 'ops-pill-btn--active' : ''}`}
                                    >
                                      {isExcluded ? 'Đang tắt' : 'Bật'}
                                    </button>
                                  )}

                                  {isProposed && (
                                    <>
                                      <Button
                                        type="button"
                                        size="sm"
                                        onClick={() => void handleDecision(ms.id, 'accepted')}
                                      >
                                        <Check size={13} />
                                        Duyệt
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="secondary"
                                        onClick={() => void handleDecision(ms.id, 'rejected')}
                                      >
                                        <X size={13} />
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}

                        {/* Fixed Capstone Row */}
                        <div className="ops-row">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs text-ink-secondary">
                              <Award size={15} className="text-accent-text" />
                              <span className="font-semibold text-ink">Đánh giá &amp; Test cuối khóa 1-1</span>
                              <span>· Cố định ở cuối khóa (1 buổi)</span>
                            </div>
                            <Link
                              to="/teacher/final-review"
                              className="text-xs font-medium text-accent-text hover:underline"
                            >
                              Mở bảng chấm cuối khóa →
                            </Link>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="ops-section space-y-4">
                    <div className="ops-section-head">
                      <div>
                        <h2 className="ops-section-title">
                          <CalendarClock size={15} />
                          Gợi ý 3 khung giờ cho buổi học đầu tiên
                        </h2>
                        <div className="ops-section-sub">
                          Lấy trực tiếp từ lịch trống thực tế (1-1 theo từng slot) để gửi kèm khi xác nhận lộ trình
                        </div>
                      </div>
                      {suggestedFirstSlots.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            const text = suggestedFirstSlots
                              .filter((s) => s.selected)
                              .map((s) => s.label)
                              .join('\n');
                            if (!text) return;
                            await navigator.clipboard?.writeText(text).catch(() => undefined);
                            pushToast({ tone: 'success', title: 'Đã sao chép 3 khung giờ gợi ý' });
                          }}
                        >
                          <Copy size={13} />
                          Sao chép lịch
                        </Button>
                      )}
                    </div>

                    {loadingFirstSlots ? (
                      <div className="text-xs text-ink-secondary">Đang tìm khung giờ trống tiếp theo...</div>
                    ) : suggestedFirstSlots.length === 0 ? (
                      <div className="text-xs text-ink-secondary">
                        Chưa tìm thấy khung giờ rảnh trong 14 ngày tới. Giáo viên có thể mở thêm slot tại{' '}
                        <Link to="/teacher/availability" className="text-accent-text hover:underline">
                          Hồ sơ &amp; lịch rảnh
                        </Link>
                        .
                      </div>
                    ) : (
                      <div className="ops-pill-group">
                        {suggestedFirstSlots.map((slot) => (
                          <button
                            key={slot.startAt}
                            type="button"
                            onClick={() =>
                              setSuggestedFirstSlots((prev) =>
                                prev.map((item) =>
                                  item.startAt === slot.startAt
                                    ? { ...item, selected: !item.selected }
                                    : item,
                                ),
                              )
                            }
                            className={`ops-pill-btn ${slot.selected ? 'ops-pill-btn--active' : ''}`}
                          >
                            {slot.selected ? '✓ ' : ''}
                            {slot.label}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-hairline text-xs text-ink-secondary">
                      <div>
                        <div className="font-semibold text-ink mb-0.5">Đồng bộ cho học viên</div>
                        Lộ trình và các khung giờ gợi ý gửi thẳng qua thông báo trên cổng học viên.
                      </div>
                      <div>
                        <div className="font-semibold text-ink mb-0.5">Gửi báo cáo phụ huynh</div>
                        Email tổng hợp mục tiêu, năng lực và lộ trình mới được gửi kèm cho phụ huynh.
                      </div>
                      <div>
                        <div className="font-semibold text-ink mb-0.5">Liên thông lịch &amp; gói học</div>
                        Các slot đã được khóa riêng cho buổi đầu tiên chỉ dành cho học viên khi xác nhận đặt.
                      </div>
                    </div>
                  </div>

                  <div className="ops-section">
                    <details className="workspace-disclosure">
                      <summary>Theo dõi &amp; điều chỉnh chặng nâng cao</summary>
                      <PathRevisionPanel
                        studentId={liveStudent.userId}
                        onChanged={() => void loadStudentWorkspace(liveStudent.userId)}
                      />
                    </details>
                  </div>
                </section>
              </div>
            );
          })()}
        </section>
      )}
      {studentTab !== 'path' && (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-ink">
              {liveStudent.user?.fullName ?? 'Học viên'}
            </h2>
            <p className="text-sm text-ink-secondary mt-0.5"></p>
          </div>
          {assignedStudents.length > 1 && (
            <select
              aria-label="Chọn học viên"
              value={selectedStudentId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedStudentId(nextId);
                void loadStudentWorkspace(nextId);
              }}
              className="h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs font-semibold text-ink"
            >
              {assignedStudents.map((stu) => (
                <option key={stu.userId} value={stu.userId}>
                  {stu.user?.fullName ?? stu.userId} (CEFR {stu.currentCefr})
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      <div className="teacher-workbench" hidden={studentTab === 'path'}>
        <Panel className="space-y-4 workspace-panel" hidden={studentTab !== 'overview'}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">
                {liveStudent?.user?.fullName ?? 'Chưa chọn học viên'}
              </h2>
              <p className="text-xs text-ink-secondary">
                {liveStudent?.goal?.goalType
                  ? `Mục tiêu: ${liveStudent.goal.goalType.toUpperCase()} ${liveStudent.goal.targetScore ?? liveStudent.goal.targetCefr ?? ''}`
                  : 'Chưa chọn mục tiêu'}
              </p>
              {liveStudent?.remainingSessions !== undefined && (
                <p className="text-[11px] font-mono text-ink-muted mt-0.5">
                  Sổ cái còn lại: {liveStudent.remainingSessions} buổi
                </p>
              )}
            </div>
            <Badge tone="confirmed" className="font-mono">
              CEFR {liveStudent?.currentCefr ?? 'Chưa đánh giá'}
            </Badge>
          </div>

          {liveStudent?.measuredSkills?.length ? (
            <SkillRadar
              current={liveStudent?.skillScores ?? skills}
              target={undefined}
              maxScore={100}
              height={240}
              measuredSkills={liveStudent.measuredSkills}
            />
          ) : (
            <p className="text-ink-secondary">Chưa có điểm kỹ năng được đánh giá.</p>
          )}

          <div className="pt-3 border-t border-hairline space-y-1.5 text-xs">
            <p className="font-semibold text-ink">Điểm yếu tự khai &amp; ghi nhận lớp học:</p>
            <ul className="list-disc pl-4 space-y-1 text-ink-secondary">
              {(liveStudent ? (liveStudent.weaknesses ?? []) : []).map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>

          {studentPracticeStats && (
            <div className="pt-3 border-t border-hairline space-y-2 text-xs">
              <p className="font-semibold text-ink">Hoạt động tự ôn giữa 2 buổi học:</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-subtle">
                  <p className="text-[11px] text-ink-muted">Thẻ SRS đã ôn</p>
                  <p className="font-mono font-bold text-ink mt-0.5">
                    {studentPracticeStats.totalCardsLearned} thẻ
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-subtle">
                  <p className="text-[11px] text-ink-muted">Bài Shadowing / Nghe</p>
                  <p className="font-mono font-bold text-ink mt-0.5">
                    {studentPracticeStats.totalAttempts} lượt · {studentPracticeStats.todayMinutes}p
                    hôm nay
                  </p>
                </div>
              </div>
            </div>
          )}
        </Panel>

        <Panel
          className="space-y-4 workspace-panel teacher-detail-panel"
          hidden={studentTab === 'overview' || studentTab === 'requests' || studentTab === 'path'}
        >
          <div hidden={studentTab !== 'path'}>
            <h2 className="text-base font-bold text-ink">
              Danh sách chặng &amp; Đề xuất chờ duyệt
            </h2>
            {liveStudent && (
              <div className="flex flex-wrap items-center gap-2 mt-2 mb-3">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={generatingPath}
                  onClick={async () => {
                    setGeneratingPath(true);
                    const response = await apiJson<ApiLearningPathDto>(
                      '/api/v1/learning-paths/generate',
                      {
                        method: 'POST',
                        body: JSON.stringify({ studentId: liveStudent.userId }),
                      },
                    );
                    setGeneratingPath(false);
                    if (response.ok) setLivePath(response.data);
                    pushToast({
                      tone: response.ok ? 'success' : 'danger',
                      title: response.ok
                        ? 'Đã tạo lộ trình theo mục tiêu hiện tại; các chặng chờ giáo viên duyệt'
                        : 'Không tạo được đề xuất lộ trình',
                    });
                  }}
                >
                  {generatingPath ? 'Đang rà soát…' : 'Đề xuất lại theo mục tiêu hiện tại'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={aiPathBusy}
                  onClick={async () => {
                    setAiPathBusy(true);
                    const res = await apiJson('/api/v1/ai/path-proposal', {
                      method: 'POST',
                      body: JSON.stringify({
                        studentId: liveStudent.userId,
                        focusGoal: liveStudent.goal?.goalType,
                      }),
                    });
                    setAiPathBusy(false);
                    pushToast({
                      tone: res.ok ? 'success' : 'danger',
                      title: res.ok
                        ? 'AI đã đề xuất thêm chặng bổ sung chờ duyệt'
                        : 'Chưa tạo được đề xuất AI',
                      description: res.ok ? undefined : res.message,
                    });
                    if (res.ok) await loadStudentWorkspace(liveStudent.userId);
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  <span>{aiPathBusy ? 'AI đang đề xuất...' : 'AI đề xuất chặng bổ sung'}</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={aiWeaknessBusy}
                  onClick={async () => {
                    setAiWeaknessBusy(true);
                    const res = await apiJson<{
                      summary: string;
                      result?: { focusAreas?: string[] };
                    }>('/api/v1/ai/weakness-analysis', {
                      method: 'POST',
                      body: JSON.stringify({ studentId: liveStudent.userId }),
                    });
                    setAiWeaknessBusy(false);
                    if (!res.ok) {
                      pushToast({
                        tone: 'danger',
                        title: 'Chưa chạy được phân tích điểm yếu AI',
                        description: res.message,
                      });
                      return;
                    }
                    setAiWeaknessReport({
                      summary: res.data.summary,
                      focusAreas: Array.isArray(res.data.result?.focusAreas)
                        ? res.data.result.focusAreas
                        : [],
                    });
                  }}
                >
                  <span>{aiWeaknessBusy ? 'Đang phân tích...' : 'AI phân tích lỗi lặp lại'}</span>
                </Button>
              </div>
            )}

            {aiWeaknessReport && (
              <div className="mb-3 p-3 rounded-[var(--radius-md)] border border-hairline bg-subtle text-xs space-y-1">
                <strong className="text-ink block">Phân tích lỗi lặp lại từ AI</strong>
                <p className="text-ink-secondary">{aiWeaknessReport.summary}</p>
                {aiWeaknessReport.focusAreas.length > 0 && (
                  <p className="text-accent">
                    Trọng tâm gợi ý: {aiWeaknessReport.focusAreas.join(' · ')}
                  </p>
                )}
              </div>
            )}

            {hasToken && !livePath ? (
              <p className="text-sm text-ink-secondary">
                Chưa có lộ trình theo mục tiêu hiện tại. Cần kết quả đánh giá đầu vào và mức mục
                tiêu rõ ràng để đề xuất các chặng học.
              </p>
            ) : (
              <div className="divide-y divide-hairline">
                {displayedMilestones.map((ms) => (
                  <div key={ms.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-ink">{ms.title}</p>
                        <p className="text-xs text-ink-secondary mt-0.5">{ms.description}</p>
                      </div>
                      {ms.status === 'proposed' ? (
                        <ProposedAIBadge />
                      ) : (
                        <Badge tone={ms.status === 'completed' ? 'completed' : 'neutral'}>
                          {ms.status}
                        </Badge>
                      )}
                    </div>

                    {ms.status !== 'proposed' && ms.status !== 'completed' && livePath && (
                      <form
                        className="flex flex-wrap items-end gap-2"
                        onSubmit={async (event) => {
                          event.preventDefault();
                          const count = ms.completedSessions;
                          const response = await apiJson(
                            `/api/v1/learning-paths/${livePath._id}/milestones/${ms.id}/progress`,
                            {
                              method: 'PATCH',
                              body: JSON.stringify({
                                completedSessions: count,
                                status: 'completed',
                              }),
                            },
                          );
                          pushToast({
                            tone: response.ok ? 'success' : 'danger',
                            title: response.ok
                              ? 'Đã cập nhật tiến độ chặng'
                              : 'Không cập nhật được tiến độ chặng',
                          });
                          if (response.ok && liveStudent)
                            await loadStudentWorkspace(liveStudent.userId);
                        }}
                      >
                        <p className="text-xs">
                          Đã học {ms.completedSessions} buổi · Dự kiến {ms.plannedSessions} buổi. Số
                          buổi được ghi nhận từ đánh giá sau buổi học.
                        </p>
                        <p className="text-xs">
                          {livePath.monitoring?.stages
                            .find((stage) => stage.id === ms.id)
                            ?.blockers.join(' ')}
                        </p>
                        <Button
                          type="submit"
                          variant="secondary"
                          size="sm"
                          disabled={
                            !livePath.monitoring?.stages.find((stage) => stage.id === ms.id)?.ready
                          }
                        >
                          Xác nhận đạt chặng
                        </Button>
                      </form>
                    )}
                    {ms.status === 'proposed' && (
                      <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-proposed-bg)]/45 border border-dashed border-[var(--status-proposed-border)] space-y-2.5">
                        <label className="block text-xs text-ink-secondary">
                          Số buổi giáo viên duyệt cho chặng
                          <input
                            aria-label={`Số buổi duyệt ${ms.title}`}
                            type="number"
                            min={1}
                            max={40}
                            value={plannedSessionsByMilestone[ms.id] ?? ms.plannedSessions}
                            onChange={(event) =>
                              setPlannedSessionsByMilestone((previous) => ({
                                ...previous,
                                [ms.id]: Number(event.target.value),
                              }))
                            }
                            className="block w-28 mt-1 p-2 rounded-lg border border-hairline bg-surface"
                          />
                        </label>
                        {ms.aiReason && (
                          <p className="text-xs text-ink-secondary">
                            <span className="font-semibold text-ink">Căn cứ đề xuất: </span>
                            {ms.aiReason}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => void handleDecision(ms.id, 'accepted')}
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Duyệt chặng</span>
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleDecision(ms.id, 'rejected')}
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Từ chối</span>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          {(() => {
            const displayedHomeworkList = liveStudent
              ? studentHomework
              : hasToken
                ? []
                : homework.map((h) => ({
                    id: h.id,
                    title: h.title,
                    homeworkType: 'speaking' as const,
                    skillFocus: h.skill,
                    prompt: h.prompt,
                    status: h.status as 'todo' | 'submitted' | 'graded',
                    maxScore: 100,
                    autoSuggestedScore: h.status === 'submitted' ? 88 : undefined,
                    score: h.score,
                  }));
            return (
              <div className="space-y-3">
                <details className="workspace-disclosure" hidden={studentTab !== 'homework'}>
                  <summary>Gợi ý bài tập từ AI</summary>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-ink">
                      Đề xuất từ AI chờ duyệt ({aiProposals.length})
                    </h3>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={generatingAiEx}
                      onClick={() => void handleGenerateAiExercise()}
                    >
                      <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      <span>{generatingAiEx ? 'AI đang tạo...' : 'Gợi ý bài tập AI'}</span>
                    </Button>
                  </div>
                  {aiProposals.map((prop) => (
                    <div
                      key={prop.id}
                      className="p-3 rounded-[var(--radius-md)] bg-subtle border border-hairline space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-ink">{prop.feature}</span>
                        <ProposedAIBadge />
                      </div>
                      <p className="text-ink-secondary">{prop.summary}</p>
                      <div className="flex gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => void handleAiProposalDecision(prop.id, 'approved')}
                        >
                          Duyệt đề xuất
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleAiProposalDecision(prop.id, 'rejected')}
                        >
                          Từ chối
                        </Button>
                      </div>
                    </div>
                  ))}
                </details>
                <div className="space-y-2.5" hidden={studentTab !== 'homework'}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-ink">
                      Bài tập đã giao &amp; Chờ chấm điểm ({displayedHomeworkList.length})
                    </h3>
                    <Button variant="secondary" size="sm" onClick={() => setAssignModalOpen(true)}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Giao bài tập mới</span>
                    </Button>
                  </div>
                  {displayedHomeworkList.map((hw) => (
                    <div
                      key={hw.id}
                      className="p-3 rounded-[var(--radius-md)] bg-subtle border border-hairline flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-ink">{hw.title}</p>
                        <p className="text-ink-muted font-mono">
                          {hw.status}
                          {hw.autoSuggestedScore !== undefined
                            ? ` · Auto gợi ý: ${hw.autoSuggestedScore}/${hw.maxScore}`
                            : ''}
                          {hw.score !== undefined ? ` · Điểm: ${hw.score}/${hw.maxScore}` : ''}
                        </p>
                      </div>
                      {hw.status === 'submitted' && liveStudent && (
                        <Button
                          variant="accent"
                          size="sm"
                          disabled={gradingId === hw.id}
                          onClick={() => {
                            setHomeworkToGrade(
                              studentHomework.find((item) => item.id === hw.id) ?? {
                                id: hw.id,
                                title: hw.title,
                                maxScore: hw.maxScore,
                              },
                            );
                            setHomeworkGrade(hw.autoSuggestedScore ?? 0);
                            setHomeworkFeedback('');
                          }}
                        >
                          {gradingId === hw.id ? 'Đang chấm...' : 'Chấm điểm ngay'}
                        </Button>
                      )}
                    </div>
                  ))}
                </div>

                {studentTab === 'homework' && shadowReviews.length > 0 && (
                  <div className="pt-3 border-t border-hairline space-y-2.5">
                    <h3 className="text-sm font-bold text-ink">
                      Bài Shadowing chờ giáo viên duyệt ({shadowReviews.length})
                    </h3>
                    {shadowReviews.map((att) => (
                      <div
                        key={att.id}
                        className="p-3 rounded-[var(--radius-md)] bg-[var(--status-proposed-bg)]/45 border border-dashed border-[var(--status-proposed-border)] space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-ink">
                            {att.lessonTitle ?? 'Audio Lab'} · Câu {att.segmentIndex + 1}
                          </span>
                          <Badge tone="proposed">Chờ duyệt bài luyện</Badge>
                        </div>
                        <p className="font-mono text-ink-secondary">
                          Đối chiếu bản chép lời: {att.autoScore}/100 · Khớp từ {att.accuracyPct}% ·{' '}
                          {att.spokenTranscript}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={async () => {
                              if (!getAccessToken()) {
                                pushToast({
                                  tone: 'danger',
                                  title: 'Vui lòng đăng nhập lại để lưu đánh giá.',
                                });
                                return;
                              }
                              const r = await apiJson(
                                `/api/v1/practice/attempts/${att.id}/review`,
                                {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    decision: 'approved',
                                    verifiedScore: att.autoScore,
                                  }),
                                },
                              );
                              if (r.ok) {
                                pushToast({
                                  tone: 'success',
                                  title: `Đã xác nhận điểm Shadowing ${att.autoScore}/100`,
                                });
                                await loadAssignedPath();
                              } else {
                                pushToast({
                                  tone: 'danger',
                                  title: 'Chưa lưu được đánh giá',
                                  description: r.message,
                                });
                              }
                            }}
                          >
                            Duyệt bài Shadowing
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={async () => {
                              if (!getAccessToken()) {
                                pushToast({
                                  tone: 'danger',
                                  title: 'Vui lòng đăng nhập lại để lưu đánh giá.',
                                });
                                return;
                              }
                              const r = await apiJson(
                                `/api/v1/practice/attempts/${att.id}/review`,
                                {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    decision: 'needs_retry',
                                  }),
                                },
                              );
                              if (r.ok) {
                                pushToast({
                                  tone: 'neutral',
                                  title: 'Đã gửi yêu cầu luyện lại câu Shadowing',
                                });
                                await loadAssignedPath();
                              } else {
                                pushToast({
                                  tone: 'danger',
                                  title: 'Chưa gửi được yêu cầu luyện lại',
                                  description: r.message,
                                });
                              }
                            }}
                          >
                            Yêu cầu luyện lại
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2.5" hidden={studentTab !== 'exams'}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                        <Award className="h-4 w-4 text-accent" aria-hidden="true" />
                        <span>Bài kiểm tra cuối khóa &amp; Trả kết quả ({courseExams.length})</span>
                      </h3>
                      <p className="text-[11px] text-ink-muted"></p>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setRetakeOf(null);
                        setExamQuestionText('');
                        setExamTitle('');
                        setExamInstructions('');
                        setExamModalOpen(true);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Giao test cuối khóa</span>
                    </Button>
                  </div>

                  {courseExams.length === 0 ? (
                    <p className="text-xs text-ink-muted py-1">
                      Chưa có bài kiểm tra cuối khóa nào cho học viên này. Bấm &ldquo;Giao test cuối
                      khóa&rdquo; để tạo đề tổng kết.
                    </p>
                  ) : (
                    courseExams.map((ex) => (
                      <div
                        key={ex.id}
                        data-testid={`course-exam-${ex.id}`}
                        className="p-3 rounded-[var(--radius-md)] bg-subtle border border-hairline space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-bold text-ink">{ex.title}</p>
                              <Badge
                                tone={
                                  ex.status === 'graded'
                                    ? ex.passed
                                      ? 'completed'
                                      : 'alert'
                                    : ex.status === 'submitted'
                                      ? 'proposed'
                                      : 'neutral'
                                }
                              >
                                {ex.status === 'graded'
                                  ? ex.passed
                                    ? `ĐẠT · ${ex.overallScore}/100`
                                    : `CHƯA ĐẠT · ${ex.overallScore}/100`
                                  : ex.status === 'submitted'
                                    ? 'Đã nộp · Chờ chấm'
                                    : 'Chờ học viên làm'}
                              </Badge>
                            </div>
                            <p className="text-[11px] text-ink-muted font-mono">
                              Khóa: {ex.courseTitle} · Chuẩn đạt: {ex.passingScore}/100 · Mục tiêu
                              CEFR {ex.targetCefr}
                            </p>
                          </div>

                          {(ex.status === 'submitted' ||
                            (ex.status === 'assigned' && ex.examQuestions.length === 0)) && (
                            <Button
                              variant="accent"
                              size="sm"
                              onClick={() => {
                                setGradeExamTarget(ex);
                                setExamEvalText('');
                                setExamNextSteps('');
                                setExamSkillScores({});
                                setExamScore('');
                                setExamCefrResult('');
                              }}
                            >
                              <MailCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Chấm &amp; Trả kết quả</span>
                            </Button>
                          )}
                        </div>

                        {ex.studentNotes && (
                          <p className="text-ink-secondary bg-surface p-2 rounded-[var(--radius-sm)] border border-hairline">
                            Bài làm HV: {ex.studentNotes}
                            {ex.autoSuggestedScore !== undefined
                              ? ` (Trắc nghiệm auto: ${ex.autoSuggestedScore}/100)`
                              : ''}
                          </p>
                        )}

                        {ex.status === 'graded' && (
                          <div className="space-y-1 text-ink-secondary">
                            <p className="font-medium text-ink">
                              Đánh giá tiếp thu: {ex.teacherEvaluation}
                            </p>
                            <CourseResultDetails exam={ex} />
                            <div className="flex flex-wrap gap-2">
                              {!ex.passed &&
                                !courseExams.some((item) => item.previousExamId === ex.id) && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                      setRetakeOf(ex);
                                      setExamCourseTitle(ex.courseTitle);
                                      setExamTitle(ex.title + ' · Thi lại');
                                      setExamInstructions(ex.nextSteps ?? '');
                                      setExamQuestionText('');
                                      setExamPassingScore(ex.passingScore);
                                      setExamModalOpen(true);
                                    }}
                                  >
                                    Soạn đề thi lại
                                  </Button>
                                )}
                              {ex.deliveryReceipts.some((receipt) => !receipt.delivered) && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={async () => {
                                    const result = await apiJson(
                                      '/api/v1/learning-paths/final-exams/' +
                                        ex.id +
                                        '/retry-delivery',
                                      { method: 'POST' },
                                    );
                                    pushToast({
                                      tone: result.ok ? 'success' : 'danger',
                                      title: result.ok
                                        ? 'Đã thử gửi lại kết quả'
                                        : 'Không gửi lại được kết quả',
                                    });
                                    if (liveStudent) await loadStudentWorkspace(liveStudent.userId);
                                  }}
                                >
                                  Thử gửi lại kết quả
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })()}
        </Panel>
      </div>

      <Modal
        open={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        title={`Giao bài tập 1-1 mới · ${liveStudent?.user?.fullName ?? 'Học viên'}`}
      >
        <form onSubmit={(e) => void handleAssignHomework(e)} className="space-y-3.5">
          <div>
            <label htmlFor="assign-hw-title" className="block text-xs font-semibold text-ink mb-1">
              Tiêu đề bài tập
            </label>
            <input
              id="assign-hw-title"
              type="text"
              required
              minLength={2}
              value={hwTitle}
              onChange={(e) => setHwTitle(e.target.value)}
              placeholder="Ví dụ: Luyện Speaking Part 3 Topic Urbanisation"
              className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="assign-hw-type" className="block text-xs font-semibold text-ink mb-1">
                Dạng bài tập
              </label>
              <select
                id="assign-hw-type"
                value={hwType}
                onChange={(e) =>
                  setHwType(
                    e.target.value as 'speaking' | 'essay' | 'fill_blank' | 'multiple_choice',
                  )
                }
                className="w-full h-9 px-2.5 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
              >
                <option value="speaking">Nói (Speaking)</option>
                <option value="essay">Tự luận (Essay)</option>
                <option value="fill_blank">Điền khuyết (Fill blank)</option>
                <option value="multiple_choice">Trắc nghiệm (Multiple choice)</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="assign-hw-skill"
                className="block text-xs font-semibold text-ink mb-1"
              >
                Kỹ năng trọng tâm
              </label>
              <select
                id="assign-hw-skill"
                value={hwSkill}
                onChange={(e) => setHwSkill(e.target.value as SkillKey)}
                className="w-full h-9 px-2.5 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
              >
                {(Object.keys(SKILL_LABELS) as SkillKey[]).map((key) => (
                  <option key={key} value={key}>
                    {SKILL_LABELS[key].vi}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {mediaLessons.length > 0 && (
            <div>
              <label
                htmlFor="assign-hw-media"
                className="block text-xs font-semibold text-ink mb-1"
              >
                Đính kèm bài luyện Shadowing / Nghe chép (tuỳ chọn)
              </label>
              <select
                id="assign-hw-media"
                value={hwMediaId}
                onChange={(e) => setHwMediaId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
              >
                <option value="">-- Không đính kèm bài nghe/nói --</option>
                {mediaLessons.map((m) => (
                  <option key={m.id} value={m.id}>
                    [{m.cefrLevel}] {m.titleVi}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="assign-hw-prompt" className="block text-xs font-semibold text-ink mb-1">
              Yêu cầu chi tiết cho học viên
            </label>
            <textarea
              id="assign-hw-prompt"
              rows={4}
              required
              minLength={5}
              value={hwPrompt}
              onChange={(e) => setHwPrompt(e.target.value)}
              placeholder="Ghi âm hoặc viết tối thiểu 120 từ vận dụng 5 từ vựng đã học trong lớp..."
              className="w-full p-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
            />
          </div>
          {hwType === 'multiple_choice' && (
            <QuizBuilder value={hwQuestions} onChange={setHwQuestions} />
          )}
          <label className="block text-sm font-semibold">
            Mức độ bài tập
            <select
              value={hwDifficulty}
              onChange={(e) => setHwDifficulty(e.target.value)}
              className="w-full p-2 border border-hairline rounded-lg bg-surface"
            >
              <option value="">Bài luyện tập, không quy đổi năng lực</option>
              {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((level) => (
                <option key={level}>{level}</option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setAssignModalOpen(false)}
            >
              Huỷ
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={creatingHw}>
              {creatingHw ? 'Đang giao...' : 'Giao bài tập ngay'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Assign Final Course Exam Modal */}
      <Modal
        open={examModalOpen}
        onClose={() => setExamModalOpen(false)}
        title={`${retakeOf ? 'Soạn đề thi lại' : 'Giao bài kiểm tra cuối khóa'} · ${liveStudent?.user?.fullName ?? 'Học viên'}`}
      >
        <form onSubmit={(e) => void handleAssignCourseExam(e)} className="space-y-3.5">
          {!retakeOf && studentEnrollments.length > 0 && (
            <label className="block text-xs font-semibold text-ink">
              Gói học được đánh giá
              <select
                aria-label="Gói học được đánh giá"
                value={examEnrollmentId}
                onChange={(event) => setExamEnrollmentId(event.target.value)}
                className="w-full p-2 mt-1 rounded-lg border border-hairline bg-surface"
              >
                <option value="">Đánh giá độc lập</option>
                {studentEnrollments.map((enrollment) => (
                  <option key={enrollment.id} value={enrollment.id}>
                    {enrollment.packageName ?? enrollment.courseTitle} ·{' '}
                    {enrollment.remainingSessions} buổi còn lại
                  </option>
                ))}
              </select>
            </label>
          )}
          <div>
            <label
              htmlFor="exam-course-title"
              className="block text-xs font-semibold text-ink mb-1"
            >
              Tên khóa học / Chặng đánh giá
            </label>
            <input
              id="exam-course-title"
              type="text"
              required
              value={examCourseTitle}
              onChange={(e) => setExamCourseTitle(e.target.value)}
              className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
            />
          </div>
          <div>
            <label htmlFor="exam-title" className="block text-xs font-semibold text-ink mb-1">
              Tiêu đề bài kiểm tra cuối khóa
            </label>
            <input
              id="exam-title"
              type="text"
              required
              minLength={2}
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              placeholder="Ví dụ: Kiểm tra tổng kết khóa IELTS Speaking B1 → B2"
              className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="exam-cefr" className="block text-xs font-semibold text-ink mb-1">
                CEFR chuẩn đầu ra
              </label>
              <select
                id="exam-cefr"
                value={examTargetCefr}
                onChange={(e) =>
                  setExamTargetCefr(e.target.value as 'A2' | 'B1' | 'B2' | 'C1' | 'C2')
                }
                className="w-full h-9 px-2.5 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink font-mono"
              >
                {(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const).map((lvl) => (
                  <option key={lvl} value={lvl}>
                    CEFR {lvl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="exam-passing" className="block text-xs font-semibold text-ink mb-1">
                Điểm đạt chuẩn (Pass)
              </label>
              <input
                id="exam-passing"
                type="number"
                min={40}
                max={100}
                value={examPassingScore}
                onChange={(e) => setExamPassingScore(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink font-mono"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="exam-instructions"
              className="block text-xs font-semibold text-ink mb-1"
            >
              Hướng dẫn &amp; nội dung đánh giá
            </label>
            <textarea
              id="exam-instructions"
              rows={3}
              required
              minLength={5}
              value={examInstructions}
              onChange={(e) => setExamInstructions(e.target.value)}
              placeholder="Hoàn thành câu hỏi trắc nghiệm, đoạn phản biện và nộp ghi âm Speaking Part 3..."
              className="w-full p-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
            />
          </div>
          <label htmlFor="exam-questions" className="block text-xs font-semibold text-ink">
            Câu hỏi / đề bài (mỗi dòng một câu, tối đa 20 câu)
            <textarea
              id="exam-questions"
              rows={4}
              required
              minLength={2}
              value={examQuestionText}
              onChange={(event) => setExamQuestionText(event.target.value)}
              placeholder="Nhập câu hỏi theo mục tiêu và nội dung đã học. Giáo viên sẽ chấm bài làm theo từng kỹ năng."
              className="w-full mt-1 p-3 rounded-lg border border-hairline bg-surface text-sm"
            />
          </label>
          {retakeOf && (
            <p className="text-xs text-ink-secondary">
              Đề thi lại cần được giáo viên soạn mới dựa trên kỹ năng chưa đạt. Kết quả lần trước
              được giữ trong hồ sơ.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setExamModalOpen(false)}
            >
              Huỷ
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={creatingExam}>
              {creatingExam ? 'Đang giao bài...' : 'Xác nhận giao bài test'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Grade Final Course Exam & Dispatch Email + SMS Result Modal */}
      <Modal
        open={Boolean(homeworkToGrade)}
        onClose={() => setHomeworkToGrade(null)}
        title={`Chấm bài tập · ${homeworkToGrade?.title ?? ''}`}
      >
        {homeworkToGrade?.submittedNote && (
          <p className="text-sm whitespace-pre-wrap text-ink-secondary mb-3">
            Bài làm: {homeworkToGrade.submittedNote}
          </p>
        )}
        {homeworkToGrade?.questions?.map((question) => (
          <div key={question.id} className="p-3 mb-2 rounded-lg bg-subtle text-sm">
            <p className="font-semibold text-ink">{question.prompt}</p>
            <p className="whitespace-pre-wrap text-ink-secondary">
              {homeworkToGrade.submittedAnswers?.find((answer) => answer.questionId === question.id)
                ?.answer || 'Chưa trả lời'}
            </p>
          </div>
        ))}
        {homeworkToGrade?.audioUrl && /^https?:\/\//.test(homeworkToGrade.audioUrl) && (
          <a
            href={homeworkToGrade.audioUrl}
            target="_blank"
            rel="noreferrer"
            className="text-accent underline text-sm"
          >
            Mở bài ghi âm
          </a>
        )}
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!homeworkToGrade || !liveStudent || gradingId) return;
            setGradingId(homeworkToGrade.id);
            const response = await apiJson(
              `/api/v1/curriculum/homework/${homeworkToGrade.id}/grade`,
              {
                method: 'POST',
                body: JSON.stringify({
                  score: homeworkGrade,
                  teacherFeedback: homeworkFeedback.trim(),
                }),
              },
            );
            setGradingId(null);
            if (!response.ok) {
              pushToast({
                tone: 'danger',
                title: 'Chấm bài tập thất bại',
                description: response.message,
              });
              return;
            }
            pushToast({
              tone: 'success',
              title: `Đã chấm ${homeworkGrade}/${homeworkToGrade.maxScore}đ cho ${homeworkToGrade.title}`,
            });
            setHomeworkToGrade(null);
            await loadStudentWorkspace(liveStudent.userId);
          }}
        >
          <label className="block text-sm text-ink" htmlFor="homework-grade">
            Điểm do giáo viên xác nhận
            <input
              id="homework-grade"
              type="number"
              min={0}
              max={homeworkToGrade?.maxScore ?? 100}
              step="0.5"
              required
              value={homeworkGrade}
              onChange={(event) => setHomeworkGrade(Number(event.target.value))}
              className="w-full mt-1 p-2 rounded-lg border border-hairline bg-surface"
            />
          </label>
          <label className="block text-sm text-ink" htmlFor="homework-feedback">
            Nhận xét bài làm
            <textarea
              id="homework-feedback"
              rows={3}
              minLength={2}
              maxLength={2000}
              required
              value={homeworkFeedback}
              onChange={(event) => setHomeworkFeedback(event.target.value)}
              className="w-full mt-1 p-3 rounded-lg border border-hairline bg-surface"
            />
          </label>
          <Button type="submit" disabled={Boolean(gradingId)}>
            Xác nhận chấm bài tập
          </Button>
        </form>
      </Modal>
      <Modal
        open={Boolean(gradeExamTarget)}
        onClose={() => setGradeExamTarget(null)}
        title={`Chấm điểm cuối khóa & Trả kết quả · ${gradeExamTarget?.title ?? ''}`}
      >
        {gradeExamTarget && (
          <form onSubmit={(e) => void handleGradeCourseExam(e)} className="space-y-3.5">
            {gradeExamTarget.examQuestions.map((question) => (
              <div key={question.id} className="p-3 bg-subtle rounded-lg text-sm space-y-1">
                <p className="font-semibold text-ink">{question.prompt}</p>
                <p className="whitespace-pre-wrap text-ink-secondary">
                  {gradeExamTarget.submittedAnswers.find(
                    (answer) => answer.questionId === question.id,
                  )?.answer || 'Chưa có câu trả lời'}
                </p>
              </div>
            ))}
            {gradeExamTarget.speakingAudioUrl &&
              /^https?:\/\//.test(gradeExamTarget.speakingAudioUrl) && (
                <a
                  href={gradeExamTarget.speakingAudioUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm text-accent underline"
                >
                  Mở bài ghi âm của học viên
                </a>
              )}
            {gradeExamTarget.studentNotes && (
              <div className="p-2.5 rounded-[var(--radius-md)] bg-subtle border border-hairline text-xs text-ink-secondary">
                <span className="font-bold text-ink">Bài làm học viên: </span>
                {gradeExamTarget.studentNotes}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="grade-exam-score"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  Điểm tổng kết (0–100) · Đạt &ge; {gradeExamTarget.passingScore}
                </label>
                <input
                  id="grade-exam-score"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  required
                  value={examScore}
                  onChange={(e) =>
                    setExamScore(e.target.value === '' ? '' : Number(e.target.value))
                  }
                  className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor="grade-exam-cefr"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  CEFR đánh giá đạt được
                </label>
                <select
                  id="grade-exam-cefr"
                  required
                  value={examCefrResult}
                  onChange={(e) =>
                    setExamCefrResult(e.target.value as 'A2' | 'B1' | 'B2' | 'C1' | 'C2')
                  }
                  className="w-full h-9 px-2.5 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink font-mono"
                >
                  {(['A2', 'B1', 'B2', 'C1', 'C2'] as const).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      CEFR {lvl}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-2.5 rounded-[var(--radius-md)] bg-subtle border border-hairline flex items-center justify-between text-xs">
              <span className="text-ink-secondary font-medium">Kết quả xét duyệt khóa học:</span>
              <Badge
                tone={
                  examScore !== '' && examScore >= gradeExamTarget.passingScore
                    ? 'completed'
                    : 'alert'
                }
              >
                {examScore !== '' && examScore >= gradeExamTarget.passingScore
                  ? 'ĐẠT KHÓA HỌC (PASS)'
                  : 'CHƯA ĐẠT (CẦN ÔN LẠI)'}
              </Badge>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-ink">
                Điểm kỹ năng thực sự được đánh giá (0–100)
              </legend>
              <p className="text-xs text-ink-muted">
                Để trống kỹ năng chưa kiểm tra. Chỉ các kỹ năng có điểm mới cập nhật hồ sơ tiến bộ.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(Object.keys(SKILL_LABELS) as SkillKey[]).map((skill) => (
                  <label key={skill} className="text-xs text-ink-secondary">
                    {SKILL_LABELS[skill].vi}
                    <input
                      aria-label={`Điểm cuối khóa ${SKILL_LABELS[skill].vi}`}
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={examSkillScores[skill] ?? ''}
                      onChange={(event) =>
                        setExamSkillScores((previous) => {
                          const next = { ...previous };
                          if (event.target.value === '') delete next[skill];
                          else next[skill] = Number(event.target.value);
                          return next;
                        })
                      }
                      className="w-full p-2 mt-1 rounded-lg border border-hairline bg-surface"
                    />
                  </label>
                ))}
              </div>
            </fieldset>

            <label htmlFor="grade-exam-next-steps" className="block text-xs font-semibold text-ink">
              Hướng học tiếp / kế hoạch ôn bổ sung
              <textarea
                id="grade-exam-next-steps"
                rows={3}
                value={examNextSteps}
                onChange={(event) => setExamNextSteps(event.target.value)}
                placeholder="Ghi rõ kỹ năng cần củng cố, bài cần ôn và điều kiện thi lại nếu chưa đạt."
                className="w-full mt-1 p-3 rounded-lg border border-hairline bg-surface text-sm"
              />
            </label>

            <div>
              <label
                htmlFor="grade-exam-eval"
                className="block text-xs font-semibold text-ink mb-1"
              >
                Đánh giá mức độ tiếp thu &amp; tiến bộ sau khóa học
              </label>
              <textarea
                id="grade-exam-eval"
                rows={3}
                required
                minLength={5}
                value={examEvalText}
                onChange={(e) => setExamEvalText(e.target.value)}
                className="w-full p-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
              />
            </div>

            <div className="space-y-1.5 p-3 rounded-[var(--radius-md)] bg-subtle border border-hairline text-xs">
              <p className="font-semibold text-ink">
                Kênh trả kết quả tự động cho học viên / phụ huynh:
              </p>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={examNotifyEmail}
                  onChange={(e) => setExamNotifyEmail(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>
                  Gửi Email chi tiết (
                  {gradeExamTarget.studentEmail ?? liveStudent?.user?.email ?? 'email học viên'})
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={examNotifySms}
                  onChange={(e) => setExamNotifySms(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>
                  Gửi tin nhắn SĐT / Zalo ZNS ({gradeExamTarget.studentPhone ?? '+84...'})
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setGradeExamTarget(null)}
              >
                Huỷ
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={gradingExam || Object.keys(examSkillScores).length === 0}
              >
                {gradingExam ? 'Đang gửi kết quả...' : 'Chấm & Trả kết quả ngay'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
