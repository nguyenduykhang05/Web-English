import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, RefreshCw, Save, SlidersHorizontal, Users } from 'lucide-react';
import { apiJson, type ApiAuditLogDto, type ApiAiStatusDto } from '@/lib/apiClient';
import { Badge } from '@/components/ui/Badge';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { BankAccountSettings } from '@/components/ui/BankAccountSettings';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import {
  AdminPage,
  AdminSection,
  AdminTabs,
  AdminPager,
  AdminEmpty,
  adminDate,
} from '@/components/admin/AdminWorkspace';

const POLICY_FIELDS = [
  {
    key: 'policies.cancelFreeHours',
    field: 'hours',
    label: 'Hạn hủy miễn phí trước giờ học',
    unit: 'giờ',
    initial: 12,
    min: 1,
    max: 72,
  },
  {
    key: 'policies.rescheduleFreeHours',
    field: 'hours',
    label: 'Hạn đổi lịch trước giờ học',
    unit: 'giờ',
    initial: 12,
    min: 1,
    max: 72,
  },
  {
    key: 'policies.noShowMinutes',
    field: 'minutes',
    label: 'Chờ trước khi xác định vắng mặt',
    unit: 'phút',
    initial: 10,
    min: 1,
    max: 30,
  },
  {
    key: 'policies.reportDueHours',
    field: 'hours',
    label: 'Hạn giáo viên nộp nhận xét sau buổi',
    unit: 'giờ',
    initial: 24,
    min: 6,
    max: 72,
  },
  {
    key: 'policies.defaultMaxStudentsPerTeacher',
    field: 'count',
    label: 'Số học viên tối đa mặc định cho giáo viên mới',
    unit: 'học viên',
    initial: 20,
    min: 1,
    max: 50,
  },
  {
    key: 'policies.enrollmentHoldMinutes',
    field: 'minutes',
    label: 'Thời gian giữ chỗ chờ thanh toán',
    unit: 'phút',
    initial: 30,
    min: 5,
    max: 1440,
  },
  {
    key: 'policies.skillEmaAlpha',
    field: 'alpha',
    label: 'Trọng số của đánh giá kỹ năng mới',
    unit: '0,05–1',
    initial: 0.3,
    min: 0.05,
    max: 1,
    step: 0.05,
  },
];
const LEARNING_FIELDS = [
  {
    key: 'defaultSessions',
    label: 'Số buổi phân bổ ban đầu khi chưa có gói',
    initial: 12,
    min: 4,
    max: 60,
  },
  { key: 'sessionsPerWeek', label: 'Nhịp học mặc định mỗi tuần', initial: 2, min: 1, max: 7 },
  { key: 'remedialSessions', label: 'Số buổi đề xuất củng cố', initial: 2, min: 1, max: 20 },
  { key: 'masteryThreshold', label: 'Điểm tối thiểu để đạt chặng', initial: 75, min: 50, max: 95 },
  {
    key: 'minEvidenceForCompletion',
    label: 'Số đánh giá tối thiểu để xác nhận đạt',
    initial: 2,
    min: 2,
    max: 10,
  },
  { key: 'evidenceMaxAgeDays', label: 'Hiệu lực đánh giá (ngày)', initial: 90, min: 14, max: 365 },
  {
    key: 'sessionsPerCefrStep',
    label: 'Buổi phân bổ ban đầu cho mỗi mức CEFR',
    initial: 6,
    min: 2,
    max: 30,
  },
  {
    key: 'trendWindow',
    label: 'Số buổi gần nhất để theo dõi tốc độ học',
    initial: 5,
    min: 3,
    max: 15,
  },
  {
    key: 'maxEstimatedSessions',
    label: 'Giới hạn số buổi dự phóng',
    initial: 60,
    min: 12,
    max: 200,
  },
  {
    key: 'minHomeworkForAdjustment',
    label: 'Số bài trước khi đề xuất điều chỉnh',
    initial: 3,
    min: 2,
    max: 10,
  },
];
const ENTITIES: Record<string, string> = {
  Setting: 'Cài đặt',
  Payment: 'Thanh toán',
  Invoice: 'Hóa đơn',
  Enrollment: 'Gói đăng ký',
  TeacherApplication: 'Hồ sơ giáo viên',
  TeacherPayroll: 'Bảng công',
  QualityAlert: 'Chất lượng giảng dạy',
  PlacementSubmission: 'Bài kiểm tra đầu vào',
  StudentProfile: 'Hồ sơ học viên',
  Session: 'Buổi học',
  Course: 'Khóa học',
  CoursePackage: 'Gói học',
  LearningPath: 'Lộ trình',
};
const ACTIONS: Record<string, string> = {
  'setting.updated': 'Cập nhật cài đặt',
  'payment.confirmed': 'Xác nhận học phí',
  'invoice.refunded': 'Ghi nhận hoàn tiền',
  'teacher.application_reviewed': 'Xét duyệt hồ sơ giáo viên',
  'teacher.profile_updated': 'Cập nhật giáo viên',
  'payroll.generated': 'Tổng hợp bảng công',
  'payroll.adjusted': 'Điều chỉnh thù lao',
  'payroll.approved': 'Duyệt bảng công',
  'payroll.paid': 'Ghi nhận chi trả',
  'student.profile_updated': 'Cập nhật hồ sơ học viên',
  'course.updated': 'Cập nhật khóa học',
  'course.created': 'Tạo khóa học',
  'package.created': 'Tạo gói học',
  'package.updated': 'Cập nhật gói học',
  'placement.assigned': 'Phân công chấm bài',
  'quality_alert.updated': 'Xử lý vấn đề giảng dạy',
};

export default function AdminSettingsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (
    ['rules', 'bank', 'history'].includes(params.get('tab') || '') ? params.get('tab') : 'rules'
  ) as 'rules' | 'bank' | 'history';
  const [values, setValues] = useState<Record<string, number>>({});
  const [baseline, setBaseline] = useState('');
  const [learning, setLearning] = useState<Record<string, unknown>>({});
  const [logs, setLogs] = useState<ApiAuditLogDto[]>([]);
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState('');
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [aiStatus, setAiStatus] = useState<ApiAiStatusDto | null>(null);
  const [aiStatusError, setAiStatusError] = useState('');
  const pushToast = useUIStore((state) => state.pushToast);
  const loadSettings = useCallback(async () => {
    setLoading(true);
    const result = await apiJson<Record<string, Record<string, unknown>>>('/api/v1/settings');
    if (result.ok) {
      const next = Object.fromEntries([
        ...POLICY_FIELDS.map((field) => [
          field.key,
          Number(result.data[field.key]?.[field.field] ?? field.initial),
        ]),
        ...LEARNING_FIELDS.map((field) => [
          field.key,
          Number(result.data['policies.learning']?.[field.key] ?? field.initial),
        ]),
      ]);
      setValues(next);
      setBaseline(JSON.stringify(next));
      setLearning(result.data['policies.learning'] || {});
      setReady(true);
      setError('');
    } else setError(result.message);
    setLoading(false);
  }, []);
  const loadLogs = useCallback(async () => {
    setLoading(true);
    const query = new URLSearchParams({ page: String(page), limit: '20' });
    if (entity) query.set('entity', entity);
    const result = await apiJson<{ items: ApiAuditLogDto[]; meta: { total: number } }>(
      '/api/v1/settings/audit-logs?' + query,
    );
    if (result.ok) {
      setLogs(result.data.items);
      setTotal(result.data.meta.total);
      setError('');
    } else setError(result.message);
    setLoading(false);
  }, [page, entity]);
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);
  useEffect(() => {
    let active = true;
    void apiJson<ApiAiStatusDto>('/api/v1/ai/status').then((result) => {
      if (!active) return;
      if (result.ok) setAiStatus(result.data);
      else setAiStatusError(result.message);
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (tab === 'history') void loadLogs();
  }, [tab, loadLogs]);
  const dirty = ready && JSON.stringify(values) !== baseline;
  const save = async () => {
    if (!ready || saving || !dirty) return;
    setSaving(true);
    const updates = [
      ...POLICY_FIELDS.map((field) => ({
        key: field.key,
        value: { [field.field]: values[field.key] },
      })),
      {
        key: 'policies.learning',
        value: {
          ...learning,
          ...Object.fromEntries(LEARNING_FIELDS.map((field) => [field.key, values[field.key]])),
        },
      },
    ];
    const result = await apiJson('/api/v1/settings/batch', {
      method: 'PUT',
      body: JSON.stringify({ updates }),
    });
    setSaving(false);
    if (result.ok) {
      setBaseline(JSON.stringify(values));
      pushToast({
        tone: 'success',
        title: 'Đã lưu toàn bộ quy định',
        description: 'Các thay đổi đã được ghi vào lịch sử hoạt động.',
      });
    } else
      pushToast({ tone: 'danger', title: 'Chưa lưu được quy định', description: result.message });
  };

  const renderPolicyField = (field: (typeof POLICY_FIELDS)[number]) => (
    <label className="admin-policy-row" key={field.key}>
      <span>{field.label}</span>
      <span className="admin-policy-input">
        <input
          type="number"
          required
          aria-label={field.label}
          disabled={!ready || saving}
          min={field.min}
          max={field.max}
          step={field.step || 1}
          value={values[field.key] ?? ''}
          onChange={(e) =>
            setValues((previous) => ({
              ...previous,
              [field.key]: Number(e.target.value),
            }))
          }
        />
        <span aria-hidden="true">{field.unit}</span>
      </span>
    </label>
  );
  return (
    <AdminPage
      title="Cài đặt & lịch sử"
      description="Quản lý chính sách vận hành và tra cứu ai đã thay đổi dữ liệu."
      actions={
        <Button
          variant="secondary"
          disabled={loading || saving || dirty}
          onClick={() => void (tab === 'history' ? loadLogs() : loadSettings())}
        >
          <RefreshCw size={15} />
          Cập nhật
        </Button>
      }
    >
      {error && (
        <ErrorNotice
          message={error}
          onRetry={() => void (tab === 'history' ? loadLogs() : loadSettings())}
        />
      )}
      <AdminSection>
        <AdminTabs
          value={tab}
          onChange={(value) => setParams({ tab: value })}
          label="Cài đặt hệ thống"
          items={[
            { value: 'rules', label: 'Quy định đào tạo' },
            { value: 'bank', label: 'Tài khoản nhận học phí' },
            { value: 'history', label: 'Lịch sử hoạt động' },
          ]}
        />
        {tab === 'rules' &&
          (loading && !ready ? (
            <div className="admin-body">
              <LoadingSkeleton rows={5} />
            </div>
          ) : (
            <form
              className="admin-form admin-settings-form"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <section className="admin-integration-status">
                <div>
                  <h2>Trạng thái kết nối AI</h2>
                  {aiStatus ? (
                    <p>
                      {aiStatus.provider} · {aiStatus.model}
                      {aiStatus.fallbackAvailable ? ' · Có chế độ dự phòng cục bộ' : ''}
                    </p>
                  ) : (
                    <p>{aiStatusError || 'Đang kiểm tra kết nối…'}</p>
                  )}
                </div>
                {aiStatus && (
                  <Badge tone={aiStatus.configured ? 'completed' : 'neutral'}>
                    {aiStatus.configured ? 'Đã cấu hình' : 'Chưa kết nối nhà cung cấp'}
                  </Badge>
                )}
              </section>
              <div className="admin-settings-group">
                <div className="admin-settings-intro">
                  <CalendarDays size={27} strokeWidth={1.4} aria-hidden="true" />
                  <h2>Lịch học & vận hành</h2>
                  <p>Giới hạn thời gian áp dụng cho việc hủy, đổi lịch và xác nhận vắng mặt.</p>
                </div>
                <div className="admin-policy-fields">
                  {POLICY_FIELDS.slice(0, 3).map(renderPolicyField)}
                </div>
              </div>
              <div className="admin-settings-group">
                <div className="admin-settings-intro">
                  <Users size={27} strokeWidth={1.4} aria-hidden="true" />
                  <h2>Giảng dạy & đăng ký</h2>
                  <p>Quy định về nhận xét, khả năng tiếp nhận học viên và giữ chỗ thanh toán.</p>
                </div>
                <div className="admin-policy-fields">
                  {POLICY_FIELDS.slice(3, 6).map(renderPolicyField)}
                </div>
              </div>
              <div className="admin-settings-group">
                <div className="admin-settings-intro">
                  <SlidersHorizontal size={27} strokeWidth={1.4} aria-hidden="true" />
                  <h2>Đánh giá & lộ trình</h2>
                  <p>
                    Điều chỉnh cách tổng hợp năng lực. Kết quả đánh giá thực tế là căn cứ cập nhật.
                  </p>
                </div>
                <div className="admin-policy-fields">
                  {POLICY_FIELDS.slice(6).map(renderPolicyField)}
                  <details className="admin-learning-policy">
                    <summary>Quy định đánh giá & phân bổ lộ trình</summary>
                    <p className="admin-review-copy">
                      Phân bổ là đề xuất cần được duyệt. Dự phóng tiến bộ cần có kết quả đánh giá
                      thực tế.
                    </p>
                    {LEARNING_FIELDS.map((field) => (
                      <label className="admin-policy-row" key={field.key}>
                        <span>{field.label}</span>
                        <input
                          type="number"
                          required
                          aria-label={field.label}
                          disabled={!ready || saving}
                          min={field.min}
                          max={field.max}
                          value={values[field.key] ?? ''}
                          onChange={(e) =>
                            setValues((previous) => ({
                              ...previous,
                              [field.key]: Number(e.target.value),
                            }))
                          }
                        />
                      </label>
                    ))}
                  </details>
                </div>
              </div>
              <div className="admin-dialog-actions">
                <span className="admin-review-copy">
                  {dirty
                    ? 'Có thay đổi chưa lưu'
                    : ready
                      ? 'Đang sử dụng quy định đã lưu'
                      : 'Chưa tải được cài đặt'}
                </span>
                <Button type="submit" disabled={!dirty || saving || !ready}>
                  <Save size={15} />
                  {saving ? 'Đang lưu…' : 'Lưu quy định'}
                </Button>
              </div>
            </form>
          ))}
        {tab === 'bank' && (
          <div className="admin-body">
            <BankAccountSettings />
            <details className="admin-bank-connection">
              <summary className="admin-link">Kết nối đối soát ngân hàng tự động</summary>
              <p className="admin-review-copy">
                Địa chỉ nhận thông báo giao dịch từ dịch vụ ngân hàng. Nội dung chuyển khoản cần có
                mã hóa đơn WE-INV-…
              </p>
              <dl className="admin-dialog-summary">
                <div>
                  <dt>Địa chỉ nhận (POST)</dt>
                  <dd>
                    <code>
                      {typeof window !== 'undefined' ? window.location.origin : ''}
                      /api/v1/payments/bank-webhook
                    </code>
                  </dd>
                </div>
                <div>
                  <dt>Xác thực</dt>
                  <dd>
                    <code>x-webhook-secret: &lt;BANK_WEBHOOK_SECRET&gt;</code>
                  </dd>
                </div>
              </dl>
            </details>
          </div>
        )}
        {tab === 'history' && (
          <>
            <header className="admin-section-heading">
              <div>
                <h2>Lịch sử hoạt động</h2>
                <p>Tra cứu thao tác theo thời gian và người thực hiện.</p>
              </div>
            </header>
            <div className="admin-toolbar">
              <select
                aria-label="Nhóm lịch sử hoạt động"
                value={entity}
                onChange={(e) => {
                  setEntity(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả nhóm nghiệp vụ</option>
                {Object.entries(ENTITIES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <span className="admin-review-copy">{total} hoạt động được ghi nhận</span>
            </div>
            {loading ? (
              <div className="admin-body">
                <LoadingSkeleton rows={4} />
              </div>
            ) : !logs.length ? (
              <AdminEmpty title="Chưa có hoạt động phù hợp" />
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Người thực hiện</th>
                      <th>Thao tác</th>
                      <th>Nội dung</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => (
                      <tr key={log.id}>
                        <td className="admin-number">{adminDate(log.createdAt)}</td>
                        <td>
                          {log.actorName ||
                            (log.actorId
                              ? 'Tài khoản không còn trong hệ thống'
                              : 'Hệ thống tự động')}
                        </td>
                        <td>
                          <strong>{ACTIONS[log.action] || 'Thao tác hệ thống'}</strong>
                          <small>{ENTITIES[log.entity] || log.entity}</small>
                        </td>
                        <td>
                          <details>
                            <summary className="admin-link">Xem thay đổi</summary>
                            <div className="admin-audit-detail">
                              <p>Loại thao tác: {log.action}</p>
                              <p>Mã bản ghi: {log.entityId || 'Chưa có'}</p>
                              {log.before && (
                                <>
                                  <strong>Trước thay đổi</strong>
                                  <pre>{JSON.stringify(log.before, null, 2)}</pre>
                                </>
                              )}
                              {log.after && (
                                <>
                                  <strong>Sau thay đổi</strong>
                                  <pre>{JSON.stringify(log.after, null, 2)}</pre>
                                </>
                              )}
                            </div>
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <AdminPager
              page={page}
              total={total}
              limit={20}
              onChange={setPage}
              disabled={loading}
            />
          </>
        )}
      </AdminSection>
    </AdminPage>
  );
}
