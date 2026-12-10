import { SectionBanner } from '@/components/ui/SectionBanner';
import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, Eye, Link2, RefreshCw, Search, Users } from 'lucide-react';
import { apiJson, ensureAdminSession, getAccessToken } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';
import { LoadingSkeleton } from '@/components/ui/States';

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
                          onClick={() => setSelectedStudent(st)}
                          className="gap-1.5"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>{lang === 'vi' ? 'Hồ sơ & 7 kỹ năng' : 'Profile'}</span>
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

      {/* Student Details & 7 Skills Modal */}
      {selectedStudent && (
        <Modal
          open={Boolean(selectedStudent)}
          onClose={() => setSelectedStudent(null)}
          title={lang === 'vi' ? 'Chi tiết hồ sơ học viên' : 'Student Competency Profile'}
        >
          <div className="space-y-5">
            {/* Basic Info */}
            <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-subtle/70 border border-hairline">
              <div className="h-12 w-12 rounded-full bg-accent/20 text-accent font-bold text-lg flex items-center justify-center shrink-0">
                {selectedStudent.user.fullName.trim().charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-base text-ink flex items-center gap-2">
                  <span>{selectedStudent.user.fullName}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold border ${CEFR_COLORS[selectedStudent.currentCefr ?? '']}`}
                  >
                    CEFR {selectedStudent.currentCefr}
                  </span>
                </div>
                <div className="text-xs text-ink-muted mt-0.5 flex flex-wrap gap-x-3">
                  <span>{selectedStudent.user.email}</span>
                  {selectedStudent.user.phone && <span>SĐT: {selectedStudent.user.phone}</span>}
                </div>
              </div>
            </div>

            {/* 7 Skills Mastery Breakdown */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                  <BarChart3 className="h-4 w-4 text-accent" />
                  <span>
                    {lang === 'vi'
                      ? 'Điểm số 7 kỹ năng cốt lõi (0 - 100)'
                      : '7 Skills Mastery (0 - 100)'}
                  </span>
                </div>
                <span className="text-[11px] text-ink-muted">
                  {lang === 'vi' ? 'Cập nhật theo trọng số EMA' : 'EMA updated'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { key: 'listening', labelVi: 'Listening (Nghe)', labelEn: 'Listening' },
                  { key: 'speaking', labelVi: 'Speaking (Nói)', labelEn: 'Speaking' },
                  { key: 'reading', labelVi: 'Reading (Đọc)', labelEn: 'Reading' },
                  { key: 'writing', labelVi: 'Writing (Viết)', labelEn: 'Writing' },
                  { key: 'vocabulary', labelVi: 'Vocabulary (Từ vựng)', labelEn: 'Vocabulary' },
                  { key: 'grammar', labelVi: 'Grammar (Ngữ pháp)', labelEn: 'Grammar' },
                  {
                    key: 'pronunciation',
                    labelVi: 'Pronunciation (Phát âm)',
                    labelEn: 'Pronunciation',
                  },
                ].map((sk) => {
                  const score =
                    selectedStudent.skillScores?.[
                      sk.key as keyof typeof selectedStudent.skillScores
                    ] ?? 0;
                  return (
                    <div
                      key={sk.key}
                      className="p-2.5 rounded-lg border border-hairline bg-surface"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-ink mb-1">
                        <span>{lang === 'vi' ? sk.labelVi : sk.labelEn}</span>
                        <span className="text-accent font-bold">
                          {selectedStudent.measuredSkills?.includes(sk.key)
                            ? score
                            : 'Chưa đánh giá'}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-subtle overflow-hidden">
                        <div
                          className="h-full bg-accent rounded-full transition-all duration-500"
                          style={{ width: `${Math.min(100, Math.max(0, score))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Lifecycle Status Controller */}
            <div className="p-3.5 rounded-xl border border-hairline bg-subtle/50">
              <div className="text-xs font-bold text-ink mb-2">
                {lang === 'vi'
                  ? 'Cập nhật trạng thái vòng đời học viên'
                  : 'Update Student Lifecycle Status'}
              </div>
              <div className="flex flex-wrap gap-2">
                {(['lead', 'trial', 'active', 'paused', 'completed'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={updatingStatus || selectedStudent.lifecycleStatus === st}
                    onClick={() => handleUpdateLifecycleStatus(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                      selectedStudent.lifecycleStatus === st
                        ? 'bg-ink text-surface border-ink shadow-xs'
                        : 'bg-surface hover:bg-hover border-hairline text-ink-secondary'
                    } disabled:opacity-50`}
                  >
                    {st.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-hairline bg-subtle/50 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-ink">Cổng theo dõi dành cho Phụ huynh</div>
                  <p className="text-[11px] text-ink-secondary">
                    Gửi đường dẫn chỉ đọc để phụ huynh xem lịch học, chuyên cần và nhận xét sau mỗi buổi.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={creatingParentLink}
                  onClick={() => void handleCopyParentLink(selectedStudent.userId)}
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{creatingParentLink ? 'Đang tạo...' : 'Tạo & sao chép Link Phụ huynh'}</span>
                </Button>
              </div>
              {parentLinkUrl && (
                <input
                  type="text"
                  readOnly
                  value={parentLinkUrl}
                  className="w-full h-8 px-2.5 rounded border border-hairline bg-surface font-mono text-[11px] text-ink"
                />
              )}
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setSelectedStudent(null);
                  setParentLinkUrl('');
                }}
              >
                {lang === 'vi' ? 'Đóng' : 'Close'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
