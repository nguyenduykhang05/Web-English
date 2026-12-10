import { ErrorNotice } from '@/components/ui/States';
import { AdminPage } from '@/components/admin/AdminWorkspace';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import {
  apiJson,
  getAccessToken,
  type ApiAdminDashboardDto,
  type ApiQualityAlertDto,
} from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import '@/components/ops/opsWorkspace.css';

interface TeacherQualityMetric {
  teacherId: string;
  teacherName: string;
  completedSessions: number;
  onTimeReportRate: number | null;
  teacherReliabilityRate: number | null;
  ratingAvg: number | null;
  reviewsCount: number;
}

const ALERT_TYPE_LABELS: Record<string, string> = {
  low_rating: 'Đánh giá thấp',
  teacher_no_show: 'GV vắng buổi',
  overdue_report: 'Trễ báo cáo buổi học',
  missed_session: 'Lỡ buổi học',
};

export default function AdminQualityPage() {
  const pushToast = useUIStore((s) => s.pushToast);

  const [alerts, setAlerts] = useState<ApiQualityAlertDto[]>([]);
  const [openAlertsCount, setOpenAlertsCount] = useState(0);
  const [teacherMetrics, setTeacherMetrics] = useState<TeacherQualityMetric[]>([]);
  const [dashboard, setDashboard] = useState<ApiAdminDashboardDto | null>(null);
  const [alertFilter, setAlertFilter] = useState<'all' | 'open' | 'ack' | 'resolved'>('all');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [resolving, setResolving] = useState<ApiQualityAlertDto | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');

  const loadQualityData = useCallback(async () => {
    if (!getAccessToken()) return;
    setLoading(true);
    const [alertsRes, teachersRes, dashRes] = await Promise.all([
      apiJson<{ openCount: number; items: ApiQualityAlertDto[] }>(
        '/api/v1/quality/alerts?limit=50',
      ),
      apiJson<TeacherQualityMetric[]>('/api/v1/quality/teachers'),
      apiJson<ApiAdminDashboardDto>('/api/v1/dashboards/admin'),
    ]);
    setLoading(false);
    const failed = [alertsRes, teachersRes, dashRes].find((result) => !result.ok);
    setLoadError(failed && !failed.ok ? failed.message : '');

    if (alertsRes.ok) {
      setAlerts(alertsRes.data.items);
      setOpenAlertsCount(alertsRes.data.openCount);
    }
    if (teachersRes.ok) setTeacherMetrics(teachersRes.data);
    if (dashRes.ok) setDashboard(dashRes.data);
  }, []);

  useEffect(() => {
    void loadQualityData();
  }, [loadQualityData]);

  const handleAdvanceAlert = async (alertId: string, nextStatus: 'ack' | 'resolved') => {
    if (
      !getAccessToken() ||
      busyId ||
      (nextStatus === 'resolved' && resolutionNote.trim().length < 3)
    )
      return;
    setBusyId(alertId);
    const res = await apiJson(`/api/v1/quality/alerts/${alertId}/advance`, {
      method: 'POST',
      body: JSON.stringify({
        status: nextStatus,
        resolutionNote: nextStatus === 'resolved' ? resolutionNote.trim() : undefined,
      }),
    });
    setBusyId('');
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa cập nhật được cảnh báo', description: res.message });
      return;
    }
    pushToast({
      tone: 'success',
      title:
        nextStatus === 'ack'
          ? 'Đã tiếp nhận cảnh báo chất lượng'
          : 'Đã đánh dấu xử lý xong cảnh báo',
    });
    setResolving(null);
    await loadQualityData();
  };

  const filteredAlerts = useMemo(
    () => (alertFilter === 'all' ? alerts : alerts.filter((a) => a.status === alertFilter)),
    [alertFilter, alerts],
  );

  const rankingMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of dashboard?.analytics?.teacherQualityRanking ?? []) {
      map.set(item.teacherId, item.noShowCount);
    }
    return map;
  }, [dashboard?.analytics?.teacherQualityRanking]);

  return (
    <AdminPage
      title="Chất lượng giảng dạy"
      description="Giám sát cảnh báo chất lượng, tỷ lệ báo cáo đúng hạn, độ tin cậy lịch dạy và phản hồi học viên theo từng giáo viên."
      actions={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void loadQualityData()}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Làm mới
          </Button>
          <Link
            to="/admin/teachers"
            className="inline-flex items-center h-9 px-3 rounded-[var(--radius-md)] border border-hairline bg-surface-elevated text-xs font-medium text-ink hover:bg-surface-hover no-underline"
          >
            Quản lý giáo viên
          </Link>
        </>
      }
    >
      {loadError && <ErrorNotice message={loadError} onRetry={() => void loadQualityData()} />}
      <div className="ops-split">
        {/* Left Column: Quality Alerts */}
        <aside className="ops-surface">
          <div className="ops-section">
            <div className="ops-section-head">
              <h2 className="ops-section-title">
                <ShieldCheck size={15} />
                Cảnh báo chất lượng
              </h2>
              <span className="ops-section-sub">{filteredAlerts.length}</span>
              <Badge tone={openAlertsCount ? 'alert' : 'neutral'}>
                {loading ? 'Đang tải…' : openAlertsCount + ' cảnh báo đang mở'}
              </Badge>
            </div>

            <div className="ops-pill-group mb-4">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'open', label: 'Mở' },
                  { id: 'ack', label: 'Đã tiếp nhận' },
                  { id: 'resolved', label: 'Đã xử lý' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAlertFilter(f.id)}
                  className={`ops-pill-btn ${alertFilter === f.id ? 'ops-pill-btn--active' : ''}`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredAlerts.length === 0 ? (
              <div className="text-xs text-ink-secondary py-6 text-center">
                Không có cảnh báo nào ở trạng thái này.
              </div>
            ) : (
              <div className="ops-row-list">
                {filteredAlerts.map((alert) => {
                  const statusTone =
                    alert.status === 'resolved'
                      ? 'completed'
                      : alert.status === 'ack'
                        ? 'confirmed'
                        : alert.severity === 'high'
                          ? 'alert'
                          : 'proposed';
                  const statusLabel =
                    alert.status === 'resolved'
                      ? 'Đã xử lý'
                      : alert.status === 'ack'
                        ? 'Đã tiếp nhận'
                        : 'Chờ xử lý';

                  return (
                    <div key={alert.id} className="ops-row">
                      <div className="flex items-start justify-between gap-2">
                        <strong className="text-xs font-semibold text-ink">{alert.title}</strong>
                        <Badge tone={statusTone}>{statusLabel}</Badge>
                      </div>
                      <p className="text-xs text-ink-secondary">{alert.detail}</p>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-ink-muted">
                          {ALERT_TYPE_LABELS[alert.type] ?? alert.type}
                        </span>
                        {alert.status !== 'resolved' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={busyId === alert.id}
                            onClick={() =>
                              alert.status === 'open'
                                ? void handleAdvanceAlert(alert.id, 'ack')
                                : (setResolving(alert), setResolutionNote(''))
                            }
                          >
                            {alert.status === 'open' ? 'Tiếp nhận' : 'Hoàn tất'}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Right Column: Overview KPIs + Teacher Metrics Table */}
        <section className="ops-surface">
          <div className="ops-section">
            <div className="ops-section-head">
              <h2 className="ops-section-title">Chỉ số vận hành chất lượng (30 ngày)</h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
              <div>
                <div className="text-ink-muted">Giáo viên hoạt động</div>
                <div className="text-xl font-semibold font-mono text-ink mt-1">
                  {dashboard?.kpis.activeTeachersCount ?? teacherMetrics.length}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Buổi hoàn thành (30 ngày)</div>
                <div className="text-xl font-semibold font-mono text-ink mt-1">
                  {dashboard?.kpis.completedSessions30d ?? 0}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Tỷ lệ chuyển đổi học thử</div>
                <div className="text-xl font-semibold font-mono text-ink mt-1">
                  {dashboard?.analytics?.trialConversionRate != null
                    ? `${dashboard.analytics.trialConversionRate}%`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Tỷ lệ giữ chân gói học</div>
                <div className="text-xl font-semibold font-mono text-ink mt-1">
                  {dashboard?.analytics?.activeRetentionRate != null
                    ? `${dashboard.analytics.activeRetentionRate}%`
                    : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="ops-section">
            <div className="ops-section-head">
              <div>
                <h2 className="ops-section-title">Bảng đánh giá theo từng giáo viên</h2>
                <div className="ops-section-sub">
                  Tổng hợp từ nhật ký buổi dạy, thời gian nộp báo cáo sau buổi học và phản hồi học
                  viên
                </div>
              </div>
              <Link to="/admin/settings" className="text-xs text-accent-text hover:underline">
                Điều chỉnh ngưỡng cảnh báo →
              </Link>
            </div>

            {teacherMetrics.length === 0 ? (
              <div className="text-sm text-ink-secondary py-6">
                {loading
                  ? 'Đang tải dữ liệu chất lượng giáo viên...'
                  : 'Chưa có dữ liệu giảng dạy để thống kê.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-hairline text-ink-muted">
                      <th className="py-2.5 pr-3 font-medium">Giáo viên</th>
                      <th className="py-2.5 px-3 font-medium">Buổi xong</th>
                      <th className="py-2.5 px-3 font-medium">Báo cáo đúng hạn</th>
                      <th className="py-2.5 px-3 font-medium">Độ tin cậy lịch</th>
                      <th className="py-2.5 px-3 font-medium">Đánh giá TB</th>
                      <th className="py-2.5 pl-3 font-medium text-right">Vắng (No-show)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {teacherMetrics.map((t) => {
                      const noShow = rankingMap.get(t.teacherId) ?? 0;
                      const onTime = t.onTimeReportRate;
                      return (
                        <tr key={t.teacherId}>
                          <td className="py-3 pr-3 font-semibold text-ink">{t.teacherName}</td>
                          <td className="py-3 px-3 font-mono text-ink">{t.completedSessions}</td>
                          <td className="py-3 px-3">
                            {onTime == null ? (
                              <span className="text-ink-muted">Chưa có dữ liệu</span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <div className="ops-bar-track w-20">
                                  <div className="ops-bar-fill" style={{ width: `${onTime}%` }} />
                                </div>
                                <span className="font-mono text-ink">{onTime}%</span>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono text-ink">
                            {t.teacherReliabilityRate == null
                              ? 'Chưa có'
                              : `${t.teacherReliabilityRate}%`}
                          </td>
                          <td className="py-3 px-3">
                            {t.reviewsCount > 0 && t.ratingAvg != null ? (
                              <Badge tone={t.ratingAvg >= 4 ? 'completed' : 'proposed'}>
                                {t.ratingAvg.toFixed(1)}/5 ({t.reviewsCount})
                              </Badge>
                            ) : (
                              <span className="text-ink-muted">Chưa có</span>
                            )}
                          </td>
                          <td className="py-3 pl-3 text-right font-mono text-ink">
                            {noShow > 0 ? <Badge tone="alert">{noShow}</Badge> : '0'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>
      <Modal
        open={Boolean(resolving)}
        onClose={() => {
          if (!busyId) setResolving(null);
        }}
        title="Hoàn tất xử lý cảnh báo"
      >
        <form
          className="admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (resolving) void handleAdvanceAlert(resolving.id, 'resolved');
          }}
        >
          <p>{resolving?.title}</p>
          <label>
            Kết quả xử lý
            <textarea
              value={resolutionNote}
              onChange={(event) => setResolutionNote(event.target.value)}
              required
              minLength={3}
              maxLength={500}
              rows={4}
            />
          </label>
          <div className="admin-dialog-actions">
            <Button
              variant="secondary"
              disabled={Boolean(busyId)}
              onClick={() => setResolving(null)}
            >
              Đóng
            </Button>
            <Button type="submit" disabled={Boolean(busyId) || resolutionNote.trim().length < 3}>
              {busyId ? 'Đang lưu…' : 'Xác nhận hoàn tất'}
            </Button>
          </div>
        </form>
      </Modal>
    </AdminPage>
  );
}
