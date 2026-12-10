import {
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  Library,
  NotebookPen,
  RefreshCw,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJson, type ApiAdminDashboardDto } from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import {
  WorkspaceHeading,
  WorkspaceHero,
  WorkspaceMetric,
  WorkspaceEmpty,
} from '@/components/ui/Workspace';
import { DashboardDesk, DeskSection, DeskLink } from '@/components/ui/DashboardDesk';
import { useUIStore } from '@/stores/useUIStore';

export default function AdminDashboardPage() {
  const [dashboard, setDashboard] = useState<ApiAdminDashboardDto | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pushToast = useUIStore((state) => state.pushToast);
  const load = useCallback(async () => {
    const response = await apiJson<ApiAdminDashboardDto>('/api/v1/dashboards/admin');
    setError(response.ok ? '' : response.message);
    if (response.ok) setDashboard(response.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const payroll = async () => {
    setBusy(true);
    const now = new Date();
    const month = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const response = await apiJson<unknown[]>('/api/v1/payrolls/generate', {
      method: 'POST',
      body: JSON.stringify({ month }),
    });
    setBusy(false);
    pushToast({
      tone: response.ok ? 'success' : 'danger',
      title: response.ok ? 'Đã tổng hợp bảng công' : 'Chưa tổng hợp được bảng công',
      description: response.ok
        ? response.data.length + ' bảng lương trong tháng ' + month
        : response.message,
    });
  };
  const advance = async (id: string, status: string) => {
    const response = await apiJson('/api/v1/quality/alerts/' + id + '/advance', {
      method: 'POST',
      body: JSON.stringify({ status: status === 'open' ? 'ack' : 'resolved' }),
    });
    if (response.ok) await load();
    else
      pushToast({
        tone: 'danger',
        title: 'Chưa cập nhật được cảnh báo',
        description: response.message,
      });
  };
  const kpis = dashboard?.kpis;
  const alerts = dashboard?.alerts.filter((item) => item.status !== 'resolved') ?? [];
  const counts = [
    kpis?.pendingTeacherProfilesCount,
    kpis?.unassignedPlacementsCount,
    kpis?.pendingInvoicesCount,
  ];
  const pendingCount = counts.every((count) => typeof count === 'number')
    ? counts.reduce<number>((sum, count) => sum + count!, 0)
    : undefined;
  const nextTask = kpis?.pendingTeacherProfilesCount
    ? '/admin/teachers'
    : kpis?.unassignedPlacementsCount
      ? '/admin/placement'
      : kpis?.pendingInvoicesCount
        ? '/admin/enrollments'
        : '/admin/schedule';
  return (
    <div className="workspace-stack dashboard-page dashboard-editorial">
      <WorkspaceHeading
        title="Tổng quan quản trị"
        description="Điều phối hoạt động của trung tâm"
        action={
          <Button variant="ghost" onClick={() => void load()} aria-label="Tải lại số liệu">
            <RefreshCw size={17} />
            Cập nhật
          </Button>
        }
      />
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <DashboardDesk
        aside={
          <>
            <DeskSection
              title="Chất lượng cần theo dõi"
              icon={ShieldCheck}
              description="Cảnh báo được ghi nhận từ hoạt động giảng dạy."
              id="teaching-quality"
            >
              {!dashboard ? (
                !error && <LoadingSkeleton rows={2} />
              ) : !alerts.length ? (
                <WorkspaceEmpty title="Không có cảnh báo đang mở" icon={ShieldCheck} detail>
                  Các vấn đề về buổi học và đánh giá sẽ xuất hiện ở đây khi hệ thống ghi nhận.
                </WorkspaceEmpty>
              ) : (
                alerts.map((alert) => (
                  <article key={alert.id} className="desk-alert">
                    <strong>{alert.title}</strong>
                    <p>{alert.detail}</p>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void advance(alert.id, alert.status)}
                    >
                      {alert.status === 'open' ? 'Tiếp nhận' : 'Hoàn tất'}
                    </Button>
                  </article>
                ))
              )}
              <Link
                to="/admin/quality"
                className="inline-block text-xs font-medium text-accent-text hover:underline mt-2"
              >
                Mở không gian Chất lượng giảng dạy →
              </Link>
            </DeskSection>
            <DeskSection title="Điều hành trung tâm" icon={Settings}>
              <DeskLink
                to="/admin/courses"
                title="Khóa học & gói học"
                icon={Library}
                visual="vocabulary"
              >
                Nội dung đào tạo, số buổi và mức học phí.
              </DeskLink>
              <DeskLink to="/admin/students" title="Hồ sơ học viên" icon={Users} visual="people">
                Mục tiêu, năng lực và tình trạng học tập.
              </DeskLink>
              <DeskLink
                to="/admin/settings"
                title="Cài đặt hệ thống"
                icon={Settings}
                visual="settings"
              >
                Quy định đặt lịch, đánh giá và thanh toán.
              </DeskLink>
            </DeskSection>
            <DeskSection
              title="Bảng công giáo viên"
              icon={Users}
              description="Tổng hợp các buổi dạy đã ghi nhận trong tháng hiện tại."
            >
              <Button
                variant="secondary"
                disabled={!dashboard || busy}
                onClick={() => void payroll()}
              >
                {busy ? 'Đang tổng hợp…' : 'Tổng hợp bảng công tháng này'}
              </Button>
            </DeskSection>
          </>
        }
      >
        <WorkspaceHero
          eyebrow="HOẠT ĐỘNG ĐÀO TẠO"
          title="Điều phối việc học trong một nơi"
          icon={ClipboardCheck}
          description={
            pendingCount === undefined
              ? 'Theo dõi hồ sơ, lịch học và học phí từ các hoạt động đã được ghi nhận.'
              : pendingCount
                ? 'Có ' +
                  pendingCount +
                  ' yêu cầu đang chờ xử lý. Ưu tiên duyệt hồ sơ, phân công chấm bài và xác nhận học phí để học viên có thể tiếp tục học.'
                : 'Hiện không có yêu cầu đang chờ xử lý. Bạn có thể theo dõi lịch học, quản lý đội ngũ và rà soát hoạt động đào tạo bên dưới.'
          }
          action={
            <>
              <Link className="workspace-hero-button" to={nextTask}>
                {pendingCount ? 'Xử lý yêu cầu' : 'Xem lịch học'}
              </Link>
              <Link className="desk-secondary-action" to="/admin/teachers">
                Quản lý đội ngũ
              </Link>
            </>
          }
        />
        <div className="workspace-metrics desk-facts" aria-label="Số liệu hoạt động">
          <WorkspaceMetric
            label="Học viên hoạt động"
            value={kpis?.activeStudentsCount}
            icon={Users}
          />
          <WorkspaceMetric
            label="Giáo viên hoạt động"
            value={kpis?.activeTeachersCount}
            icon={GraduationCap}
          />
          <WorkspaceMetric
            label="Buổi học · 30 ngày"
            value={kpis?.completedSessions30d}
            icon={CalendarDays}
          />
          <WorkspaceMetric
            label="Học phí tháng này"
            value={kpis ? formatVND(kpis.monthlyRevenueVnd) : null}
            icon={Wallet}
          />
        </div>
        <DeskSection
          title="Yêu cầu cần xử lý"
          icon={ClipboardCheck}
          description="Các đầu việc ảnh hưởng trực tiếp đến việc đăng ký và học tập."
        >
          <DeskLink
            to="/admin/teachers"
            title="Duyệt hồ sơ giáo viên"
            icon={UserCheck}
            count={kpis?.pendingTeacherProfilesCount}
            visual="people"
          >
            Đối chiếu chuyên môn, chứng chỉ và lịch rảnh trước khi cho phép nhận lớp.
          </DeskLink>
          <DeskLink
            to="/admin/placement"
            title="Phân công chấm đầu vào"
            icon={NotebookPen}
            count={kpis?.unassignedPlacementsCount}
            visual="review"
          >
            Chọn giáo viên chấm bài để học viên nhận kết quả và lập lộ trình.
          </DeskLink>
          <DeskLink
            to="/admin/enrollments"
            title="Xác nhận học phí"
            icon={Wallet}
            count={kpis?.pendingInvoicesCount}
            visual="finance"
          >
            Đối chiếu khoản thanh toán với hóa đơn trước khi cộng buổi học.
          </DeskLink>
        </DeskSection>
        <DeskSection
          title="Hiệu quả vận hành & Chất lượng giảng dạy"
          icon={GraduationCap}
          description="Tỷ lệ chuyển đổi học thử, gia hạn gói, duy trì học đều và bảng theo dõi chất lượng giảng viên."
        >
          <div className="grid grid-cols-3 gap-3 py-2 border-y border-[var(--border)] text-sm">
            <div>
              <span className="block text-xs text-[var(--text-secondary)]">Chuyển đổi học thử</span>
              <strong className="text-base font-semibold text-[var(--text-primary)]">
                {dashboard?.analytics?.trialConversionRate !== null &&
                dashboard?.analytics?.trialConversionRate !== undefined
                  ? `${dashboard.analytics.trialConversionRate}%`
                  : '—'}
              </strong>
            </div>
            <div>
              <span className="block text-xs text-[var(--text-secondary)]">Tỷ lệ gia hạn gói</span>
              <strong className="text-base font-semibold text-[var(--text-primary)]">
                {dashboard?.analytics?.renewalRate !== null &&
                dashboard?.analytics?.renewalRate !== undefined
                  ? `${dashboard.analytics.renewalRate}%`
                  : '—'}
              </strong>
            </div>
            <div>
              <span className="block text-xs text-[var(--text-secondary)]">Duy trì học 30 ngày</span>
              <strong className="text-base font-semibold text-[var(--text-primary)]">
                {dashboard?.analytics?.activeRetentionRate !== null &&
                dashboard?.analytics?.activeRetentionRate !== undefined
                  ? `${dashboard.analytics.activeRetentionRate}%`
                  : '—'}
              </strong>
            </div>
          </div>

          {dashboard?.analytics?.teacherQualityRanking &&
            dashboard.analytics.teacherQualityRanking.length > 0 && (
              <div className="divide-y divide-[var(--border)] mt-2">
                {dashboard.analytics.teacherQualityRanking.slice(0, 6).map((t) => (
                  <div
                    key={t.teacherId}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <strong className="text-sm text-[var(--text-primary)]">{t.teacherName}</strong>
                      <span className="block text-[var(--text-secondary)]">
                        {t.completedSessions} buổi hoàn thành · Báo cáo đúng hạn:{' '}
                        {t.onTimeReportRate !== null ? `${t.onTimeReportRate}%` : '—'}
                      </span>
                    </div>
                    <div className="text-right font-mono">
                      <strong className="text-[var(--accent-text)]">
                        {t.ratingAvg !== null ? `${t.ratingAvg.toFixed(1)}/5 ★` : 'Chưa có đánh giá'}
                      </strong>
                      {t.noShowCount > 0 && (
                        <span className="block text-[var(--error)]">Vắng: {t.noShowCount}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
        </DeskSection>

        <DeskSection
          title="Theo dõi lịch học"
          icon={CalendarDays}
          description="Kiểm tra các buổi đã xếp lịch, lịch sử học và tình trạng từng buổi."
        >
          <div className="desk-operating-note">
            <CalendarDays size={24} strokeWidth={1.5} />
            <div>
              <h3>Lịch học toàn trung tâm</h3>
              <p>Xem theo giáo viên, học viên và trạng thái để chủ động điều phối lịch.</p>
            </div>
            <Link className="workspace-button" to="/admin/schedule">
              Mở lịch học
            </Link>
          </div>
        </DeskSection>
      </DashboardDesk>
    </div>
  );
}
