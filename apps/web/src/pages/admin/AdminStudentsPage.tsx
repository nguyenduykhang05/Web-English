import { SectionBanner } from '@/components/ui/SectionBanner';
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Download,
  Eye,
  Link2,
  Mail,
  RefreshCw,
  Search,
  Send,
  Users,
} from 'lucide-react';
import {
  apiJson,
  ensureAdminSession,
  getAccessToken,
  type ApiEnrollmentDto,
  type ApiLearningPathDto,
  type ApiSessionDto,
} from '@/lib/apiClient';
import { COURSE_TRACKS, getTrackByGoalType, resolveUnlockedLevelIndex } from '@/lib/courseTracksCatalog';
import { formatLocalDateTime } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { LoadingSkeleton } from '@/components/ui/States';
import '@/components/ops/opsWorkspace.css';

interface StudentDigestResponse {
  currentCefr: string | null;
  targetCefr: string | null;
  attendance: {
    completed: number;
    missed: number;
    upcoming: number;
    totalStudyMinutes: number;
  };
  homework: { total: number; completed: number; completionRate: number };
  skillGrowth: { skill: string; startScore: number; endScore: number; delta: number }[];
  weaknesses: string[];
  highlights: {
    sessionId: string;
    summary: string;
    strengths: string[];
    weaknesses: string[];
    nextFocus?: string;
    submittedAt?: string;
  }[];
}

export interface StudentItem {
  id: string;
  userId: string;
  user: {
    fullName: string;
    email: string;
    phone?: string;
    timezone?: string;
    locale?: string;
  };
  currentCefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | null;
  measuredSkills?: string[];
  goal?: {
    goalType: string;
    targetScore?: string;
    deadline?: string;
  };
  lifecycleStatus: 'lead' | 'trial' | 'active' | 'paused' | 'completed' | 'churned';
  remainingSessions: number;
  skillScores?: {
    listening?: number;
    speaking?: number;
    reading?: number;
    writing?: number;
    vocabulary?: number;
    grammar?: number;
    pronunciation?: number;
  };
  occupation?: string;
  isMinor?: boolean;
  guardian?: {
    fullName: string;
    phone: string;
    email?: string;
    relationship?: string;
  };
  createdAt?: string;
}

const FALLBACK_STUDENTS: StudentItem[] = [];

const CEFR_COLORS: Record<string, string> = {
  A1: 'bg-subtle text-ink-secondary border-hairline',
  A2: 'bg-[var(--primary-subtle)] text-[var(--accent-text)] border-[var(--accent-border)]',
  B1: 'bg-[var(--status-completed-bg)] text-[var(--status-completed-text)] border-[var(--status-completed-border)]',
  B2: 'bg-[var(--status-proposed-bg)] text-[var(--status-proposed-text)] border-[var(--status-proposed-border)]',
  C1: 'bg-[var(--primary-subtle)] text-[var(--accent-text)] border-[var(--accent-border)]',
  C2: 'bg-[var(--status-alert-bg)] text-[var(--status-alert-text)] border-[var(--status-alert-border)]',
};

const LIFECYCLE_TONES: Record<
  string,
  'neutral' | 'proposed' | 'confirmed' | 'completed' | 'alert'
> = {
  lead: 'neutral',
  trial: 'proposed',
  active: 'confirmed',
  paused: 'alert',
  completed: 'completed',
  churned: 'alert',
};

const GOAL_LABELS: Record<string, { vi: string; en: string }> = {
  communication: { vi: 'Giao tiếp phản xạ', en: 'Communication' },
  ielts: { vi: 'Luyện thi IELTS', en: 'IELTS Prep' },
  toeic: { vi: 'Luyện thi TOEIC', en: 'TOEIC Prep' },
  business: { vi: 'Tiếng Anh đi làm', en: 'Business English' },
  study_abroad: { vi: 'Du học & Định cư', en: 'Study Abroad' },
  kids: { vi: 'Tiếng Anh trẻ em', en: 'Kids English' },
  general: { vi: 'Tiếng Anh tổng quát', en: 'General English' },
};

export default function AdminStudentsPage() {
  const { lang, pushToast } = useUIStore();
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [cefrFilter, setCefrFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [goalFilter, setGoalFilter] = useState<string>('all');

  const [selectedStudent, setSelectedStudent] = useState<StudentItem | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [parentLinkUrl, setParentLinkUrl] = useState('');
  const [creatingParentLink, setCreatingParentLink] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [studentDigest, setStudentDigest] = useState<StudentDigestResponse | null>(null);
  const [studentPath, setStudentPath] = useState<ApiLearningPathDto | null>(null);
  const [studentEnrollments, setStudentEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [studentSessions, setStudentSessions] = useState<ApiSessionDto[]>([]);

  const loadStudentDetail = useCallback(async (student: StudentItem) => {
    setSelectedStudent(student);
    setParentLinkUrl('');
    setDetailLoading(true);
    await ensureAdminSession();
    const [digestRes, pathRes, enrollRes, sesRes] = await Promise.all([
      apiJson<StudentDigestResponse>(`/api/v1/reports/students/${student.userId}/digest?days=180`),
      apiJson<ApiLearningPathDto | null>(`/api/v1/learning-paths/student/${student.userId}`),
      apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
      apiJson<{ items: ApiSessionDto[] }>(`/api/v1/sessions?studentId=${student.userId}&limit=30`),
    ]);
    setStudentDigest(digestRes.ok ? digestRes.data : null);
    setStudentPath(pathRes.ok ? pathRes.data : null);
    setStudentEnrollments(
      enrollRes.ok
        ? enrollRes.data.filter(
            (e) =>
              e.studentId === student.userId &&
              !['cancelled', 'churned'].includes(e.status),
          )
        : [],
    );
    setStudentSessions(sesRes.ok ? sesRes.data.items ?? [] : []);
    setDetailLoading(false);
  }, []);

  const handleSendGuardianDigest = async (studentUserId: string) => {
    setSendingDigest(true);
    await ensureAdminSession();
    const res = await apiJson(`/api/v1/reports/students/${studentUserId}/digest/send`, {
      method: 'POST',
      body: JSON.stringify({ days: 90 }),
    });
    setSendingDigest(false);
    pushToast({
      tone: res.ok ? 'success' : 'danger',
      title: res.ok
        ? 'Đã gửi báo cáo năng lực & chuyên cần tới phụ huynh / học viên'
        : 'Chưa gửi được báo cáo phụ huynh',
      description: res.ok ? undefined : res.message,
    });
  };

  const handleCopyParentLink = async (studentUserId: string) => {
    setCreatingParentLink(true);
    await ensureAdminSession();
    const res = await apiJson<{ token: string; path: string; url: string }>(
      `/api/v1/students/${studentUserId}/guardian-link`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    setCreatingParentLink(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa tạo được link phụ huynh', description: res.message });
      return;
    }
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${res.data.path}` : res.data.url;
    setParentLinkUrl(fullUrl);
    await navigator.clipboard?.writeText(fullUrl).catch(() => {});
    pushToast({
      tone: 'success',
      title: 'Đã sao chép liên kết báo cáo cho Phụ huynh',
      description: 'Phụ huynh mở trực tiếp để theo dõi lịch học và nhận xét 1-1.',
    });
  };

  const fetchStudents = useCallback(async () => {
    setLoading(true);
    await ensureAdminSession();
    const res = await apiJson<{ items: StudentItem[]; total: number }>(
      '/api/v1/students?limit=100',
    );
    if (res.ok && res.data?.items) {
      setStudents(res.data.items);
    } else {
      setStudents([]);
      pushToast({
        tone: 'danger',
        title: 'Chưa tải được dữ liệu',
        description: res.ok ? undefined : res.message,
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchStudents();
  }, [fetchStudents]);

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      await ensureAdminSession();
      const token = getAccessToken();
      const res = await fetch('/api/v1/students/export/csv', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `students_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
      } else {
        // Client-side CSV generation fallback
        const headers = ['Họ tên', 'Email', 'SĐT', 'CEFR', 'Mục tiêu', 'Số buổi còn', 'Trạng thái'];
        const rows = (students.length > 0 ? students : FALLBACK_STUDENTS).map((s) => [
          `"${s.user.fullName}"`,
          `"${s.user.email}"`,
          `"${s.user.phone || ''}"`,
          s.currentCefr,
          `"${s.goal?.goalType || ''}"`,
          s.remainingSessions,
          s.lifecycleStatus,
        ]);
        const csvContent =
          '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `students_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
      }
      pushToast({
        tone: 'success',
        title: lang === 'vi' ? 'Đã xuất file CSV thành công' : 'Exported CSV successfully',
      });
    } catch {
      pushToast({
        tone: 'danger',
        title: lang === 'vi' ? 'Xuất CSV thất bại' : 'Export CSV failed',
      });
    } finally {
      setExportingCsv(false);
    }
  };

  const handleUpdateLifecycleStatus = async (newStatus: StudentItem['lifecycleStatus']) => {
    if (!selectedStudent) return;
    setUpdatingStatus(true);
    await ensureAdminSession();
    const response = await apiJson<StudentItem>(`/api/v1/students/${selectedStudent.userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ lifecycleStatus: newStatus }),
    });
    setUpdatingStatus(false);
    if (!response.ok) {
      pushToast({
        tone: 'danger',
        title: 'Chưa cập nhật được học viên',
        description: response.message,
      });
      return;
    }

    // Instant local state update
    setSelectedStudent(response.data);
    setStudents((prev) => prev.map((s) => (s.userId === response.data.userId ? response.data : s)));
    pushToast({
      tone: 'success',
      title: lang === 'vi' ? 'Đã cập nhật trạng thái học viên' : 'Student status updated',
    });
  };

  // Filter logic
  const filteredStudents = students.filter((s) => {
    const q = searchQuery.toLowerCase().trim();
    const matchQuery =
      !q ||
      s.user.fullName.toLowerCase().includes(q) ||
      s.user.email.toLowerCase().includes(q) ||
      (s.user.phone && s.user.phone.includes(q));

    const matchCefr = cefrFilter === 'all' || s.currentCefr === cefrFilter;
    const matchStatus = statusFilter === 'all' || s.lifecycleStatus === statusFilter;
    const matchGoal = goalFilter === 'all' || s.goal?.goalType === goalFilter;

    return matchQuery && matchCefr && matchStatus && matchGoal;
  });

  const activeCount = students.filter((s) => s.lifecycleStatus === 'active').length;
  const leadTrialCount = students.filter(
    (s) => s.lifecycleStatus === 'lead' || s.lifecycleStatus === 'trial',
  ).length;
  const totalRemainingSessions = students.reduce((acc, s) => acc + (s.remainingSessions || 0), 0);

  if (selectedStudent) {
    const activeEnrollment =
      studentEnrollments.find((e) => e.status === 'active') ?? studentEnrollments[0];
    const completedSessions = studentSessions.filter((s) => s.status === 'completed');
    const upcomingSessions = studentSessions
      .filter((s) => s.status === 'scheduled' || s.status === 'in_progress')
      .slice(0, 4);
    const track =
      getTrackByGoalType(selectedStudent.goal?.goalType ?? studentPath?.goalType) ??
      COURSE_TRACKS[0];
    const unlockedIdx = Math.max(
      0,
      resolveUnlockedLevelIndex(track, selectedStudent.currentCefr ?? 'A1', true),
    );
    const coreSkills = [
      { key: 'listening', label: 'Nghe (Listening)' },
      { key: 'speaking', label: 'Nói (Speaking)' },
      { key: 'reading', label: 'Đọc (Reading)' },
      { key: 'writing', label: 'Viết (Writing)' },
    ] as const;
    const extraSkills = [
      { key: 'vocabulary', label: 'Từ vựng' },
      { key: 'grammar', label: 'Ngữ pháp' },
      { key: 'pronunciation', label: 'Phát âm' },
    ] as const;
    const growthMap = new Map(
      (studentDigest?.skillGrowth ?? []).map((g) => [g.skill, g]),
    );
    const scoredCore = coreSkills.map((sk) => {
      const growth = growthMap.get(sk.key);
      const rawScore =
        selectedStudent.skillScores?.[sk.key as keyof typeof selectedStudent.skillScores] ??
        growth?.endScore ??
        0;
      const measured =
        selectedStudent.measuredSkills?.includes(sk.key) || (growth?.endScore ?? 0) > 0;
      return { ...sk, score: Math.round(rawScore), delta: growth?.delta ?? 0, measured };
    });
    const lowestCore = [...scoredCore]
      .filter((s) => s.measured)
      .sort((a, b) => a.score - b.score)[0];

    return (
      <div className="space-y-5">
        <div className="ops-head">
          <div>
            <div className="ops-breadcrumb">
              <button
                type="button"
                onClick={() => {
                  setSelectedStudent(null);
                  setParentLinkUrl('');
                }}
              >
                Học viên
              </button>
              <span>›</span>
              <span>{selectedStudent.user.fullName}</span>
            </div>
            <div className="ops-head-title-row">
              <h1>Hồ sơ năng lực: {selectedStudent.user.fullName}</h1>
              <Badge tone={LIFECYCLE_TONES[selectedStudent.lifecycleStatus]}>
                {selectedStudent.lifecycleStatus.toUpperCase()}
              </Badge>
            </div>
            <p>
              Hồ sơ năng lực 7 kỹ năng, mục tiêu, lộ trình riêng và tiến bộ sau từng buổi học 1-1.
            </p>
          </div>

          <div className="ops-head-actions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSelectedStudent(null);
                setParentLinkUrl('');
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Danh sách học viên</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={creatingParentLink}
              onClick={() => void handleCopyParentLink(selectedStudent.userId)}
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{creatingParentLink ? 'Đang tạo...' : 'Link phụ huynh'}</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={sendingDigest}
              onClick={() => void handleSendGuardianDigest(selectedStudent.userId)}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{sendingDigest ? 'Đang gửi...' : 'Gửi báo cáo phụ huynh'}</span>
            </Button>
          </div>
        </div>

        {detailLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <div className="ops-split">
            {/* Left Rail: Identity + Guardian + Package */}
            <div className="ops-surface">
              <section className="ops-section">
                <div className="ops-identity">
                  <div className="ops-avatar">
                    {selectedStudent.user.fullName.trim().charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {selectedStudent.user.fullName}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] truncate">
                      {selectedStudent.user.email}
                    </div>
                  </div>
                </div>

                <div className="ops-kv-list">
                  <div className="ops-kv-row">
                    <span className="ops-kv-lbl">Trình độ CEFR</span>
                    <span className="ops-kv-val">{selectedStudent.currentCefr ?? 'Chưa test'}</span>
                  </div>
                  <div className="ops-kv-row">
                    <span className="ops-kv-lbl">Giáo viên phụ trách</span>
                    <span className="ops-kv-val">
                      {activeEnrollment?.teacherName ??
                        studentPath?.assignedTeacherName ??
                        'Chưa phân công'}
                    </span>
                  </div>
                  <div className="ops-kv-row">
                    <span className="ops-kv-lbl">Khóa đang học</span>
                    <span className="ops-kv-val">
                      {activeEnrollment?.courseTitle ?? track.title}
                    </span>
                  </div>
                  <div className="ops-kv-row">
                    <span className="ops-kv-lbl">Mục tiêu</span>
                    <span className="ops-kv-val">
                      {selectedStudent.goal?.goalType
                        ? GOAL_LABELS[selectedStudent.goal.goalType]?.vi ||
                          selectedStudent.goal.goalType
                        : 'Chưa xác định'}
                      {selectedStudent.goal?.targetScore
                        ? ` (${selectedStudent.goal.targetScore})`
                        : ''}
                    </span>
                  </div>
                </div>

                <div className="pt-3 mt-3 border-t border-[var(--border)]">
                  <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-2">
                    Trạng thái vòng đời học viên
                  </span>
                  <div className="ops-pill-group">
                    {(['lead', 'trial', 'active', 'paused', 'completed'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={updatingStatus || selectedStudent.lifecycleStatus === st}
                        onClick={() => void handleUpdateLifecycleStatus(st)}
                        className={`ops-pill-btn ${
                          selectedStudent.lifecycleStatus === st ? 'ops-pill-btn--active' : ''
                        }`}
                      >
                        {st.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className="ops-section">
                <div className="ops-section-head">
                  <h2 className="ops-section-title">Phụ huynh &amp; Liên hệ</h2>
                </div>
                <div className="ops-kv-list">
                  <div className="ops-kv-row">
                    <span className="ops-kv-lbl">Người giám hộ</span>
                    <span className="ops-kv-val">
                      {selectedStudent.guardian?.fullName || 'Chưa khai báo'}
                    </span>
                  </div>
                  <div className="ops-kv-row">
                    <span className="ops-kv-lbl">Email nhận tin</span>
                    <span className="ops-kv-val">
                      {selectedStudent.guardian?.email || selectedStudent.user.email}
                    </span>
                  </div>
                  <div className="ops-kv-row">
                    <span className="ops-kv-lbl">Số điện thoại</span>
                    <span className="ops-kv-val">
                      {selectedStudent.guardian?.phone || selectedStudent.user.phone || '—'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-3">
                  <Badge tone="confirmed">
                    <Mail className="h-3 w-3 mr-1 inline" />
                    Email
                  </Badge>
                  <Badge tone="neutral">Cổng phụ huynh chỉ đọc</Badge>
                </div>
                {parentLinkUrl && (
                  <input
                    type="text"
                    readOnly
                    value={parentLinkUrl}
                    aria-label="Liên kết báo cáo phụ huynh"
                    className="mt-3 w-full h-8 px-2.5 rounded-[6px] border border-[var(--border)] bg-[var(--background)] font-mono text-[11px] text-[var(--text-primary)]"
                  />
                )}
              </section>

              <section className="ops-section">
                <div className="ops-section-head">
                  <h2 className="ops-section-title">Gói học &amp; Buổi 1-1</h2>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold text-[var(--text-primary)] tabular-nums">
                    {selectedStudent.remainingSessions}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    / {activeEnrollment?.purchasedSessions ?? selectedStudent.remainingSessions} buổi
                    còn lại
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Đã học {completedSessions.length} buổi · Sắp học {upcomingSessions.length} buổi
                </p>
                {activeEnrollment?.expiresAt && (
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    Hạn sử dụng đến{' '}
                    {formatLocalDateTime(activeEnrollment.expiresAt, 'Asia/Ho_Chi_Minh').dateLabel}
                  </p>
                )}
              </section>
            </div>

            {/* Right Main Surface: Competency + Personalized Path + Per-session Progress */}
            <div className="ops-surface">
              <section className="ops-section">
                <div className="ops-section-head">
                  <h2 className="ops-section-title">
                    <BarChart3 className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                    <span>Hồ sơ năng lực (4 kỹ năng cốt lõi &amp; 3 bổ trợ)</span>
                  </h2>
                  <Badge tone="confirmed">
                    CEFR {selectedStudent.currentCefr ?? 'A1'}
                    {studentDigest?.targetCefr ? ` → ${studentDigest.targetCefr}` : ''}
                  </Badge>
                </div>

                <div className="ops-skill-list">
                  {scoredCore.map((sk) => (
                    <div key={sk.key} className="ops-skill-row">
                      <div className="ops-skill-meta">
                        <span className="ops-skill-name">{sk.label}</span>
                        <div className="flex items-center gap-2">
                          <span className="ops-skill-score">
                            {sk.measured ? `${sk.score}/100` : 'Chưa đo'}
                          </span>
                          {sk.delta !== 0 && (
                            <Badge tone={sk.delta > 0 ? 'completed' : 'alert'}>
                              {sk.delta > 0 ? `+${sk.delta}` : sk.delta}
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="ops-bar-track">
                        <div
                          className="ops-bar-fill"
                          style={{ width: `${Math.min(100, Math.max(0, sk.score))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 pt-3 border-t border-[var(--border)]">
                  {extraSkills.map((sk) => {
                    const score =
                      selectedStudent.skillScores?.[
                        sk.key as keyof typeof selectedStudent.skillScores
                      ] ?? 0;
                    const measured = selectedStudent.measuredSkills?.includes(sk.key);
                    return (
                      <div key={sk.key} className="flex items-center justify-between text-xs">
                        <span className="text-[var(--text-secondary)]">{sk.label}</span>
                        <span className="font-mono font-semibold text-[var(--accent-text)]">
                          {measured ? `${Math.round(score)}/100` : 'Chưa đo'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {lowestCore && (
                  <div className="ops-notice mt-4">
                    Điểm thấp nhất hiện tại: <strong>{lowestCore.label}</strong> ({lowestCore.score}
                    /100). Khuyến nghị giáo viên tăng cường bài tập thực hành kỹ năng này.
                  </div>
                )}
              </section>

              <section className="ops-section">
                <div className="ops-section-head">
                  <h2 className="ops-section-title">
                    <BookOpen className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                    <span>Lộ trình riêng: {track.title}</span>
                  </h2>
                  <span className="ops-section-sub">
                    {studentPath?.milestones.length
                      ? `${studentPath.milestones.length} chặng đang theo dõi`
                      : `${track.levels.length} bậc đào tạo`}
                  </span>
                </div>

                <div className="ops-roadmap-steps">
                  {track.levels.slice(0, 6).map((lv, idx) => {
                    const stateCls =
                      idx < unlockedIdx
                        ? 'ops-roadmap-step--done'
                        : idx === unlockedIdx
                          ? 'ops-roadmap-step--current'
                          : '';
                    return (
                      <div key={lv.id} className={`ops-roadmap-step ${stateCls}`}>
                        <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-[var(--text-muted)]">
                          <span>Bậc {idx + 1}</span>
                          <span>{lv.sessionsCount} buổi</span>
                        </div>
                        <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {lv.name}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)]">{lv.rangeLabel}</p>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="ops-section">
                <div className="ops-section-head">
                  <h2 className="ops-section-title">Tiến bộ sau từng buổi học</h2>
                  <span className="ops-section-sub">
                    {studentDigest?.highlights.length ?? 0} báo cáo gần đây
                  </span>
                </div>

                {studentDigest?.highlights && studentDigest.highlights.length > 0 ? (
                  <div className="ops-row-list">
                    {studentDigest.highlights.map((hl) => (
                      <div key={hl.sessionId} className="ops-row">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {hl.summary}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                            {hl.submittedAt
                              ? formatLocalDateTime(hl.submittedAt, 'Asia/Ho_Chi_Minh').dateLabel
                              : ''}
                          </span>
                        </div>
                        {hl.nextFocus && (
                          <p className="text-xs text-[var(--accent-text)]">
                            Trọng tâm tiếp theo: {hl.nextFocus}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Chưa có báo cáo buổi học nào được giáo viên gửi trong 180 ngày qua.
                  </p>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <SectionBanner kind="team">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink flex items-center gap-2.5">
              <Users className="h-6 w-6 text-accent" />
              <span>
                {lang === 'vi' ? 'Quản lý học viên tập trung' : 'Centralized Student Management'}
              </span>
            </h1>
            <p className="text-sm text-ink-secondary mt-1">
              {lang === 'vi'
                ? 'Theo dõi toàn bộ học viên, trình độ CEFR, hồ sơ 7 kỹ năng, số buổi và xuất dữ liệu.'
                : 'Monitor all students, CEFR baseline, 7 skills profile, remaining sessions and export data.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={fetchStudents}
              disabled={loading}
              className="gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'vi' ? 'Làm mới' : 'Refresh'}</span>
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={handleExportCsv}
              disabled={exportingCsv}
              className="gap-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {exportingCsv ? '...' : lang === 'vi' ? 'Xuất CSV học viên' : 'Export Students CSV'}
              </span>
            </Button>
          </div>
        </div>
      </SectionBanner>

      {/* KPI Cards */}
      <div className="professional-metrics metrics-4 grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <Panel className="p-4">
          <div className="text-xs font-semibold text-ink-secondary">
            {lang === 'vi' ? 'Tổng số học viên' : 'Total Students'}
          </div>
          <div className="text-2xl font-extrabold text-ink mt-1.5">{students.length}</div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Dữ liệu toàn hệ thống' : 'System-wide accounts'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            {lang === 'vi' ? 'Đang theo học (Active)' : 'Active Learners'}
          </div>
          <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1.5">
            {activeCount}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Đang có gói học kích hoạt' : 'Active package enrollment'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
            {lang === 'vi' ? 'Tiềm năng & Học thử' : 'Leads & Trials'}
          </div>
          <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1.5">
            {leadTrialCount}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Chờ xếp lịch đánh giá' : 'Pending baseline trial'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-medium text-ink-secondary">
            {lang === 'vi' ? 'Tổng buổi khả dụng' : 'Available Sessions'}
          </div>
          <div className="text-2xl font-semibold text-ink mt-1.5">
            {totalRemainingSessions}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Đối soát từ Sổ cái Ledger' : 'Audited via SessionLedger'}
          </div>
        </Panel>
      </div>

      {/* Filters and Search Bar */}
      <Panel className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                lang === 'vi'
                  ? 'Tìm theo họ tên, email, số điện thoại...'
                  : 'Search by name, email, phone...'
              }
              className="w-full h-9 pl-9 pr-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={cefrFilter}
              onChange={(e) => setCefrFilter(e.target.value)}
              className="h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-xs font-medium text-ink focus:border-accent"
            >
              <option value="all">{lang === 'vi' ? 'Tất cả CEFR' : 'All CEFR'}</option>
              <option value="A1">A1 - Sơ cấp</option>
              <option value="A2">A2 - Tiền trung cấp</option>
              <option value="B1">B1 - Trung cấp</option>
              <option value="B2">B2 - Trung cao cấp</option>
              <option value="C1">C1 - Cao cấp</option>
              <option value="C2">C2 - Thành thạo</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-xs font-medium text-ink focus:border-accent"
            >
              <option value="all">{lang === 'vi' ? 'Tất cả trạng thái' : 'All Statuses'}</option>
              <option value="lead">Lead (Tiềm năng)</option>
              <option value="trial">Trial (Học thử)</option>
              <option value="active">Active (Đang học)</option>
              <option value="paused">Paused (Bảo lưu)</option>
              <option value="completed">Completed (Hoàn thành)</option>
            </select>

            <select
              value={goalFilter}
              onChange={(e) => setGoalFilter(e.target.value)}
              className="h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-xs font-medium text-ink focus:border-accent"
            >
              <option value="all">{lang === 'vi' ? 'Tất cả mục tiêu' : 'All Goals'}</option>
              <option value="communication">Giao tiếp</option>
              <option value="ielts">IELTS</option>
              <option value="toeic">TOEIC</option>
              <option value="business">Đi làm</option>
              <option value="study_abroad">Du học</option>
            </select>
          </div>
        </div>
      </Panel>

      {/* Students Table */}
      <Panel className="overflow-hidden">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton rows={5} />
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-12 text-center text-ink-muted">
            <Users className="h-10 w-10 mx-auto text-ink-muted/50 mb-3" />
            <p className="font-semibold text-base text-ink">
              {lang === 'vi' ? 'Không tìm thấy học viên phù hợp' : 'No students found'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-subtle/70 border-b border-hairline text-xs font-semibold text-ink-secondary">
                <tr>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Học viên' : 'Student'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Trình độ CEFR' : 'CEFR'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Mục tiêu' : 'Goal'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Số buổi còn' : 'Remaining'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Trạng thái' : 'Status'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Thao tác' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {filteredStudents.map((st) => {
                  const initial = st.user.fullName.trim().charAt(0).toUpperCase() || 'H';
                  const cefrStyle = CEFR_COLORS[st.currentCefr ?? ''] || CEFR_COLORS.B1;
                  const goalInfo = st.goal?.goalType
                    ? GOAL_LABELS[st.goal.goalType]
                    : { vi: 'Chưa đặt', en: 'Unset' };

                  return (
                    <tr key={st.id} className="hover:bg-subtle/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="h-9 w-9 rounded-full bg-accent/15 text-accent font-bold flex items-center justify-center shrink-0">
                            {initial}
                          </div>
                          <div>
                            <div className="font-semibold text-ink">{st.user.fullName}</div>
                            <div className="text-xs text-ink-muted">{st.user.email}</div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${cefrStyle}`}
                        >
                          {st.currentCefr ?? 'Chưa đánh giá'}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-medium text-xs text-ink">
                          {lang === 'vi' ? goalInfo.vi : goalInfo.en}
                        </div>
                        {st.goal?.targetScore && (
                          <div className="text-[11px] text-ink-muted">
                            {lang === 'vi'
                              ? `Mục tiêu: ${st.goal.targetScore}`
                              : `Target: ${st.goal.targetScore}`}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <span className="font-bold text-ink">{st.remainingSessions}</span>{' '}
                        <span className="text-xs text-ink-muted">
                          {lang === 'vi' ? 'buổi' : 'sessions'}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <Badge tone={LIFECYCLE_TONES[st.lifecycleStatus] || 'neutral'}>
                          {st.lifecycleStatus.toUpperCase()}
                        </Badge>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void loadStudentDetail(st)}
                          className="gap-1.5"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>{lang === 'vi' ? 'Hồ sơ năng lực' : 'Profile'}</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
