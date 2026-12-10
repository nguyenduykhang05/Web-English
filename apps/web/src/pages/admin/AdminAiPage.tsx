import { ErrorNotice } from '@/components/ui/States';
import { AdminPage } from '@/components/admin/AdminWorkspace';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Check, RefreshCw, Bot, X } from 'lucide-react';
import { apiJson, getAccessToken, type ApiAiLogDto, type ApiAiStatusDto } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import '@/components/ops/opsWorkspace.css';

interface AdminStudentLite {
  userId: string;
  user?: { fullName: string; email?: string };
  currentCefr: string | null;
}

const FEATURE_LABELS: Record<string, string> = {
  path_proposal: 'Đề xuất chặng lộ trình',
  weakness_analysis: 'Phân tích điểm yếu học viên',
  exercise_generation: 'Sinh bài tập 1-1',
  writing_assessment: 'Chấm bài viết AI',
  speaking_assessment: 'Chấm phát âm & nói AI',
  session_summary: 'Tóm tắt sau buổi học',
  placement_explanation: 'Giải thích xếp lớp đầu vào',
  matching_explanation: 'Gợi ý ghép giáo viên',
  placement_exam_generation: 'Sinh đề kiểm tra đầu vào',
};

export default function AdminAiPage() {
  const pushToast = useUIStore((s) => s.pushToast);

  const [aiStatus, setAiStatus] = useState<ApiAiStatusDto | null>(null);
  const [logs, setLogs] = useState<(ApiAiLogDto & { createdAt?: string })[]>([]);
  const [students, setStudents] = useState<AdminStudentLite[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'proposed' | 'approved' | 'rejected'>(
    'all',
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [runningTask, setRunningTask] = useState<'weakness' | 'path' | null>(null);
  const [decidingId, setDecidingId] = useState('');

  const loadAiWorkspace = useCallback(async () => {
    if (!getAccessToken()) return;
    setLoading(true);
    const [statusRes, logsRes, stuRes] = await Promise.all([
      apiJson<ApiAiStatusDto>('/api/v1/ai/status'),
      apiJson<(ApiAiLogDto & { createdAt?: string })[]>('/api/v1/ai/logs'),
      apiJson<{ items: AdminStudentLite[] }>('/api/v1/students'),
    ]);
    setLoading(false);
    const failed = [statusRes, logsRes, stuRes].find((result) => !result.ok);
    setLoadError(failed && !failed.ok ? failed.message : '');

    if (statusRes.ok) setAiStatus(statusRes.data);
    if (logsRes.ok) setLogs(logsRes.data);
    if (stuRes.ok) {
      setStudents(stuRes.data.items);
      if (!selectedStudentId && stuRes.data.items.length > 0) {
        setSelectedStudentId(stuRes.data.items[0].userId);
      }
    }
  }, [selectedStudentId]);

  useEffect(() => {
    void loadAiWorkspace();
  }, [loadAiWorkspace]);

  const studentNameMap = useMemo(
    () => new Map(students.map((s) => [s.userId, s.user?.fullName ?? s.userId])),
    [students],
  );

  const filteredLogs = useMemo(
    () => (statusFilter === 'all' ? logs : logs.filter((l) => l.status === statusFilter)),
    [logs, statusFilter],
  );

  const proposedCount = useMemo(() => logs.filter((l) => l.status === 'proposed').length, [logs]);
  const approvedCount = useMemo(() => logs.filter((l) => l.status === 'approved').length, [logs]);

  const handleRunAiTask = async (kind: 'weakness' | 'path') => {
    if (!selectedStudentId || !getAccessToken()) return;
    setRunningTask(kind);
    const endpoint =
      kind === 'weakness' ? '/api/v1/ai/weakness-analysis' : '/api/v1/ai/path-proposal';
    const res = await apiJson<ApiAiLogDto>(endpoint, {
      method: 'POST',
      body: JSON.stringify({ studentId: selectedStudentId }),
    });
    setRunningTask(null);

    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa gọi được trợ lý AI', description: res.message });
      return;
    }

    pushToast({
      tone: 'success',
      title:
        kind === 'weakness'
          ? 'AI đã hoàn tất phân tích điểm yếu'
          : 'AI đã tạo đề xuất chặng lộ trình chờ duyệt',
    });
    await loadAiWorkspace();
  };

  const handleDecision = async (logId: string, decision: 'approved' | 'rejected') => {
    if (!getAccessToken()) return;
    setDecidingId(logId);
    const res = await apiJson(`/api/v1/ai/logs/${logId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    setDecidingId('');

    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Cập nhật thất bại', description: res.message });
      return;
    }

    pushToast({
      tone: decision === 'approved' ? 'success' : 'neutral',
      title: decision === 'approved' ? 'Đã duyệt đề xuất AI' : 'Đã từ chối đề xuất AI',
    });
    await loadAiWorkspace();
  };

  return (
    <AdminPage
      title="Trợ lý AI & Kiểm duyệt"
      description="Theo dõi trạng thái mô hình AI, kích hoạt phân tích năng lực học viên và kiểm duyệt các đề xuất AI trước khi áp dụng."
      actions={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void loadAiWorkspace()}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Làm mới
          </Button>
        </>
      }
    >
      {loadError && <ErrorNotice message={loadError} onRetry={() => void loadAiWorkspace()} />}
      <div className="ops-split">
        {/* Left Column: AI Status & Quick Actions */}
        <aside className="ops-surface">
          <div className="ops-section">
            <div className="ops-section-head">
              <h2 className="ops-section-title">
                <Bot size={15} />
                Thông số hệ thống AI
              </h2>
            </div>

            <div className="ops-kv-list">
              <div className="ops-kv-row">
                <span className="ops-kv-lbl">Nhà cung cấp</span>
                <span className="ops-kv-val font-mono">{aiStatus?.provider ?? '—'}</span>
              </div>
              <div className="ops-kv-row">
                <span className="ops-kv-lbl">Mô hình</span>
                <span className="ops-kv-val font-mono">{aiStatus?.model ?? '—'}</span>
              </div>
              <div className="ops-kv-row">
                <span className="ops-kv-lbl">Dự phòng cục bộ</span>
                <span className="ops-kv-val">
                  {aiStatus?.fallbackAvailable ? 'Sẵn sàng' : 'Tắt'}
                </span>
              </div>
              <div className="ops-kv-row">
                <span className="ops-kv-lbl">Chờ kiểm duyệt</span>
                <span className="ops-kv-val font-mono">{proposedCount}</span>
              </div>
              <div className="ops-kv-row">
                <span className="ops-kv-lbl">Đã phê duyệt</span>
                <span className="ops-kv-val font-mono">{approvedCount}</span>
              </div>
            </div>
          </div>

          <div className="ops-section space-y-3">
            <div className="ops-section-head">
              <h2 className="ops-section-title">Chạy phân tích nhanh</h2>
            </div>
            <div>
              <label
                htmlFor="ai-student-select"
                className="block text-xs font-medium text-ink-secondary mb-1"
              >
                Chọn học viên
              </label>
              <select
                id="ai-student-select"
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-[var(--radius-md)] border border-hairline-strong bg-surface-elevated text-xs text-ink"
              >
                {students.map((stu) => (
                  <option key={stu.userId} value={stu.userId}>
                    {stu.user?.fullName ?? stu.userId} (CEFR {stu.currentCefr ?? '—'})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!selectedStudentId || runningTask !== null}
                onClick={() => void handleRunAiTask('weakness')}
              >
                {runningTask === 'weakness' ? 'Đang phân tích...' : 'Phân tích điểm yếu học viên'}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!selectedStudentId || runningTask !== null}
                onClick={() => void handleRunAiTask('path')}
              >
                {runningTask === 'path' ? 'Đang đề xuất...' : 'Đề xuất chặng lộ trình AI'}
              </Button>
            </div>
          </div>
        </aside>

        {/* Right Column: AI Logs & Human-in-the-loop Review */}
        <section className="ops-surface">
          <div className="ops-section">
            <div className="ops-section-head">
              <div>
                <h2 className="ops-section-title">
                  Hàng đợi &amp; Nhật ký đề xuất AI ({filteredLogs.length})
                </h2>
                <div className="ops-section-sub">
                  Mọi gợi ý lộ trình và bài tập từ AI đều qua bước kiểm duyệt của giáo viên/quản trị
                </div>
              </div>
              <div className="ops-pill-group">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'proposed', label: 'Chờ duyệt' },
                    { id: 'approved', label: 'Đã duyệt' },
                    { id: 'rejected', label: 'Từ chối' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`ops-pill-btn ${statusFilter === f.id ? 'ops-pill-btn--active' : ''}`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="text-sm text-ink-secondary py-8 text-center">
                {loading ? 'Đang tải nhật ký AI...' : 'Chưa có đề xuất AI nào phù hợp bộ lọc.'}
              </div>
            ) : (
              <div className="ops-row-list">
                {filteredLogs.map((log) => {
                  const statusTone =
                    log.status === 'approved'
                      ? 'completed'
                      : log.status === 'rejected'
                        ? 'alert'
                        : log.status === 'proposed'
                          ? 'proposed'
                          : 'neutral';
                  const statusLabel =
                    log.status === 'approved'
                      ? 'Đã duyệt'
                      : log.status === 'rejected'
                        ? 'Đã từ chối'
                        : log.status === 'proposed'
                          ? 'Chờ duyệt'
                          : log.status;

                  return (
                    <div key={log.id} className="ops-row">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-ink">
                              {FEATURE_LABELS[log.feature] ?? log.feature}
                            </span>
                            <Badge tone={statusTone}>{statusLabel}</Badge>
                            <span className="text-xs text-ink-muted">
                              Học viên: {studentNameMap.get(log.studentId) ?? log.studentId}
                            </span>
                          </div>
                          <p className="text-xs text-ink-secondary leading-relaxed">
                            {log.summary}
                          </p>
                          <div className="text-[11px] font-mono text-ink-muted">
                            {log.provider} · {log.aiModel}
                            {log.createdAt
                              ? ` · ${new Date(log.createdAt).toLocaleString('vi-VN')}`
                              : ''}
                          </div>
                        </div>

                        {log.status === 'proposed' && (
                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              disabled={decidingId === log.id}
                              onClick={() => void handleDecision(log.id, 'approved')}
                            >
                              <Check size={13} />
                              Duyệt
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={decidingId === log.id}
                              onClick={() => void handleDecision(log.id, 'rejected')}
                            >
                              <X size={13} />
                              Từ chối
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </AdminPage>
  );
}
