import { SectionBanner } from '@/components/ui/SectionBanner';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Calendar,
  Clock,
  Edit2,
  GraduationCap,
  MailPlus,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import { apiJson, ensureAdminSession, type ApiTeacherDto } from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';
import { TeacherQualityPanel } from '@/components/ui/TeacherQualityPanel';
import { TeacherApplicationPanel } from '@/components/continuity/TeacherApplicationPanel';
import { LoadingSkeleton } from '@/components/ui/States';

export default function AdminTeachersPage() {
  const { lang, pushToast } = useUIStore();
  const [teachers, setTeachers] = useState<ApiTeacherDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Invite modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [submittingInvite, setSubmittingInvite] = useState(false);

  // Edit / Details modal
  const [selectedTeacher, setSelectedTeacher] = useState<ApiTeacherDto | null>(null);
  const [editPayPerSession, setEditPayPerSession] = useState<number>(280000);
  const [editMaxStudents, setEditMaxStudents] = useState<number>(1);
  const [savingTeacher, setSavingTeacher] = useState(false);

  const fetchTeachers = useCallback(async () => {
    setLoading(true);
    await ensureAdminSession();
    const res = await apiJson<{ items: ApiTeacherDto[] }>('/api/v1/teachers');
    if (res.ok && res.data?.items) {
      setTeachers(res.data.items);
    } else {
      setTeachers([]);
      pushToast({
        tone: 'danger',
        title: 'Chưa tải được danh sách giáo viên',
        description: res.ok ? undefined : res.message,
      });
    }
    setLoading(false);
  }, [pushToast]);

  useEffect(() => {
    void fetchTeachers();
  }, [fetchTeachers]);

  const handleOpenEdit = (t: ApiTeacherDto) => {
    setSelectedTeacher(t);
    setEditPayPerSession(t.payPerSessionVnd ?? 280000);
    setEditMaxStudents(t.maxStudents ?? 1);
  };

  const handleSaveTeacher = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTeacher) return;
    setSavingTeacher(true);

    await ensureAdminSession();
    const response = await apiJson<ApiTeacherDto>(`/api/v1/teachers/${selectedTeacher.userId}`, {
      method: 'PUT',
      body: JSON.stringify({
        payPerSessionVnd: Number(editPayPerSession),
        maxStudents: Number(editMaxStudents),
      }),
    });

    if (!response.ok) {
      setSavingTeacher(false);
      pushToast({
        tone: 'danger',
        title: 'Chưa lưu được hồ sơ giáo viên',
        description: response.message,
      });
      return;
    }
    setTeachers((prev) =>
      prev.map((t) =>
        t.id === selectedTeacher.id
          ? {
              ...t,
              payPerSessionVnd: Number(editPayPerSession),
              maxStudents: Number(editMaxStudents),
            }
          : t,
      ),
    );

    setSavingTeacher(false);
    setSelectedTeacher(null);
    pushToast({
      tone: 'success',
      title: lang === 'vi' ? 'Đã cập nhật thông tin giáo viên' : 'Teacher updated successfully',
    });
  };

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.includes('@') || !inviteName.trim()) return;

    setSubmittingInvite(true);
    await ensureAdminSession();
    const response = await apiJson<{ user?: { email: string } }>('/api/v1/users/invite-teacher', {
      method: 'POST',
      body: JSON.stringify({
        email: inviteEmail.trim(),
        fullName: inviteName.trim(),
      }),
    });
    setSubmittingInvite(false);
    if (!response.ok) {
      pushToast({ tone: 'danger', title: 'Chưa tạo được lời mời', description: response.message });
      return;
    }

    pushToast({
      tone: 'success',
      title: lang === 'vi' ? 'Đã tạo lời mời giáo viên' : 'Teacher invitation created',
      description:
        lang === 'vi'
          ? `Tài khoản được mời: ${inviteEmail.trim()} · Lời mời có hiệu lực trong 72 giờ.`
          : `Invited account: ${inviteEmail.trim()}`,
    });
    setInviteOpen(false);
    setInviteEmail('');
    setInviteName('');
  };

  const filteredTeachers = teachers.filter((t) => {
    const q = searchQuery.toLowerCase().trim();
    return (
      !q ||
      t.fullName.toLowerCase().includes(q) ||
      t.specialties.some((s) => s.toLowerCase().includes(q)) ||
      (t.certifications?.some((c) => c.toLowerCase().includes(q)) ?? false)
    );
  });

  const reviews = teachers.reduce((sum, teacher) => sum + teacher.reviewsCount, 0);
  const avgRating =
    reviews > 0
      ? (
          teachers.reduce((sum, teacher) => sum + teacher.ratingAvg * teacher.reviewsCount, 0) /
          reviews
        ).toFixed(2)
      : 'Chưa có đánh giá';

  return (
    <div className="space-y-6">
      {/* Header */}
      <SectionBanner kind="team">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink flex items-center gap-2.5">
              <GraduationCap className="h-6 w-6 text-accent" />
              <span>{lang === 'vi' ? 'Quản lý đội ngũ giáo viên' : 'Teachers Management'}</span>
            </h1>
            <p className="text-sm text-ink-secondary mt-1">
              {lang === 'vi'
                ? 'Quản lý danh sách giảng viên 1-1, mức thù lao/buổi, chuyên môn, lịch rảnh và gửi thư mời.'
                : 'Manage 1-on-1 teachers, pay rates, specialties, weekly availability and send invites.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={fetchTeachers}
              disabled={loading}
              className="gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'vi' ? 'Làm mới' : 'Refresh'}</span>
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={() => setInviteOpen(true)}
              className="gap-1.5"
            >
              <MailPlus className="h-3.5 w-3.5" />
              <span>{lang === 'vi' ? 'Mời giáo viên mới' : 'Invite Teacher'}</span>
            </Button>
          </div>
        </div>
      </SectionBanner>
      <TeacherApplicationPanel />
      <TeacherQualityPanel />

      {/* KPI Cards */}
      <div className="professional-metrics metrics-4 grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <Panel className="p-4">
          <div className="text-xs font-semibold text-ink-secondary">
            {lang === 'vi' ? 'Tổng số giáo viên' : 'Total Teachers'}
          </div>
          <div className="text-2xl font-extrabold text-ink mt-1.5">{teachers.length}</div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Đã duyệt hồ sơ sư phạm' : 'Certified coaches'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            {lang === 'vi' ? 'Sẵn sàng nhận học viên' : 'Available for Pairing'}
          </div>
          <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1.5">
            {teachers.filter((t) => t.isAvailableForPairing).length}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Theo số học viên có thể nhận' : 'Under max capacity'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
            {lang === 'vi' ? 'Đánh giá trung bình' : 'Average Rating'}
          </div>
          <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1.5 flex items-center gap-1.5">
            <span>{avgRating}</span>
            <Star className="h-5 w-5 fill-amber-400 text-amber-400 inline" />
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Phản hồi sau buổi học' : 'Post-session reviews'}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="text-xs font-semibold text-purple-600 dark:text-purple-400">
            {lang === 'vi' ? 'Thù lao trung bình/buổi' : 'Average Pay / Session'}
          </div>
          <div className="text-xl font-extrabold text-purple-600 dark:text-purple-400 mt-1.5">
            {formatVND(
              teachers.length > 0
                ? Math.round(
                    teachers.reduce((acc, t) => acc + (t.payPerSessionVnd ?? 0), 0) /
                      teachers.length,
                  )
                : 0,
            )}
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {lang === 'vi' ? 'Theo chính sách thù lao' : 'Per session rate'}
          </div>
        </Panel>
      </div>

      {/* Search Bar */}
      <Panel className="p-4">
        <div className="relative">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              lang === 'vi'
                ? 'Tìm theo tên giáo viên, chuyên môn, chứng chỉ...'
                : 'Search by teacher name, specialty, certifications...'
            }
            className="w-full h-9 pl-9 pr-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
          />
        </div>
      </Panel>

      {/* Teachers Table */}
      <Panel className="overflow-hidden">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton rows={4} />
          </div>
        ) : filteredTeachers.length === 0 ? (
          <div className="p-12 text-center text-ink-muted">
            <GraduationCap className="h-10 w-10 mx-auto text-ink-muted/50 mb-3" />
            <p className="font-semibold text-base text-ink">
              {lang === 'vi' ? 'Không tìm thấy giáo viên phù hợp' : 'No teachers found'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-subtle/70 border-b border-hairline text-xs font-semibold text-ink-secondary">
                <tr>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Giáo viên' : 'Teacher'}</th>
                  <th className="py-3 px-4">
                    {lang === 'vi' ? 'Chuyên môn & Chứng chỉ' : 'Specialties & Certs'}
                  </th>
                  <th className="py-3 px-4">
                    {lang === 'vi' ? 'Thù lao / buổi' : 'Pay / Session'}
                  </th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Tải học viên' : 'Student Load'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Đánh giá' : 'Rating'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Thao tác' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {filteredTeachers.map((tc) => {
                  const initial = tc.fullName.trim().charAt(0).toUpperCase() || 'T';

                  return (
                    <tr key={tc.id} className="hover:bg-subtle/50 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 font-bold flex items-center justify-center shrink-0">
                            {initial}
                          </div>
                          <div>
                            <div className="font-bold text-ink">{tc.fullName}</div>
                            <div className="text-xs text-ink-muted flex items-center gap-1.5 mt-0.5">
                              <Clock className="h-3 w-3" />
                              <span>{tc.timezone}</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {tc.specialties.map((sp) => (
                            <span
                              key={sp}
                              className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-subtle text-ink-secondary border border-hairline uppercase"
                            >
                              {sp}
                            </span>
                          ))}
                        </div>
                        {Boolean(tc.certifications && tc.certifications.length > 0) && (
                          <div className="text-[11px] text-ink-muted mt-1 truncate max-w-xs">
                            {tc.certifications?.join(' · ')}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <span className="font-bold text-ink text-sm">
                          {formatVND(tc.payPerSessionVnd ?? 0)}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-ink">
                            {tc.activeStudentsCount ?? 0} / {tc.maxStudents ?? 1}
                          </span>
                          {tc.isAvailableForPairing ? (
                            <Badge tone="confirmed">Sẵn sàng</Badge>
                          ) : (
                            <Badge tone="alert">Đầy tải</Badge>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                          <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                          <span>
                            {tc.reviewsCount > 0 ? tc.ratingAvg.toFixed(1) : 'Chưa có đánh giá'}
                          </span>
                          <span className="text-xs text-ink-muted font-normal">
                            ({tc.reviewsCount} đánh giá)
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleOpenEdit(tc)}
                          className="gap-1.5"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                          <span>{lang === 'vi' ? 'Cài đặt thù lao' : 'Settings'}</span>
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

      {/* Edit Teacher Settings Modal */}
      {selectedTeacher && (
        <Modal
          open={Boolean(selectedTeacher)}
          onClose={() => setSelectedTeacher(null)}
          title={
            lang === 'vi'
              ? `Cài đặt giáo viên: ${selectedTeacher.fullName}`
              : `Teacher Settings: ${selectedTeacher.fullName}`
          }
        >
          <form onSubmit={handleSaveTeacher} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-ink mb-1.5">
                {lang === 'vi' ? 'Mức thù lao / buổi dạy (VND)' : 'Pay Per Session (VND)'}
              </label>
              <input
                type="number"
                step="10000"
                min="0"
                max="5000000"
                required
                value={editPayPerSession}
                onChange={(e) => setEditPayPerSession(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
              />
              <p className="text-[11px] text-ink-muted mt-1">
                {lang === 'vi'
                  ? `Tương đương: ${formatVND(editPayPerSession)}/buổi khi tính bảng lương tự động.`
                  : `Formatted: ${formatVND(editPayPerSession)}`}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1.5">
                {lang === 'vi'
                  ? 'Số học viên tối đa kèm cùng lúc (1-1)'
                  : 'Max Concurrent Students'}
              </label>
              <input
                type="number"
                min="1"
                max="20"
                required
                value={editMaxStudents}
                onChange={(e) => setEditMaxStudents(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
              />
              <p className="text-[11px] text-ink-muted mt-1">
                {lang === 'vi'
                  ? 'Theo triết lý độc quyền 1 kèm 1, giáo viên chỉ nhận tối đa số lượng này.'
                  : '1-on-1 capacity limit'}
              </p>
            </div>

            {/* Weekly Availability Summary */}
            <div className="p-3 rounded-xl bg-subtle/70 border border-hairline">
              <div className="text-xs font-bold text-ink mb-1.5 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-accent" />
                <span>
                  {lang === 'vi' ? 'Lịch rảnh hàng tuần đã đăng ký' : 'Weekly Availability'}
                </span>
              </div>
              {selectedTeacher.weeklyAvailability &&
              selectedTeacher.weeklyAvailability.length > 0 ? (
                <div className="grid grid-cols-2 gap-1.5 text-xs text-ink-secondary">
                  {selectedTeacher.weeklyAvailability.map((sl, idx) => (
                    <div key={idx} className="p-1.5 rounded bg-surface border border-hairline/60">
                      Thứ {sl.dayOfWeek === 1 ? '2' : sl.dayOfWeek === 7 ? 'CN' : sl.dayOfWeek}:{' '}
                      <span className="font-semibold text-ink">
                        {sl.startTime} - {sl.endTime}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-ink-muted">Chưa đăng ký khung giờ cố định.</div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setSelectedTeacher(null)}>
                {lang === 'vi' ? 'Huỷ' : 'Cancel'}
              </Button>
              <Button type="submit" variant="primary" disabled={savingTeacher}>
                {savingTeacher ? '...' : lang === 'vi' ? 'Lưu thay đổi' : 'Save Changes'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Invite Teacher Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title={lang === 'vi' ? 'Mời giáo viên mới tham gia trung tâm' : 'Invite New Teacher'}
      >
        <form onSubmit={handleInvite} className="space-y-4">
          <p className="text-xs text-ink-secondary leading-relaxed">
            {lang === 'vi'
              ? 'Hệ thống sẽ gửi email chứa liên kết thiết lập tài khoản có thời hạn 72 giờ theo quy chuẩn Module M1.'
              : 'An invitation email valid for 72 hours will be sent.'}
          </p>

          <div>
            <label className="block text-xs font-semibold text-ink mb-1">
              {lang === 'vi' ? 'Họ và tên giáo viên' : 'Full Name'}
            </label>
            <input
              type="text"
              required
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="VD: Coach Daniel Miller"
              className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink mb-1">
              {lang === 'vi' ? 'Email nhận thư mời' : 'Email Address'}
            </label>
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="teacher@example.com"
              className="w-full h-10 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink focus:border-accent"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              {lang === 'vi' ? 'Huỷ' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" disabled={submittingInvite}>
              {submittingInvite ? '...' : lang === 'vi' ? 'Gửi lời mời' : 'Send Invite'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
