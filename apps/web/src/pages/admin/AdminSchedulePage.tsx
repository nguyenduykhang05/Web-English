import { SectionBanner } from '@/components/ui/SectionBanner';
import { useCallback, useEffect, useState } from 'react';
import { Calendar, CalendarDays, Clock, RefreshCw, Search, UserRoundCog, Video, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  apiJson,
  ensureAdminSession,
  type ApiSessionDto,
  type ApiTeacherDto,
} from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';
import { LoadingSkeleton } from '@/components/ui/States';

const STATUS_TONES: Record<string, 'neutral' | 'proposed' | 'confirmed' | 'completed' | 'alert'> = {
  scheduled: 'confirmed',
  in_progress: 'proposed',
  completed: 'completed',
  cancelled: 'alert',
  late_cancelled: 'alert',
  no_show_student: 'alert',
  no_show_teacher: 'alert',
};

const STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  scheduled: { vi: 'Đã lên lịch', en: 'Scheduled' },
  in_progress: { vi: 'Đang diễn ra', en: 'In Progress' },
  completed: { vi: 'Đã hoàn thành', en: 'Completed' },
  cancelled: { vi: 'Đã huỷ', en: 'Cancelled' },
  late_cancelled: { vi: 'Huỷ muộn (<12h)', en: 'Late Cancelled' },
  no_show_student: { vi: 'Học viên vắng', en: 'Student No-show' },
  no_show_teacher: { vi: 'Giáo viên vắng', en: 'Teacher No-show' },
};

export default function AdminSchedulePage() {
  const { lang, pushToast } = useUIStore();
  const [sessions, setSessions] = useState<ApiSessionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Cancel modal
  const [cancelModalSession, setCancelModalSession] = useState<ApiSessionDto | null>(null);
  const [cancelReason, setCancelReason] = useState('Admin hỗ trợ điều chỉnh lịch');
  const [cancelling, setCancelling] = useState(false);

  // Substitute teacher modal
  const [teachers, setTeachers] = useState<ApiTeacherDto[]>([]);
  const [reassignSession, setReassignSession] = useState<ApiSessionDto | null>(null);
  const [substituteTeacherId, setSubstituteTeacherId] = useState('');
  const [reassignReason, setReassignReason] = useState('Điều phối giảng viên dạy thay');
  const [reassigning, setReassigning] = useState(false);

  const fetchSessions = useCallback(async () => {
    setLoading(true);
    await ensureAdminSession();
    const [res, teachersRes] = await Promise.all([
      apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=100'),
      apiJson<{ items: ApiTeacherDto[] }>('/api/v1/teachers?limit=100'),
    ]);
    if (teachersRes.ok && teachersRes.data?.items) {
      setTeachers(teachersRes.data.items);
    }
    if (res.ok && res.data?.items) {
      setSessions(res.data.items);
    } else {
      setSessions([]);
      pushToast({
        tone: 'danger',
        title: 'Chưa tải được dữ liệu',
        description: res.ok ? undefined : res.message,
      });
    }
    setLoading(false);
  }, []);

  const handleReassignTeacher = async () => {
    if (!reassignSession || !substituteTeacherId) return;
    setReassigning(true);
    await ensureAdminSession();
    const res = await apiJson<ApiSessionDto>(
      `/api/v1/sessions/${reassignSession.id}/reassign-teacher`,
      {
        method: 'POST',
        body: JSON.stringify({
          teacherId: substituteTeacherId,
          reason: reassignReason.trim() || undefined,
        }),
      },
    );
    setReassigning(false);
    if (!res.ok) {
      pushToast({
        tone: 'danger',
        title: 'Chưa đổi được giáo viên dạy thay',
        description: res.message,
      });
      return;
    }
    setSessions((prev) =>
      prev.map((s) => (s.id === reassignSession.id ? { ...s, ...res.data } : s)),
    );
    setReassignSession(null);
    pushToast({
      tone: 'success',
      title: 'Đã phân công giảng viên dạy thay',
      description: 'Hệ thống đã gửi thông báo cho học viên và cả hai giảng viên.',
    });
  };

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

  const handleCancelSession = async () => {
    if (!cancelModalSession) return;
    setCancelling(true);

    await ensureAdminSession();
    const response = await apiJson<ApiSessionDto>(
      `/api/v1/sessions/${cancelModalSession.id}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      },
    );

    if (!response.ok) {
      setCancelling(false);
      pushToast({ tone: 'danger', title: 'Chưa hủy được lịch học', description: response.message });
      return;
    }
    setSessions((prev) =>
      prev.map((s) =>
        s.id === cancelModalSession.id ? { ...s, status: response.data.status } : s,
      ),
    );

    setCancelling(false);
    setCancelModalSession(null);
    pushToast({
      tone: 'success',
      title: lang === 'vi' ? 'Đã huỷ buổi học thành công' : 'Session cancelled successfully',
    });
  };

  const filteredSessions = sessions.filter((s) => {
    const q = searchQuery.toLowerCase().trim();
    const matchSearch =
      !q ||
      s.title.toLowerCase().includes(q) ||
      (s.studentName && s.studentName.toLowerCase().includes(q)) ||
      (s.teacherName && s.teacherName.toLowerCase().includes(q)) ||
      s.roomCode.toLowerCase().includes(q);

    const matchStatus = statusFilter === 'all' || s.status === statusFilter;
    return matchSearch && matchStatus;
  });

  const scheduledCount = sessions.filter((s) => s.status === 'scheduled').length;
  const inProgressCount = sessions.filter((s) => s.status === 'in_progress').length;
  const completedCount = sessions.filter((s) => s.status === 'completed').length;
  const issueCount = sessions.filter((s) =>
    ['cancelled', 'late_cancelled', 'no_show_student', 'no_show_teacher'].includes(s.status),
  ).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <SectionBanner kind="schedule">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink flex items-center gap-2.5">
              <CalendarDays className="h-6 w-6 text-accent" />
              <span>
                {lang === 'vi' ? 'Quản lý lịch học tập trung' : 'Centralized Schedule Management'}
              </span>
            </h1>
            <p className="text-sm text-ink-secondary mt-1">
              {lang === 'vi'
                ? 'Giám sát toàn bộ các ca học 1-1 trên toàn hệ thống theo thời gian thực (GMT+7).'
                : 'Monitor all live 1-on-1 sessions across the center in real time (GMT+7).'}
            </p>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={fetchSessions}
            disabled={loading}
            className="gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'vi' ? 'Làm mới lịch học' : 'Refresh Sessions'}</span>
          </Button>
        </div>
      </SectionBanner>

      {/* KPI Cards */}
      <div className="professional-metrics metrics-4 grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <Panel className="p-4">
          <div className="text-xs font-semibold text-ink-secondary">
            {lang === 'vi' ? 'Tổng số buổi học' : 'Total Sessions'}
          </div>
          <div className="text-2xl font-extrabold text-ink mt-1.5">{sessions.length}</div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Toàn bộ ca học đã ghi nhận' : 'All recorded sessions'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            {lang === 'vi' ? 'Đã lên lịch & Sắp tới' : 'Scheduled & Upcoming'}
          </div>
          <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1.5">
            {scheduledCount + inProgressCount}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {inProgressCount > 0 ? (
              <span className="text-amber-500 font-bold animate-pulse">
                {inProgressCount} ca đang trong lớp
              </span>
            ) : lang === 'vi' ? (
              'Chờ giờ mở lớp T-10'
            ) : (
              'Waiting room T-10'
            )}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-semibold text-sky-600 dark:text-sky-400">
            {lang === 'vi' ? 'Đã hoàn thành' : 'Completed'}
          </div>
          <div className="text-2xl font-extrabold text-sky-600 dark:text-sky-400 mt-1.5">
            {completedCount}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Đã trừ ledger consume' : 'Ledger consumed'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
            {lang === 'vi' ? 'Huỷ hoặc Vắng mặt' : 'Cancelled / No-show'}
          </div>
          <div className="text-2xl font-extrabold text-rose-600 dark:text-rose-400 mt-1.5">
            {issueCount}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Cần hỗ trợ & kiểm tra' : 'Requires audit'}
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
                  ? 'Tìm theo tên giáo viên, học viên, tiêu đề ca học...'
                  : 'Search by teacher, student, session title...'
              }
              className="w-full h-9 pl-9 pr-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-xs font-medium text-ink focus:border-accent"
            >
              <option value="all">{lang === 'vi' ? 'Tất cả trạng thái' : 'All Statuses'}</option>
              <option value="scheduled">Đã lên lịch (Scheduled)</option>
              <option value="in_progress">Đang diễn ra (In Progress)</option>
              <option value="completed">Đã hoàn thành (Completed)</option>
              <option value="cancelled">Đã huỷ (Cancelled)</option>
              <option value="late_cancelled">Huỷ muộn (Late Cancel)</option>
              <option value="no_show_student">Học viên vắng (Student No-show)</option>
              <option value="no_show_teacher">Giáo viên vắng (Teacher No-show)</option>
            </select>
          </div>
        </div>
      </Panel>

      {/* Sessions Table */}
      <Panel className="overflow-hidden">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton rows={4} />
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="p-12 text-center text-ink-muted">
            <Calendar className="h-10 w-10 mx-auto text-ink-muted/50 mb-3" />
            <p className="font-semibold text-base text-ink">
              {lang === 'vi' ? 'Không tìm thấy ca học phù hợp' : 'No sessions found'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-subtle/70 border-b border-hairline text-xs font-semibold text-ink-secondary">
                <tr>
                  <th className="py-3 px-4">
                    {lang === 'vi' ? 'Thời gian (GMT+7)' : 'Time (GMT+7)'}
                  </th>
                  <th className="py-3 px-4">
                    {lang === 'vi' ? 'Nội dung ca học' : 'Session Content'}
                  </th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Giáo viên 1-1' : 'Teacher'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Học viên' : 'Student'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Trạng thái' : 'Status'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Thao tác' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {filteredSessions.map((ss) => {
                  const startTime = dayjs(ss.startAt).format('HH:mm - DD/MM/YYYY');
                  const statusInfo = STATUS_LABELS[ss.status] || { vi: ss.status, en: ss.status };
                  const isCancelable = ss.status === 'scheduled';

                  return (
                    <tr key={ss.id} className="hover:bg-subtle/50 transition-colors">
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-bold text-ink flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-accent" />
                          <span>{startTime}</span>
                        </div>
                        <div className="text-[11px] text-ink-muted mt-0.5">
                          {ss.durationMinutes} {lang === 'vi' ? 'phút' : 'mins'}
                          {ss.isTrial && (
                            <span className="ml-1.5 text-amber-600 dark:text-amber-400 font-semibold">
                              (Học thử)
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-bold text-ink text-sm">{ss.title}</div>
                        <div className="text-xs text-ink-muted font-mono mt-0.5">
                          Phòng: {ss.roomCode}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-ink">
                          {ss.teacherName || 'Giáo viên'}
                        </div>
                        <div className="text-[11px] text-ink-muted">{ss.teacherTimezone}</div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-ink">{ss.studentName || 'Học viên'}</div>
                        <div className="text-[11px] text-ink-muted">{ss.studentTimezone}</div>
                      </td>

                      <td className="py-3.5 px-4">
                        <Badge tone={STATUS_TONES[ss.status] || 'neutral'}>
                          {lang === 'vi' ? statusInfo.vi : statusInfo.en}
                        </Badge>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          <Link to={`/classroom/${ss.id}`}>
                            <Button variant="secondary" size="sm" className="gap-1">
                              <Video className="h-3.5 w-3.5 text-accent" />
                              <span>{lang === 'vi' ? 'Vào phòng' : 'Classroom'}</span>
                            </Button>
                          </Link>

                          {isCancelable && (
                            <>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setReassignSession(ss);
                                  const alt = teachers.find((t) => t.userId !== ss.teacherId);
                                  setSubstituteTeacherId(alt?.userId ?? '');
                                }}
                                className="gap-1"
                              >
                                <UserRoundCog className="h-3.5 w-3.5" />
                                <span>{lang === 'vi' ? 'Đổi GV dạy thay' : 'Substitute'}</span>
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => setCancelModalSession(ss)}
                                className="gap-1"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>{lang === 'vi' ? 'Huỷ ca' : 'Cancel'}</span>
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Substitute Teacher Modal */}
      {reassignSession && (
        <Modal
          open={Boolean(reassignSession)}
          onClose={() => setReassignSession(null)}
          title="Đổi giảng viên dạy thay (1 buổi)"
          subtitle={`${reassignSession.title} · ${dayjs(reassignSession.startAt).format('HH:mm DD/MM/YYYY')}`}
        >
          <div className="space-y-4">
            <p className="text-xs text-ink-secondary">
              Giảng viên hiện tại: <strong className="text-ink">{reassignSession.teacherName || 'Chưa rõ'}</strong>. Hệ thống tự kiểm tra trùng lịch của giảng viên dạy thay trước khi xác nhận.
            </p>
            <div>
              <label htmlFor="sub-teacher-select" className="block text-xs font-semibold text-ink mb-1">
                Chọn giảng viên dạy thay
              </label>
              <select
                id="sub-teacher-select"
                value={substituteTeacherId}
                onChange={(e) => setSubstituteTeacherId(e.target.value)}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
              >
                <option value="">— Chọn giảng viên —</option>
                {teachers
                  .filter((t) => t.userId !== reassignSession.teacherId)
                  .map((t) => (
                    <option key={t.userId} value={t.userId}>
                      {t.fullName} ({t.specialties.slice(0, 2).join(', ') || '1-1'})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label htmlFor="sub-teacher-reason" className="block text-xs font-semibold text-ink mb-1">
                Lý do đổi giảng viên
              </label>
              <input
                id="sub-teacher-reason"
                type="text"
                value={reassignReason}
                onChange={(e) => setReassignReason(e.target.value)}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setReassignSession(null)}>
                Đóng
              </Button>
              <Button
                variant="primary"
                disabled={reassigning || !substituteTeacherId}
                onClick={() => void handleReassignTeacher()}
              >
                {reassigning ? 'Đang chuyển...' : 'Xác nhận đổi GV dạy thay'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Cancel Session Modal */}
      {cancelModalSession && (
        <Modal
          open={Boolean(cancelModalSession)}
          onClose={() => setCancelModalSession(null)}
          title={lang === 'vi' ? 'Xác nhận huỷ ca học' : 'Confirm Session Cancellation'}
        >
          <div className="space-y-4">
            <p className="text-sm text-ink-secondary leading-relaxed">
              {lang === 'vi'
                ? `Bạn đang thực hiện quyền Admin để huỷ ca học "${cancelModalSession.title}" (${dayjs(cancelModalSession.startAt).format('HH:mm DD/MM/YYYY')}). Hệ thống sẽ xử lý hoàn/trừ buổi theo chính sách huỷ.`
                : 'Cancelling this session under admin privileges.'}
            </p>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                {lang === 'vi' ? 'Lý do huỷ buổi học' : 'Cancellation Reason'}
              </label>
              <textarea
                required
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full p-2.5 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setCancelModalSession(null)}>
                {lang === 'vi' ? 'Đóng' : 'Close'}
              </Button>
              <Button
                variant="danger"
                onClick={handleCancelSession}
                disabled={cancelling || !cancelReason.trim()}
              >
                {cancelling ? '...' : lang === 'vi' ? 'Xác nhận huỷ' : 'Confirm Cancel'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
