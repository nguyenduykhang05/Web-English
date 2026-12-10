import { SectionBanner } from '@/components/ui/SectionBanner';
import { useSearchParams } from 'react-router-dom';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, Save } from 'lucide-react';
import { apiJson, getAccessToken, type ApiAiStatusDto, type ApiAuditLogDto } from '@/lib/apiClient';
import { usePlatformStore } from '@/stores/usePlatformStore';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { BankAccountSettings } from '@/components/ui/BankAccountSettings';

interface SettingsFormState {
  cancelFreeHours: number;
  rescheduleFreeHours: number;
  teacherLateMinutes: number;
  reportDueHours: number;
  skillEmaAlpha: number;
  defaultMaxStudentsPerTeacher: number;
  enrollmentHoldMinutes: number;
  defaultSessions: number;
  sessionsPerWeek: number;
  remedialSessions: number;
}

export default function AdminSettingsPage() {
  const [params, setParams] = useSearchParams();
  const settingsTab = ['rules', 'bank', 'history'].includes(params.get('tab') ?? '')
    ? params.get('tab')!
    : 'rules';
  const { pushToast } = useUIStore();
  const { settings, auditLogs } = usePlatformStore();

  const [form, setForm] = useState<SettingsFormState>({
    cancelFreeHours: settings.cancelFreeHours,
    rescheduleFreeHours: settings.rescheduleFreeHours,
    teacherLateMinutes: settings.teacherLateMinutes,
    reportDueHours: settings.reportDueHours,
    skillEmaAlpha: 0.3,
    defaultMaxStudentsPerTeacher: 1,
    enrollmentHoldMinutes: 30,
    defaultSessions: 12,
    sessionsPerWeek: 2,
    remedialSessions: 2,
  });
  const [saving, setSaving] = useState(false);
  const [academicPolicies, setAcademicPolicies] = useState({
    masteryThreshold: 75,
    minEvidenceForCompletion: 2,
    evidenceMaxAgeDays: 90,
    sessionsPerCefrStep: 6,
    trendWindow: 5,
    maxEstimatedSessions: 60,
    minHomeworkForAdjustment: 3,
  });
  const [liveAuditLogs, setLiveAuditLogs] = useState<ApiAuditLogDto[] | null>(null);
  const [aiStatus, setAiStatus] = useState<ApiAiStatusDto | null>(null);

  const loadSettingsAndAudit = useCallback(async () => {
    if (!getAccessToken()) return;
    const [setRes, auditRes, aiRes] = await Promise.all([
      apiJson<Record<string, Record<string, unknown>>>('/api/v1/settings'),
      apiJson<{ items: ApiAuditLogDto[] }>('/api/v1/settings/audit-logs?limit=25'),
      apiJson<ApiAiStatusDto>('/api/v1/ai/status'),
    ]);
    if (aiRes.ok) setAiStatus(aiRes.data);

    if (setRes.ok) {
      const s = setRes.data;
      setAcademicPolicies(
        (previous) =>
          Object.fromEntries(
            Object.entries(previous).map(([key, fallback]) => [
              key,
              Number(s['policies.learning']?.[key] ?? fallback),
            ]),
          ) as typeof previous,
      );
      setForm({
        cancelFreeHours: Number(s['policies.cancelFreeHours']?.hours ?? 12),
        rescheduleFreeHours: Number(s['policies.rescheduleFreeHours']?.hours ?? 12),
        teacherLateMinutes: Number(s['policies.noShowMinutes']?.minutes ?? 10),
        reportDueHours: Number(s['policies.reportDueHours']?.hours ?? 24),
        skillEmaAlpha: Number(s['policies.skillEmaAlpha']?.alpha ?? 0.3),
        defaultMaxStudentsPerTeacher: Number(
          s['policies.defaultMaxStudentsPerTeacher']?.count ?? 1,
        ),
        enrollmentHoldMinutes: Number(s['policies.enrollmentHoldMinutes']?.minutes ?? 30),
        defaultSessions: Number(s['policies.learning']?.defaultSessions ?? 12),
        sessionsPerWeek: Number(s['policies.learning']?.sessionsPerWeek ?? 2),
        remedialSessions: Number(s['policies.learning']?.remedialSessions ?? 2),
      });
    }

    if (auditRes.ok) {
      setLiveAuditLogs(auditRes.data.items);
    }
  }, []);

  useEffect(() => {
    void loadSettingsAndAudit();
  }, [loadSettingsAndAudit]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();

    if (getAccessToken()) {
      setSaving(true);
      const updates = [
        {
          key: 'policies.learning',
          value: {
            ...academicPolicies,
            defaultSessions: form.defaultSessions,
            sessionsPerWeek: form.sessionsPerWeek,
            remedialSessions: form.remedialSessions,
          },
        },
        { key: 'policies.cancelFreeHours', value: { hours: form.cancelFreeHours } },
        { key: 'policies.rescheduleFreeHours', value: { hours: form.rescheduleFreeHours } },
        { key: 'policies.noShowMinutes', value: { minutes: form.teacherLateMinutes } },
        { key: 'policies.reportDueHours', value: { hours: form.reportDueHours } },
        { key: 'policies.skillEmaAlpha', value: { alpha: form.skillEmaAlpha } },
        {
          key: 'policies.defaultMaxStudentsPerTeacher',
          value: { count: Math.max(1, form.defaultMaxStudentsPerTeacher) },
        },
        {
          key: 'policies.enrollmentHoldMinutes',
          value: { minutes: Math.max(5, form.enrollmentHoldMinutes) },
        },
      ];
      const results = await Promise.all(
        updates.map((u) =>
          apiJson('/api/v1/settings', {
            method: 'PUT',
            body: JSON.stringify(u),
          }),
        ),
      );
      setSaving(false);

      const firstErr = results.find((r) => !r.ok);
      if (firstErr && !firstErr.ok) {
        pushToast({
          tone: 'danger',
          title: 'Lưu chính sách thất bại',
          description: firstErr.message,
        });
        return;
      }

      pushToast({
        tone: 'success',
        title: 'Đã lưu chính sách vào Settings & ghi Nhật ký hoạt động',
        description: `cancelFreeHours=${form.cancelFreeHours}h · skillEmaAlpha=${form.skillEmaAlpha}`,
      });
      await loadSettingsAndAudit();
      return;
    }

    pushToast({ tone: 'danger', title: 'Vui lòng đăng nhập lại để lưu cài đặt.' });
  };

  const renderedAuditRows = liveAuditLogs
    ? liveAuditLogs.map((l) => ({
        id: l.id,
        actor: l.actorId ? `ID:${l.actorId.slice(-6)}` : 'System',
        role: l.entity,
        action: `${l.action}${l.entityId ? ` (${l.entityId})` : ''}${l.after ? ` → ${JSON.stringify(l.after)}` : ''}`,
        decisionStatus: undefined as string | undefined,
        timestampLabel: l.ip ?? 'audit-db',
      }))
    : auditLogs;

  return (
    <div className="space-y-6">
      <SectionBanner kind="settings">
        <div>
          <h1 className="text-2xl font-bold text-ink">Cài đặt hệ thống</h1>
          <p className="text-sm text-ink-secondary mt-0.5">
            Quản lý quy định đặt lịch, đánh giá học tập và xem lịch sử thay đổi.
          </p>
        </div>
      </SectionBanner>

      <nav className="workspace-tabs" aria-label="Cài đặt hệ thống">
        {Object.entries({ rules: 'Quy định', bank: 'Thanh toán', history: 'Lịch sử' }).map(
          ([key, label]) => (
            <button
              key={key}
              type="button"
              aria-current={settingsTab === key ? 'page' : undefined}
              onClick={() => setParams({ tab: key })}
            >
              {label}
            </button>
          ),
        )}
      </nav>
      {settingsTab === 'bank' && (
        <div className="space-y-4">
          <BankAccountSettings />
          <Panel className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-ink">
                  Tự động đối soát chuyển khoản ngân hàng (Bank Webhook)
                </h2>
                <p className="text-xs text-ink-secondary mt-0.5">
                  Kết nối SePay, PayOS hoặc Casso để tự động xác nhận hóa đơn, kích hoạt gói học và cộng số buổi khi nội dung chuyển khoản có mã <code className="font-mono">WE-INV-...</code>.
                </p>
              </div>
              <Badge tone="confirmed">Idempotent · Timing-safe</Badge>
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-hairline bg-subtle space-y-1">
                <span className="text-ink-secondary block">Endpoint Webhook (POST)</span>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-ink break-all">
                    {typeof window !== 'undefined'
                      ? `${window.location.origin}/api/v1/payments/bank-webhook`
                      : '/api/v1/payments/bank-webhook'}
                  </code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const url = `${window.location.origin}/api/v1/payments/bank-webhook`;
                      await navigator.clipboard?.writeText(url).catch(() => {});
                      pushToast({ tone: 'success', title: 'Đã sao chép URL Bank Webhook' });
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
              <div className="p-3 rounded-lg border border-hairline bg-subtle space-y-1">
                <span className="text-ink-secondary block">Xác thực Header</span>
                <code className="font-mono text-ink block">
                  x-webhook-secret: &lt;BANK_WEBHOOK_SECRET&gt;
                </code>
                <span className="text-[11px] text-ink-muted block">
                  Hoặc <code className="font-mono">Authorization: Apikey &lt;SECRET&gt;</code> · Cấu hình biến môi trường <code className="font-mono">BANK_WEBHOOK_SECRET</code> trên API.
                </span>
              </div>
            </div>
          </Panel>
        </div>
      )}

      <div className="settings-workspace">
        <Panel hidden={settingsTab !== 'rules'}>
          {aiStatus && (
            <div className="mb-5 pb-4 border-b border-hairline flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <strong className="text-sm text-ink block">Trạng thái kết nối AI</strong>
                <span className="text-ink-secondary">
                  Nhà cung cấp: <code className="font-mono text-ink">{aiStatus.provider}</code> · Mô hình:{' '}
                  <code className="font-mono text-ink">{aiStatus.model}</code> · Chế độ dự phòng cục bộ:{' '}
                  {aiStatus.fallbackAvailable ? 'Sẵn sàng' : 'Tắt'}
                </span>
              </div>
              <Badge tone={aiStatus.configured ? 'completed' : 'confirmed'}>
                {aiStatus.configured ? 'LLM API đang kết nối' : 'Chạy mô hình học thuật cục bộ'}
              </Badge>
            </div>
          )}
          <h2 className="text-base font-bold text-ink mb-4">Quy định đặt lịch & đánh giá</h2>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            <details className="workspace-disclosure">
              <summary>Kế hoạch học &amp; ôn bổ sung</summary>
              <div className="space-y-3 py-3">
                {(
                  [
                    ['defaultSessions', 'Số buổi lộ trình mặc định (khi chưa có gói)', 4, 60],
                    ['sessionsPerWeek', 'Số buổi học mỗi tuần mặc định', 1, 7],
                    ['remedialSessions', 'Số buổi đề xuất ôn bổ sung sau khi chưa đạt', 1, 20],
                  ] as const
                ).map(([key, label, min, max]) => (
                  <label key={key} className="block text-xs text-ink-secondary">
                    {label}
                    <input
                      type="number"
                      required
                      min={min}
                      max={max}
                      value={form[key]}
                      onChange={(event) => setForm({ ...form, [key]: Number(event.target.value) })}
                      className="w-full h-9 mt-1 px-3 border border-hairline bg-surface rounded-lg text-ink"
                    />
                  </label>
                ))}
              </div>
            </details>
            <div>
              <label htmlFor="set-cancel" className="block text-xs font-semibold text-ink mb-1">
                Hạn huỷ buổi miễn phí (giờ trước giờ học)
              </label>
              <input
                id="set-cancel"
                type="number"
                min={1}
                max={72}
                value={form.cancelFreeHours}
                onChange={(e) => setForm({ ...form, cancelFreeHours: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong font-mono text-sm text-ink"
              />
            </div>

            <div>
              <label htmlFor="set-resched" className="block text-xs font-semibold text-ink mb-1">
                Hạn đổi lịch miễn phí (giờ trước giờ học)
              </label>
              <input
                id="set-resched"
                type="number"
                min={1}
                max={72}
                value={form.rescheduleFreeHours}
                onChange={(e) => setForm({ ...form, rescheduleFreeHours: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong font-mono text-sm text-ink"
              />
            </div>

            <div>
              <label htmlFor="set-late" className="block text-xs font-semibold text-ink mb-1">
                Ngưỡng vắng mặt No-show (phút)
              </label>
              <input
                id="set-late"
                type="number"
                min={1}
                max={30}
                value={form.teacherLateMinutes}
                onChange={(e) => setForm({ ...form, teacherLateMinutes: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong font-mono text-sm text-ink"
              />
            </div>

            <div>
              <label htmlFor="set-report" className="block text-xs font-semibold text-ink mb-1">
                SLA nộp báo cáo buổi học (giờ)
              </label>
              <input
                id="set-report"
                type="number"
                min={6}
                max={72}
                value={form.reportDueHours}
                onChange={(e) => setForm({ ...form, reportDueHours: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong font-mono text-sm text-ink"
              />
            </div>

            <div>
              <label htmlFor="set-ema" className="block text-xs font-semibold text-ink mb-1">
                Hệ số EMA kỹ năng (`policies.skillEmaAlpha`)
              </label>
              <input
                id="set-ema"
                type="number"
                step="0.05"
                min={0.05}
                max={1}
                value={form.skillEmaAlpha}
                onChange={(e) => setForm({ ...form, skillEmaAlpha: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong font-mono text-sm text-ink"
              />
            </div>

            <div>
              <label htmlFor="set-max-stu" className="block text-xs font-semibold text-ink mb-1">
                Số học viên tối đa / Giảng viên (1-1 = 1)
              </label>
              <input
                id="set-max-stu"
                type="number"
                min={1}
                max={50}
                value={form.defaultMaxStudentsPerTeacher}
                onChange={(e) =>
                  setForm({ ...form, defaultMaxStudentsPerTeacher: Number(e.target.value) })
                }
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong font-mono text-sm text-ink"
              />
            </div>

            <div>
              <label htmlFor="set-hold-min" className="block text-xs font-semibold text-ink mb-1">
                Thời gian giữ chỗ giảng viên khi chờ thanh toán (phút)
              </label>
              <input
                id="set-hold-min"
                type="number"
                min={5}
                max={1440}
                value={form.enrollmentHoldMinutes}
                onChange={(e) =>
                  setForm({ ...form, enrollmentHoldMinutes: Number(e.target.value) })
                }
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong font-mono text-sm text-ink"
              />
            </div>

            <details className="col-span-full">
              <summary className="font-bold cursor-pointer">Quy tắc theo dõi lộ trình</summary>
              <div className="grid sm:grid-cols-2 gap-3 mt-3">
                {(
                  [
                    ['masteryThreshold', 'Điểm kỹ năng tối thiểu để đạt chặng', 50, 95],
                    ['minEvidenceForCompletion', 'Số buổi có đánh giá để xác nhận đạt', 2, 10],
                    ['evidenceMaxAgeDays', 'Hiệu lực đánh giá (ngày)', 14, 365],
                    [
                      'sessionsPerCefrStep',
                      'Số buổi phân bổ ban đầu cho mỗi mức CEFR (giáo viên cần duyệt)',
                      2,
                      30,
                    ],
                    ['trendWindow', 'Số buổi gần nhất dùng theo dõi tốc độ học', 3, 15],
                    ['maxEstimatedSessions', 'Giới hạn dự phóng số buổi', 12, 200],
                    [
                      'minHomeworkForAdjustment',
                      'Số bài liên tiếp trước khi đề xuất điều chỉnh',
                      2,
                      10,
                    ],
                  ] as const
                ).map(([key, label, min, max]) => (
                  <label key={key} className="text-sm">
                    {label}
                    <input
                      type="number"
                      required
                      min={min}
                      max={max}
                      value={academicPolicies[key]}
                      onChange={(e) =>
                        setAcademicPolicies({ ...academicPolicies, [key]: Number(e.target.value) })
                      }
                      className="block w-full p-2 border border-hairline rounded-lg bg-surface"
                    />
                  </label>
                ))}
              </div>
            </details>
            <Button type="submit" variant="primary" size="md" className="w-full" disabled={saving}>
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
            </Button>
          </form>
        </Panel>

        <Panel className="space-y-3" hidden={settingsTab !== 'history'}>
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-ink">Lịch sử hoạt động</h2>
            <Badge tone="neutral" className="font-mono">
              {renderedAuditRows.length} bản ghi
            </Badge>
          </div>

          <div className="divide-y divide-hairline">
            {renderedAuditRows.map((log) => (
              <div key={log.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ink">
                    {log.actor} <span className="font-normal text-ink-muted">({log.role})</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {log.decisionStatus && (
                      <Badge tone={log.decisionStatus === 'accepted' ? 'completed' : 'neutral'}>
                        {log.decisionStatus}
                      </Badge>
                    )}
                    <span className="font-mono text-xs text-ink-muted">{log.timestampLabel}</span>
                  </div>
                </div>
                <p className="text-xs text-ink-secondary break-words">{log.action}</p>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
