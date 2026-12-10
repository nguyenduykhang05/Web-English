import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ClipboardCheck,
  GraduationCap,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { apiJson, type ApiAdminDashboardDto, type ApiQualityAlertDto } from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { useUIStore } from '@/stores/useUIStore';
import {
  AdminPage,
  AdminMetrics,
  AdminSection,
  AdminEmpty,
  SESSION_NAMES,
  adminDate,
} from '@/components/admin/AdminWorkspace';

function ActivityChart({ periods }: { periods: ApiAdminDashboardDto['weeklyThroughput'] }) {
  const max = Math.max(1, ...periods.map((period) => period.sessions));
  const total = periods.reduce((sum, period) => sum + period.sessions, 0);
  return (
    <figure className="admin-activity-chart">
      <figcaption>
        <div>
          <span className="admin-overline">Nhịp học tập</span>
          <h2>Hoạt động giảng dạy</h2>
        </div>
        <span className="admin-chart-period">30 ngày gần nhất</span>
      </figcaption>
      <div className="admin-chart-summary">
        <strong>{total}</strong>
        <span>buổi đã kết thúc</span>
      </div>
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
        <span /> Phân bố buổi học trong kỳ, theo thứ tự thời gian.
      </p>
    </figure>
  );
}

function StudyArtwork() {
  return (
    <svg className="admin-study-art" viewBox="0 0 240 210" fill="none" aria-hidden="true">
      <ellipse cx="132" cy="184" rx="91" ry="12" className="admin-study-shadow" />
      <g className="admin-study-pages" transform="rotate(-9 129 100)">
        <path d="m40 67 80-22 83 23v102l-83-23-80 22V67Z" className="admin-study-cover" />
        <path d="m48 57 72-21 75 22v101l-75-21-72 21V57Z" className="admin-study-paper" />
        <path
          d="M120 36v102M60 71l45-13M60 84l45-13M60 97l45-13M60 123l27-8M135 60l45 13M135 74l45 13M135 88l26 8"
          className="admin-study-lines"
        />
        <path d="m146 116 10 11 19-24" className="admin-study-tick" />
      </g>
      <g transform="rotate(10 184 63)" className="admin-study-calendar">
        <rect x="155" y="26" width="58" height="66" rx="7" className="admin-study-paper" />
        <path d="M156 44h56M170 19v15M197 19v15" className="admin-study-lines" />
        <path d="m173 64 8 8 15-17" className="admin-study-tick" />
      </g>
      <path d="M28 36v10m-5-5h10M212 137v10m-5-5h10" className="admin-study-ornament" />
      <circle cx="30" cy="121" r="4" className="admin-study-ornament" />
    </svg>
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
  useEffect(() => {
    void load();
  }, [load]);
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
      description: 'Kiểm tra chuyên môn và phê duyệt hồ sơ.',
      count: k?.pendingTeacherProfilesCount,
      to: '/admin/teachers?tab=reviews',
      icon: UserCheck,
    },
    {
      title: 'Bài đầu vào chờ phân công',
      description: 'Phân công giáo viên đánh giá năng lực.',
      count: k?.unassignedPlacementsCount,
      to: '/admin/placement',
      icon: ClipboardCheck,
    },
    {
      title: 'Chứng từ học phí cần đối soát',
      description: 'Đối chiếu khoản thu và kích hoạt gói học.',
      count: k?.pendingPaymentProofCount,
      to: '/admin/enrollments?tab=review',
      icon: Wallet,
    },
  ];
  const queueKnown = !!data && tasks.every((task) => task.count !== undefined);
  const queueTotal = queueKnown ? tasks.reduce((sum, task) => sum + (task.count ?? 0), 0) : null;
  const nextTask = tasks.find((task) => (task.count ?? 0) > 0);
  return (
    <AdminPage
      title="Tổng quan điều hành"
      description="Một góc nhìn rõ ràng về học viên, lớp học và hoạt động của trung tâm."
      actions={
        <Button variant="secondary" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={15} className={loading ? 'admin-refreshing' : ''} />
          {loading ? 'Đang cập nhật…' : 'Cập nhật'}
        </Button>
      }
    >
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <AdminSection className="admin-overview-desk">
        <div className="admin-overview-top">
          <section className="admin-focus">
            <div className="admin-focus-copy">
              <span className="admin-focus-label">
                <span /> Bàn điều hành
              </span>
              <h2>
                {queueTotal === 0 ? 'Hàng chờ đã được xử lý.' : 'Những việc cần bạn hôm nay.'}
              </h2>
              <div className="admin-focus-number">
                <strong>{queueTotal ?? '—'}</strong>
                <span>
                  yêu cầu
                  <br />
                  đang chờ xử lý
                </span>
              </div>
              <Link to={nextTask?.to ?? '/admin/schedule'} className="admin-focus-action">
                {nextTask ? 'Xử lý yêu cầu' : 'Xem lịch học'}
                <ArrowRight size={17} />
              </Link>
            </div>
            <StudyArtwork />
            <span className="admin-focus-footnote">Học tập cá nhân hóa · Giảng dạy 1 kèm 1</span>
          </section>
          {data ? (
            <ActivityChart periods={data.weeklyThroughput} />
          ) : (
            <div className="admin-body">
              <LoadingSkeleton rows={3} />
            </div>
          )}
        </div>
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
              icon: <GraduationCap size={17} />,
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
                : 'Khoản đã thu trừ khoản đã hoàn trong tháng',
            },
          ]}
        />
        <div className="admin-overview-lower">
          <div className="admin-main">
            <header className="admin-section-heading">
              <div>
                <h2>Việc cần xử lý</h2>
                <p>Xét duyệt, phân công và đối soát tại một nơi.</p>
              </div>
              <span className="admin-section-index">01 — 03</span>
            </header>
            {loading && !data ? (
              <div className="admin-body">
                <LoadingSkeleton rows={3} />
              </div>
            ) : (
              tasks.map((task) => (
                <Link
                  className={'admin-task' + ((task.count ?? 0) > 0 ? ' has-pending' : '')}
                  to={task.to}
                  key={task.title}
                >
                  <span className="admin-task-icon">
                    <task.icon size={21} strokeWidth={1.7} />
                  </span>
                  <div>
                    <strong>{task.title}</strong>
                    <p>{task.description}</p>
                  </div>
                  <b>{task.count ?? '—'}</b>
                  <ArrowUpRight className="admin-task-arrow" size={18} />
                </Link>
              ))
            )}
            <div className="admin-queue-footnote">
              <Wallet size={14} />
              <span>{k?.pendingInvoicesCount ?? '—'} hóa đơn đang chờ thanh toán</span>
              <Link to="/admin/enrollments?tab=waiting">
                Xem hóa đơn
                <ArrowRight size={13} />
              </Link>
            </div>
          </div>
          <aside className="admin-daily-agenda">
            <header>
              <div>
                <span className="admin-overline">Theo dõi lớp học</span>
                <h2>Lịch hôm nay</h2>
              </div>
              <span className="admin-agenda-count">
                {k?.todaySessionsCount ?? '—'}
                <small>buổi</small>
              </span>
            </header>
            {!data ? (
              <LoadingSkeleton rows={2} />
            ) : !data.todaySessions?.length ? (
              <AdminEmpty
                title="Hôm nay chưa có lịch học"
                description="Bạn có thể xem các buổi sắp tới trong lịch toàn trung tâm."
              />
            ) : (
              <div className="admin-agenda-list">
                {data.todaySessions.map((session) => (
                  <Link
                    to="/admin/schedule?tab=today"
                    className="admin-agenda-item"
                    key={session.id}
                  >
                    <time dateTime={session.startAt}>
                      {new Intl.DateTimeFormat('vi-VN', {
                        timeZone: 'Asia/Ho_Chi_Minh',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(session.startAt))}
                    </time>
                    <div>
                      <strong>{session.studentName || 'Học viên'}</strong>
                      <p>{session.teacherName || 'Giáo viên'}</p>
                      <span className={'admin-agenda-status is-' + session.status}>
                        {session.status === 'completed' && <Check size={11} />}
                        {SESSION_NAMES[session.status] ?? session.status}
                      </span>
                    </div>
                    <ArrowUpRight size={14} />
                  </Link>
                ))}
              </div>
            )}
            <Link className="admin-link admin-agenda-link" to="/admin/schedule">
              Xem lịch toàn trung tâm →
            </Link>
          </aside>
        </div>
        <footer className="admin-desk-footer">
          <span>
            <ShieldCheck size={14} /> Số liệu từ hồ sơ và giao dịch của trung tâm
          </span>
          {data?.capturedAt && <span>Cập nhật {adminDate(data.capturedAt)}</span>}
        </footer>
      </AdminSection>
      <AdminSection
        title="Theo dõi chất lượng"
        description="Những vấn đề cần tiếp nhận và theo dõi đến khi được giải quyết."
        className="admin-quality-section"
        actions={
          <Badge tone={k?.openAlertsCount ? 'alert' : 'completed'}>
            {k?.openAlertsCount ?? '—'} việc đang mở
          </Badge>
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
          <div className="admin-body">
            <LoadingSkeleton rows={2} />
          </div>
        ) : !data.alerts.length ? (
          <div className="admin-quality-clear">
            <ShieldCheck size={32} strokeWidth={1.3} />
            <div>
              <strong>Không có vấn đề đang mở</strong>
              <p>Thông tin buổi học và phản hồi sẽ được theo dõi tại đây.</p>
            </div>
          </div>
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
                <ArrowRight size={13} />
              </Button>
            </article>
          ))
        )}
      </AdminSection>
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
