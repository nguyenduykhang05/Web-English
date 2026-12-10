import { ErrorNotice } from '@/components/ui/States';
import { AdminPage } from '@/components/admin/AdminWorkspace';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Play, RefreshCw, Save, Workflow } from 'lucide-react';
import { apiJson, getAccessToken, type ApiAuditLogDto } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import '@/components/ops/opsWorkspace.css';

type AutomationJobId =
  | 'session_reminders'
  | 'renewal_reminders'
  | 'weekly_digest'
  | 'overdue_reports'
  | 'no_show_sweeper';

interface AutomationJobResult {
  job: AutomationJobId;
  ranAt: string;
  summary: Record<string, unknown>;
}

const AUTOMATION_JOBS: {
  id: AutomationJobId;
  title: string;
  schedule: string;
  description: string;
}[] = [
  {
    id: 'session_reminders',
    title: 'Nhắc lịch học tự động',
    schedule: 'Mỗi phút · theo mốc đã cấu hình',
    description: 'Gửi thông báo trong ứng dụng & Email nhắc học viên và giáo viên trước giờ học.',
  },
  {
    id: 'renewal_reminders',
    title: 'Nhắc gia hạn gói học',
    schedule: 'Mỗi 6 giờ',
    description:
      'Nhắc học viên và phụ huynh khi gói học còn ≤ 2 buổi hoặc sắp hết hạn trong 7 ngày.',
  },
  {
    id: 'weekly_digest',
    title: 'Báo cáo tiến bộ hàng tuần',
    schedule: 'Chủ nhật 20:00',
    description: 'Tổng hợp kết quả học 7 ngày qua gửi về email phụ huynh cho các học viên đã học.',
  },
  {
    id: 'overdue_reports',
    title: 'Quét báo cáo buổi học quá hạn',
    schedule: 'Mỗi phút',
    description:
      'Tự động phát hiện buổi dạy đã kết thúc quá hạn chưa nộp nhận xét để tạo cảnh báo.',
  },
  {
    id: 'no_show_sweeper',
    title: 'Xử lý vắng mặt (No-show)',
    schedule: 'Mỗi phút',
    description:
      'Đối soát thời gian vào lớp của giáo viên/học viên để xử lý hoàn buổi hoặc trừ buổi theo quy định.',
  },
];

export default function AdminAutomationPage() {
  const pushToast = useUIStore((s) => s.pushToast);

  const [reminderOffsetsText, setReminderOffsetsText] = useState('1440, 120, 10');
  const [reportDueHours, setReportDueHours] = useState(24);
  const [noShowMinutes, setNoShowMinutes] = useState(10);
  const [lowRatingThreshold, setLowRatingThreshold] = useState(2);
  const [savingConfig, setSavingConfig] = useState(false);

  const [runningJob, setRunningJob] = useState<AutomationJobId | null>(null);
  const [lastRuns, setLastRuns] = useState<Partial<Record<AutomationJobId, AutomationJobResult>>>(
    {},
  );
  const [auditLogs, setAuditLogs] = useState<(ApiAuditLogDto & { createdAt?: string })[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [configLoaded, setConfigLoaded] = useState(false);

  const loadAutomation = useCallback(async () => {
    if (!getAccessToken()) return;
    setLoading(true);
    const [setRes, logsRes] = await Promise.all([
      apiJson<Record<string, Record<string, unknown>>>('/api/v1/settings'),
      apiJson<{ items: (ApiAuditLogDto & { createdAt?: string })[] }>(
        '/api/v1/settings/audit-logs?limit=25',
      ),
    ]);
    setLoading(false);
    const failed = [setRes, logsRes].find((result) => !result.ok);
    setLoadError(failed && !failed.ok ? failed.message : '');

    if (setRes.ok) {
      setConfigLoaded(true);
      const offsets = setRes.data['policies.reminderOffsetsMinutes']?.offsets;
      if (Array.isArray(offsets) && offsets.length > 0) {
        setReminderOffsetsText(offsets.join(', '));
      }
      setReportDueHours(Number(setRes.data['policies.reportDueHours']?.hours ?? 24));
      setNoShowMinutes(Number(setRes.data['policies.noShowMinutes']?.minutes ?? 10));
      setLowRatingThreshold(Number(setRes.data['policies.lowRatingAlertThreshold']?.rating ?? 2));
    }

    if (logsRes.ok) {
      setAuditLogs(logsRes.data.items);
    }
  }, []);

  useEffect(() => {
    void loadAutomation();
  }, [loadAutomation]);

  const handleRunJob = async (jobId: AutomationJobId) => {
    if (!getAccessToken()) return;
    setRunningJob(jobId);
    const res = await apiJson<AutomationJobResult>('/api/v1/settings/automation/run', {
      method: 'POST',
      body: JSON.stringify({ job: jobId }),
    });
    setRunningJob(null);

    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chạy tác vụ thất bại', description: res.message });
      return;
    }

    setLastRuns((prev) => ({ ...prev, [jobId]: res.data }));
    pushToast({
      tone: 'success',
      title: 'Đã chạy tác vụ tự động thành công',
      description: Object.entries(res.data.summary)
        .map(([k, v]) => `${k}: ${String(v)}`)
        .join(' · '),
    });
    await loadAutomation();
  };

  const handleSaveRules = async (e: FormEvent) => {
    e.preventDefault();
    if (!getAccessToken() || loading || !configLoaded || savingConfig) return;
    const parsedOffsets = reminderOffsetsText.split(',').map((s) => Number(s.trim()));

    if (
      parsedOffsets.length === 0 ||
      parsedOffsets.length > 12 ||
      parsedOffsets.some((n) => !Number.isInteger(n) || n <= 0 || n > 10080)
    ) {
      pushToast({ tone: 'danger', title: 'Nhập ít nhất 1 mốc nhắc hợp lệ (phút > 0)' });
      return;
    }

    setSavingConfig(true);
    const result = await apiJson('/api/v1/settings/batch', {
      method: 'PUT',
      body: JSON.stringify({
        updates: [
          {
            key: 'policies.reminderOffsetsMinutes',
            value: { offsets: [...new Set(parsedOffsets)].sort((a, b) => b - a) },
          },
          { key: 'policies.reportDueHours', value: { hours: reportDueHours } },
          { key: 'policies.noShowMinutes', value: { minutes: noShowMinutes } },
          { key: 'policies.lowRatingAlertThreshold', value: { rating: lowRatingThreshold } },
        ],
      }),
    });
    setSavingConfig(false);

    if (result.ok) {
      pushToast({ tone: 'success', title: 'Đã lưu cấu hình quy tắc tự động hóa' });
      await loadAutomation();
    } else {
      pushToast({ tone: 'danger', title: 'Lưu cấu hình thất bại' });
    }
  };

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/v1/payments/bank-webhook`
      : '/api/v1/payments/bank-webhook';

  return (
    <AdminPage
      title="Tự động hóa vận hành"
      description="Quản lý các luồng tự động nhắc lịch, gửi báo cáo phụ huynh hàng tuần, cảnh báo chất lượng và đối soát thanh toán."
      actions={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void loadAutomation()}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Làm mới
          </Button>
          <Link
            to="/admin/settings"
            className="inline-flex items-center h-9 px-3 rounded-[var(--radius-md)] border border-hairline bg-surface-elevated text-xs font-medium text-ink hover:bg-surface-hover no-underline"
          >
            Cài đặt chính sách
          </Link>
        </>
      }
    >
      {loadError && <ErrorNotice message={loadError} onRetry={() => void loadAutomation()} />}
      <div className="ops-split">
        {/* Left Column: Active Scheduled Automation Triggers */}
        <aside className="ops-surface">
          <div className="ops-section">
            <div className="ops-section-head">
              <h2 className="ops-section-title">
                <Workflow size={15} />
                Tác vụ nền tự động ({AUTOMATION_JOBS.length})
              </h2>
            </div>

            <div className="ops-row-list">
              {AUTOMATION_JOBS.map((job) => {
                const last = lastRuns[job.id];
                const isRunning = runningJob === job.id;
                return (
                  <div key={job.id} className="ops-row">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-ink">{job.title}</div>
                        <div className="text-[11px] font-mono text-accent-text mt-0.5">
                          {job.schedule}
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={runningJob !== null}
                        onClick={() => void handleRunJob(job.id)}
                      >
                        <Play size={12} />
                        {isRunning ? 'Đang chạy' : 'Chạy ngay'}
                      </Button>
                    </div>
                    <p className="text-xs text-ink-secondary">{job.description}</p>
                    {last && (
                      <div className="text-[11px] font-mono text-ink-muted">
                        Vừa chạy lúc {new Date(last.ranAt).toLocaleTimeString('vi-VN')} ·{' '}
                        {Object.entries(last.summary)
                          .map(([k, v]) => `${k}=${String(v)}`)
                          .join(', ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Right Column: Rules + Bank Webhook + Audit Trail */}
        <section className="ops-surface">
          <div className="ops-section">
            <div className="ops-section-head">
              <div>
                <h2 className="ops-section-title">Tham số kích hoạt tự động</h2>
                <div className="ops-section-sub">
                  Áp dụng trực tiếp cho lịch nhắc học &amp; bộ quét chất lượng
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveRules} className="space-y-4">
              <fieldset
                disabled={loading || !configLoaded || savingConfig}
                className="border-0 m-0 p-0 min-w-0 space-y-4"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="adminautomationpage-field-1"
                      className="block text-xs font-medium text-ink-secondary mb-1"
                    >
                      Các mốc nhắc trước giờ học (phút, cách nhau dấu phẩy)
                    </label>
                    <input
                      id="adminautomationpage-field-1"
                      value={reminderOffsetsText}
                      onChange={(e) => setReminderOffsetsText(e.target.value)}
                      placeholder="1440, 120, 10"
                      className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm font-mono text-ink"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="adminautomationpage-field-2"
                      className="block text-xs font-medium text-ink-secondary mb-1"
                    >
                      Hạn nộp nhận xét sau buổi học (giờ)
                    </label>
                    <input
                      id="adminautomationpage-field-2"
                      type="number"
                      min={6}
                      max={72}
                      value={reportDueHours}
                      onChange={(e) => setReportDueHours(Number(e.target.value) || 24)}
                      className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm font-mono text-ink"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="adminautomationpage-field-3"
                      className="block text-xs font-medium text-ink-secondary mb-1"
                    >
                      Thời gian chờ trước khi đánh dấu vắng mặt (phút)
                    </label>
                    <input
                      id="adminautomationpage-field-3"
                      type="number"
                      min={1}
                      max={30}
                      value={noShowMinutes}
                      onChange={(e) => setNoShowMinutes(Number(e.target.value) || 10)}
                      className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm font-mono text-ink"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="adminautomationpage-field-4"
                      className="block text-xs font-medium text-ink-secondary mb-1"
                    >
                      Điểm đánh giá kích hoạt cảnh báo (1–5)
                    </label>
                    <input
                      id="adminautomationpage-field-4"
                      type="number"
                      min={1}
                      max={4}
                      step="0.5"
                      value={lowRatingThreshold}
                      onChange={(e) => setLowRatingThreshold(Number(e.target.value) || 2)}
                      className="w-full h-9 px-3 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-sm font-mono text-ink"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button type="submit" size="sm" disabled={savingConfig}>
                    <Save size={14} />
                    {savingConfig ? 'Đang lưu...' : 'Lưu quy tắc tự động'}
                  </Button>
                </div>
              </fieldset>
            </form>
          </div>

          <div className="ops-section space-y-3">
            <div className="ops-section-head">
              <div>
                <h2 className="ops-section-title">Tự động đối soát chuyển khoản (Bank Webhook)</h2>
                <div className="ops-section-sub">
                  Kích hoạt gói học &amp; cộng số buổi ngay khi SePay / PayOS / Casso gửi thông báo
                  biến động số dư có mã WE-INV-...
                </div>
              </div>
              <Badge tone="confirmed">Idempotent</Badge>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-[var(--radius-md)] border border-hairline bg-surface-elevated space-y-1">
                <div className="text-ink-secondary">Endpoint Webhook (POST)</div>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-ink break-all">{webhookUrl}</code>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(webhookUrl).catch(() => undefined);
                      pushToast({ tone: 'success', title: 'Đã sao chép URL Webhook' });
                    }}
                  >
                    <Copy size={13} />
                  </Button>
                </div>
              </div>

              <div className="p-3 rounded-[var(--radius-md)] border border-hairline bg-surface-elevated space-y-1">
                <div className="text-ink-secondary">Xác thực Header</div>
                <code className="font-mono text-ink block">
                  x-webhook-secret: &lt;BANK_WEBHOOK_SECRET&gt;
                </code>
                <span className="text-[11px] text-ink-muted block">
                  Hỗ trợ Authorization: Apikey &lt;SECRET&gt;
                </span>
              </div>
            </div>
          </div>

          <div className="ops-section">
            <div className="ops-section-head">
              <h2 className="ops-section-title">Nhật ký hệ thống gần đây ({auditLogs.length})</h2>
            </div>
            {auditLogs.length === 0 ? (
              <div className="text-xs text-ink-secondary py-4">
                Chưa có nhật ký thay đổi hoặc chạy tự động.
              </div>
            ) : (
              <div className="ops-row-list">
                {auditLogs.slice(0, 12).map((log) => (
                  <div key={log.id} className="ops-row">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-medium text-ink">{log.action}</span>
                      <span className="text-ink-muted">
                        {log.entity}
                        {log.createdAt
                          ? ` · ${new Date(log.createdAt).toLocaleString('vi-VN')}`
                          : ''}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </AdminPage>
  );
}
