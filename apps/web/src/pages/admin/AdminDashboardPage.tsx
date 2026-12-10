import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { apiJson, type ApiAdminDashboardDto, type ApiQualityAlertDto } from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { usePortalRefresh } from '@/hooks/usePortalRefresh';
import { WorkspaceHero, WorkspaceEmpty, WorkspaceSessions } from '@/components/ui/Workspace';
import { DashboardDesk, DeskSection, DeskLink } from '@/components/ui/DashboardDesk';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { useUIStore } from '@/stores/useUIStore';
import { AdminPage, AdminMetrics, adminDate } from '@/components/admin/AdminWorkspace';

function ActivityChart({ periods }: { periods: ApiAdminDashboardDto['weeklyThroughput'] }) {
  const max = Math.max(1, ...periods.map((period) => period.sessions));
  const total = periods.reduce((sum, period) => sum + period.sessions, 0);
  return (
    <figure className="admin-activity-chart">
      <figcaption>
        <div className="admin-chart-summary">
          <strong>{total}</strong>
          <span>buổi đã kết thúc</span>
        </div>
        <span className="admin-chart-period">30 ngày gần nhất</span>
      </figcaption>
      <div
        className="admin-chart-plot"
        role="img"
        aria-label={periods
          .map((period) => period.week + ': ' + period.sessions + ' buổi đã kết thúc')
          .join('; ')}
      >
        <div className="admin-chart-grid" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        {periods.map((period, index) => (
          <div className="admin-chart-column" key={period.week}>
            <span className="admin-chart-value">{period.sessions}</span>
            <div className="admin-chart-track">
              <div
                className={'admin-chart-bar' + (period.sessions ? '' : ' is-zero')}
                style={{
                  height: (period.sessions / max) * 100 + '%',
                  animationDelay: index * 65 + 'ms',
                }}
              >
                <span />
              </div>
            </div>
            <span className="admin-chart-label">{period.week}</span>
          </div>
        ))}
      </div>
      <p className="admin-chart-caption">
        <span /> Phân bố buổi học theo thứ tự thời gian.
      </p>
    </figure>
  );
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<ApiAdminDashboardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ApiQualityAlertDto | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const pushToast = useUIStore((state) => state.pushToast);
  const load = useCallback(async () => {
    setLoading(true);
    const response = await apiJson<ApiAdminDashboardDto>('/api/v1/dashboards/admin');
    if (response.ok) {
      setData(response.data);
      setError('');
    } else setError(response.message);
    setLoading(false);
  }, []);
  usePortalRefresh(load);
  const advance = async () => {
    if (!selected || busy || (selected.status === 'ack' && note.trim().length < 3)) return;
    setBusy(true);
    const response = await apiJson('/api/v1/quality/alerts/' + selected.id + '/advance', {
      method: 'POST',
      body: JSON.stringify({
        status: selected.status === 'open' ? 'ack' : 'resolved',
        resolutionNote: note.trim() || undefined,
      }),
    });
    setBusy(false);
    if (response.ok) {
      setSelected(null);
      pushToast({ tone: 'success', title: 'Đã cập nhật việc theo dõi' });
      await load();
    } else
      pushToast({ tone: 'danger', title: 'Chưa cập nhật được', description: response.message });
  };
  const k = data?.kpis;
  const tasks = [
    {
      title: 'Hồ sơ giáo viên',
      description: 'Kiểm tra chuyên môn và phê duyệt hồ sơ giảng dạy.',
      count: k?.pendingTeacherProfilesCount,
      to: '/admin/teachers?tab=reviews',
      icon: GraduationCap,
      visual: 'people' as const,
    },
    {
      title: 'Bài kiểm tra chờ phân công',
      description: 'Phân công giáo viên đánh giá năng lực và chuẩn bị lộ trình.',
      count: k?.unassignedPlacementsCount,
      to: '/admin/placement',
      icon: ClipboardCheck,
      visual: 'review' as const,
    },
    {
      title: 'Chứng từ học phí cần đối soát',
      description: 'Đối chiếu khoản thu để kích hoạt gói học đúng quyền lợi.',
      count: k?.pendingPaymentProofCount,
      to: '/admin/enrollments?tab=review',
      icon: Wallet,
      visual: 'finance' as const,
    },
  ];
  const queueKnown = !!data && tasks.every((task) => task.count !== undefined);
  const queueTotal = queueKnown ? tasks.reduce((sum, task) => sum + (task.count ?? 0), 0) : null;
  const nextTask = tasks.find((task) => (task.count ?? 0) > 0);
  const qualityNeedsAttention = !nextTask && (k?.openAlertsCount ?? 0) > 0;
  const heroTitle = nextTask
    ? 'Có ' + queueTotal + ' yêu cầu đang chờ xử lý'
    : qualityNeedsAttention
      ? 'Theo dõi chất lượng từng buổi học'
      : 'Kết nối việc học, điều phối lớp dạy';
  return (
    <AdminPage
      title="Tổng quan điều hành"
      description="Không gian quản trị đào tạo"
      actions={
        <Button variant="secondary" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={15} />
          {loading ? 'Đang cập nhật…' : 'Cập nhật'}
        </Button>
      }
    >
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <DashboardDesk
        aside={
          <>
            <DeskSection
              title="Lịch hôm nay"
              icon={CalendarDays}
              description="Theo dõi học viên, giáo viên và giờ học đã xếp."
              action={
                <span className="admin-agenda-total">{k?.todaySessionsCount ?? '—'} buổi</span>
              }
            >
              {!data ? (
                <LoadingSkeleton rows={2} />
              ) : data.todaySessions?.length ? (
                <WorkspaceSessions sessions={data.todaySessions.slice(0, 5)} role="admin" />
              ) : (
                <WorkspaceEmpty title="Hôm nay chưa có lịch học" icon={CalendarDays} detail>
                  Các buổi đã xếp sẽ xuất hiện tại đây.
                </WorkspaceEmpty>
              )}
              <Link className="desk-text-link" to="/admin/schedule">
                Xem lịch toàn trung tâm →
              </Link>
            </DeskSection>
            <DeskSection title="Học phí cần theo dõi" icon={Wallet}>
              <dl className="desk-profile-facts">
                <div>
                  <dt>Chờ thanh toán</dt>
                  <dd>{k?.pendingInvoicesCount ?? '—'} hóa đơn</dd>
                </div>
                <div>
                  <dt>Chờ đối soát chứng từ</dt>
                  <dd>{k?.pendingPaymentProofCount ?? '—'} hóa đơn</dd>
                </div>
              </dl>
              <Link className="desk-text-link" to="/admin/enrollments?tab=review">
                Xem đối soát học phí
              </Link>
            </DeskSection>
            <DeskSection title="Điều phối đào tạo" icon={BookOpen}>
              <DeskLink
                to="/admin/courses"
                title="Khóa học & giáo trình"
                icon={BookOpen}
                visual="review"
              >
                Quản lý nội dung và gói học.
              </DeskLink>
              <DeskLink
                to="/admin/enrollments?tab=teachers"
                title="Giáo viên phụ trách"
                icon={Users}
                visual="people"
              >
                Điều phối người dạy theo gói học.
              </DeskLink>
              <DeskLink
                to="/admin/students"
                title="Hồ sơ & năng lực"
                icon={GraduationCap}
                visual="results"
              >
                Tra cứu tiến bộ của học viên.
              </DeskLink>
            </DeskSection>
          </>
        }
      >
        <WorkspaceHero
          eyebrow="QUẢN LÝ ĐÀO TẠO 1 KÈM 1"
          title={heroTitle}
          icon={GraduationCap}
          tone="teal"
          description={
            nextTask
              ? nextTask.description + ' Hoàn tất xử lý để giáo viên và học viên tiếp tục kế hoạch.'
              : qualityNeedsAttention
                ? 'Có ' +
                  k?.openAlertsCount +
                  ' vấn đề cần tiếp nhận. Theo dõi đến khi được giải quyết để mỗi buổi học diễn ra đúng kế hoạch.'
                : 'Theo dõi lịch học, xét duyệt hồ sơ và phối hợp cùng giáo viên để hỗ trợ từng lộ trình cá nhân.'
          }
          action={
            <>
              {qualityNeedsAttention ? (
                <a className="workspace-hero-button" href="#admin-quality">
                  Xem việc cần theo dõi
                </a>
              ) : (
                <Link className="workspace-hero-button" to={nextTask?.to ?? '/admin/schedule'}>
                  {nextTask ? 'Xử lý yêu cầu' : 'Xem lịch học'}
                </Link>
              )}
              <Link className="desk-secondary-action" to="/admin/students">
                Xem học viên
              </Link>
            </>
          }
        />
        <AdminMetrics
          items={[
            {
              label: 'Học viên hoạt động',
              value: k?.activeStudentsCount,
              icon: <Users size={16} />,
            },
            {
              label: 'Giáo viên hoạt động',
              value: k?.activeTeachersCount,
              icon: <GraduationCap size={16} />,
            },
            {
              label: 'Lịch học hôm nay',
              value: k?.todaySessionsCount,
              icon: <CalendarDays size={16} />,
            },
            {
              label: 'Thực thu ròng tháng này',
              value: k ? formatVND(k.monthlyRevenueVnd) : null,
              icon: <Wallet size={16} />,
              detail: k?.monthlyRefundedVnd
                ? 'Đã trừ ' + formatVND(k.monthlyRefundedVnd) + ' hoàn trong tháng'
                : 'Khoản đã thu trừ khoản đã hoàn',
            },
          ]}
        />
        <DeskSection
          title="Việc cần xử lý"
          icon={ClipboardCheck}
          description="Hồ sơ, bài đánh giá và học phí đang chờ bạn xử lý."
        >
          {loading && !data ? (
            <LoadingSkeleton rows={3} />
          ) : (
            tasks.map((task) => (
              <DeskLink
                key={task.title}
                title={task.title}
                to={task.to}
                icon={task.icon}
                visual={task.visual}
                count={task.count}
              >
                {task.description}
              </DeskLink>
            ))
          )}
        </DeskSection>
        <DeskSection
          title="Hoạt động giảng dạy"
          icon={BarChart3}
          description="Buổi học đã kết thúc, được ghi nhận trong 30 ngày gần nhất."
        >
          {data ? <ActivityChart periods={data.weeklyThroughput} /> : <LoadingSkeleton rows={3} />}
        </DeskSection>
        <DeskSection
          title="Theo dõi chất lượng"
          icon={ShieldCheck}
          id="admin-quality"
          description="Tiếp nhận và ghi lại kết quả xử lý những vấn đề trong quá trình học."
          action={
            <div className="admin-actions">
              <Badge tone={k?.openAlertsCount ? 'alert' : 'completed'}>
                {k?.openAlertsCount ?? '—'} việc đang mở
              </Badge>
              <Link to="/admin/quality">Xem tất cả</Link>
            </div>
          }
        >
          {data?.analytics && (
            <div className="admin-operating-analytics">
              <dl>
                {[
                  ['Chuyển đổi học thử', data.analytics.trialConversionRate],
                  ['Tỷ lệ gia hạn gói', data.analytics.renewalRate],
                  ['Duy trì học 30 ngày', data.analytics.activeRetentionRate],
                ].map(([label, value]) => (
                  <div key={String(label)}>
                    <dt>{label}</dt>
                    <dd>{value == null ? 'Chưa đủ dữ liệu' : value + '%'}</dd>
                  </div>
                ))}
              </dl>
              {!!data.analytics.teacherQualityRanking.length && (
                <details>
                  <summary className="admin-link">Chỉ số giảng dạy theo giáo viên</summary>
                  <div className="admin-table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Giáo viên</th>
                          <th>Buổi hoàn thành</th>
                          <th>Báo cáo đúng hạn</th>
                          <th>Phản hồi</th>
                          <th>Buổi vắng</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.analytics.teacherQualityRanking.map((teacher) => (
                          <tr key={teacher.teacherId}>
                            <td>{teacher.teacherName}</td>
                            <td>{teacher.completedSessions}</td>
                            <td>
                              {teacher.onTimeReportRate == null
                                ? 'Chưa đủ dữ liệu'
                                : teacher.onTimeReportRate + '%'}
                            </td>
                            <td>
                              {teacher.ratingAvg == null
                                ? 'Chưa có đánh giá'
                                : teacher.ratingAvg.toFixed(1) + '/5'}
                            </td>
                            <td>{teacher.noShowCount}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>
          )}
          {!data ? (
            <LoadingSkeleton rows={2} />
          ) : !data.alerts.length ? (
            <WorkspaceEmpty title="Không có vấn đề đang mở" icon={ShieldCheck} detail>
              Các vấn đề về buổi học và phản hồi được theo dõi tại đây.
            </WorkspaceEmpty>
          ) : (
            data.alerts.map((alert) => (
              <article className="admin-inline-alert" key={alert.id}>
                <span className={'admin-alert-marker is-' + alert.severity} aria-hidden="true" />
                <div className="admin-alert-content">
                  <div className="admin-actions">
                    <strong>{alert.title}</strong>
                    <Badge tone={alert.status === 'open' ? 'alert' : 'proposed'}>
                      {alert.status === 'open' ? 'Chưa tiếp nhận' : 'Đang xử lý'}
                    </Badge>
                  </div>
                  <p>{alert.detail}</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setSelected(alert);
                    setNote('');
                  }}
                >
                  {alert.status === 'open' ? 'Tiếp nhận' : 'Ghi nhận kết quả xử lý'}
                </Button>
              </article>
            ))
          )}
        </DeskSection>
        {data?.capturedAt && (
          <p className="admin-captured-at">Cập nhật {adminDate(data.capturedAt)} · Giờ Việt Nam</p>
        )}
      </DashboardDesk>
      <Modal
        open={Boolean(selected)}
        onClose={() => {
          if (!busy) setSelected(null);
        }}
        title={selected?.status === 'open' ? 'Tiếp nhận vấn đề' : 'Hoàn tất xử lý'}
      >
        <form
          className="admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            void advance();
          }}
        >
          <p className="admin-review-copy">{selected?.title}</p>
          <label>
            {selected?.status === 'ack' ? 'Kết quả xử lý' : 'Ghi chú tiếp nhận'}
            <textarea
              required={selected?.status === 'ack'}
              minLength={selected?.status === 'ack' ? 3 : undefined}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="admin-dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setSelected(null)}>
              Để sau
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang lưu…' : 'Xác nhận'}
            </Button>
          </div>
        </form>
      </Modal>
    </AdminPage>
  );
}
