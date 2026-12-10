import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, RefreshCw } from 'lucide-react';
import { apiJson, ensureAdminSession, getAccessToken } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { AdminStudentLearningPanel } from '@/components/admin/AdminStudentLearningPanel';
import {
  AdminPage,
  AdminSection,
  AdminSearch,
  AdminPager,
  AdminEmpty,
  AdminProfileHeading,
  GOAL_NAMES,
  LIFECYCLE_NAMES,
  adminDate,
} from '@/components/admin/AdminWorkspace';

export interface StudentItem {
  id: string;
  userId: string;
  user: { fullName: string; email: string; phone?: string; timezone?: string; locale?: string };
  currentCefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | null;
  measuredSkills?: string[];
  goal?: { goalType: string; targetScore?: string; deadline?: string };
  lifecycleStatus: 'lead' | 'trial' | 'active' | 'paused' | 'completed' | 'churned';
  remainingSessions: number;
  skillScores?: Partial<
    Record<
      'listening' | 'speaking' | 'reading' | 'writing' | 'vocabulary' | 'grammar' | 'pronunciation',
      number
    >
  >;
  occupation?: string;
  isMinor?: boolean;
  guardian?: { fullName: string; phone: string; email?: string; relationship?: string };
  internalNotes?: string;
  createdAt?: string;
}
const SKILL_NAMES = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
  vocabulary: 'Từ vựng',
  grammar: 'Ngữ pháp',
  pronunciation: 'Phát âm',
};

export default function AdminStudentsPage() {
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') || '');
  const [cefr, setCefr] = useState('');
  const [goal, setGoal] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<StudentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<StudentItem | null>(null);
  const [guardianLink, setGuardianLink] = useState('');
  const [creatingGuardianLink, setCreatingGuardianLink] = useState(false);
  const [nextStatus, setNextStatus] = useState('');
  const pushToast = useUIStore((state) => state.pushToast);
  const load = useCallback(async () => {
    setLoading(true);
    const filters = new URLSearchParams({ page: String(page), limit: '20' });
    if (query.trim()) filters.set('q', query.trim());
    if (cefr) filters.set('currentCefr', cefr);
    if (goal) filters.set('goalType', goal);
    if (status) filters.set('lifecycleStatus', status);
    const result = await apiJson<{ items: StudentItem[]; meta: { total: number } }>(
      '/api/v1/students?' + filters,
    );
    if (result.ok) {
      setItems(result.data.items);
      setTotal(result.data.meta.total);
      setError('');
    } else setError(result.message);
    setLoading(false);
  }, [query, cefr, goal, status, page]);
  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 200);
    return () => clearTimeout(timer);
  }, [load]);
  const exportCsv = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await ensureAdminSession();
      const result = await fetch('/api/v1/students/export/csv', {
        headers: { Authorization: 'Bearer ' + getAccessToken() },
      });
      if (!result.ok) throw new Error('Không tải được danh sách học viên.');
      const url = URL.createObjectURL(await result.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'hoc-vien.csv';
      anchor.click();
      URL.revokeObjectURL(url);
      pushToast({ tone: 'success', title: 'Đã xuất danh sách học viên đầy đủ' });
    } catch {
      pushToast({
        tone: 'danger',
        title: 'Xuất dữ liệu thất bại',
        description: 'Chưa tải được dữ liệu từ máy chủ. Vui lòng thử lại.',
      });
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!selected || busy || nextStatus === selected.lifecycleStatus) return;
    setBusy(true);
    const result = await apiJson<StudentItem>('/api/v1/students/' + selected.userId, {
      method: 'PATCH',
      body: JSON.stringify({ lifecycleStatus: nextStatus }),
    });
    setBusy(false);
    if (result.ok) {
      setSelected(result.data);
      pushToast({ tone: 'success', title: 'Đã cập nhật trạng thái hồ sơ' });
      await load();
    } else pushToast({ tone: 'danger', title: 'Chưa cập nhật được', description: result.message });
  };
  const createGuardianLink = async () => {
    if (!selected || creatingGuardianLink) return;
    setCreatingGuardianLink(true);
    const result = await apiJson<{ token: string; shareUrl: string }>(
      '/api/v1/students/' + selected.userId + '/guardian-link',
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
    setCreatingGuardianLink(false);
    if (!result.ok) {
      pushToast({
        tone: 'danger',
        title: 'Chưa tạo được liên kết báo cáo',
        description: result.message,
      });
      return;
    }
    setGuardianLink(
      new URL('/parent/' + encodeURIComponent(result.data.token), window.location.origin).href,
    );
  };
  return (
    <AdminPage
      title="Hồ sơ học viên"
      description="Tra cứu mục tiêu, năng lực đã được đánh giá và số buổi học còn lại."
      actions={
        <>
          <Button variant="secondary" disabled={loading} onClick={() => void load()}>
            <RefreshCw size={15} />
            Cập nhật
          </Button>
          <Button variant="secondary" disabled={busy || loading} onClick={() => void exportCsv()}>
            <Download size={15} />
            Xuất danh sách
          </Button>
        </>
      }
    >
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <AdminSection
        title="Danh sách học viên"
        description="Kết quả tìm kiếm lấy từ toàn bộ hồ sơ, không giới hạn ở danh sách đang hiển thị."
        actions={<Badge tone="neutral">{loading ? 'Đang tải…' : total + ' kết quả'}</Badge>}
      >
        <div className="admin-toolbar">
          <AdminSearch
            value={query}
            onChange={(value) => {
              setQuery(value);
              setPage(1);
            }}
            label="Tìm học viên"
            placeholder="Họ tên, email hoặc số điện thoại…"
          />
          <select
            aria-label="Lọc trình độ"
            value={cefr}
            onChange={(e) => {
              setCefr(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Mọi trình độ</option>
            {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <select
            aria-label="Lọc mục tiêu"
            value={goal}
            onChange={(e) => {
              setGoal(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Mọi mục tiêu</option>
            {Object.entries(GOAL_NAMES).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Lọc trạng thái học viên"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Mọi trạng thái</option>
            {Object.entries(LIFECYCLE_NAMES).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          {(query || cefr || goal || status) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setQuery('');
                setCefr('');
                setGoal('');
                setStatus('');
                setPage(1);
              }}
            >
              Xóa bộ lọc
            </Button>
          )}
        </div>
        {loading ? (
          <div className="admin-body">
            <LoadingSkeleton rows={5} />
          </div>
        ) : !items.length ? (
          <AdminEmpty
            title="Không tìm thấy học viên phù hợp"
            description="Thử thay đổi từ khóa hoặc bỏ bớt bộ lọc."
          />
        ) : (
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Học viên</th>
                  <th>Mục tiêu</th>
                  <th>Trình độ hiện tại</th>
                  <th>Buổi còn lại</th>
                  <th>Trạng thái hồ sơ</th>
                  <th className="admin-row-actions">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="admin-person">
                        <span className="admin-person-mark">{item.user.fullName.charAt(0)}</span>
                        <div>
                          <strong>{item.user.fullName}</strong>
                          <small>{item.user.email}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      {item.goal
                        ? GOAL_NAMES[item.goal.goalType] || item.goal.goalType
                        : 'Chưa chọn mục tiêu'}
                      <small>{item.goal?.targetScore}</small>
                    </td>
                    <td>
                      {item.currentCefr ? (
                        <Badge tone="confirmed">{item.currentCefr}</Badge>
                      ) : (
                        <small>Chưa đánh giá</small>
                      )}
                    </td>
                    <td className="admin-number">{item.remainingSessions}</td>
                    <td>
                      <Badge
                        tone={
                          item.lifecycleStatus === 'active'
                            ? 'completed'
                            : item.lifecycleStatus === 'trial'
                              ? 'proposed'
                              : 'neutral'
                        }
                      >
                        {LIFECYCLE_NAMES[item.lifecycleStatus] || item.lifecycleStatus}
                      </Badge>
                    </td>
                    <td className="admin-row-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSelected(item);
                          setGuardianLink('');
                          setNextStatus(item.lifecycleStatus);
                        }}
                      >
                        Xem hồ sơ
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <AdminPager page={page} total={total} limit={20} onChange={setPage} disabled={loading} />
      </AdminSection>
      <Modal
        open={Boolean(selected)}
        onClose={() => {
          if (!busy) setSelected(null);
        }}
        title="Hồ sơ & năng lực học viên"
        maxWidthClass="max-w-2xl"
      >
        {selected && (
          <form
            className="admin-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <AdminProfileHeading
              name={selected.user.fullName}
              email={selected.user.email}
              detail={selected.currentCefr || 'Chưa đánh giá'}
            />
            <dl className="admin-dialog-summary">
              {[
                ['Điện thoại', selected.user.phone || 'Chưa cung cấp'],
                [
                  'Mục tiêu học',
                  selected.goal
                    ? (GOAL_NAMES[selected.goal.goalType] || selected.goal.goalType) +
                      (selected.goal.targetScore ? ' · ' + selected.goal.targetScore : '')
                    : 'Chưa chọn',
                ],
                [
                  'Ngày mục tiêu',
                  selected.goal?.deadline
                    ? adminDate(selected.goal.deadline, false)
                    : 'Chưa xác định',
                ],
                ['Trình độ đã đánh giá', selected.currentCefr || 'Chưa có kết quả'],
                ['Số buổi còn lại', selected.remainingSessions + ' buổi'],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <section>
              <h3 className="font-semibold mb-3">Năng lực theo từng kỹ năng</h3>
              <div className="admin-skill-list">
                {Object.entries(SKILL_NAMES).map(([key, label]) => {
                  const score = selected.skillScores?.[key as keyof typeof selected.skillScores];
                  const measured =
                    selected.measuredSkills?.includes(key) && typeof score === 'number';
                  return (
                    <div key={key}>
                      <span>{label}</span>
                      {measured ? (
                        <>
                          <progress max={100} value={score} aria-label={label} />
                          <strong>{score}/100</strong>
                        </>
                      ) : (
                        <small>Chưa đánh giá</small>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
            {selected.isMinor && (
              <section>
                <h3 className="font-semibold mb-2">Người giám hộ</h3>
                <p className="admin-review-copy">
                  {selected.guardian?.fullName || 'Chưa có thông tin'}
                  {selected.guardian?.phone ? ' · ' + selected.guardian.phone : ''}
                  {selected.guardian?.email ? ' · ' + selected.guardian.email : ''}
                </p>
              </section>
            )}
            <AdminStudentLearningPanel studentId={selected.userId} />
            <section className="admin-form">
              <h3>Báo cáo dành cho phụ huynh</h3>
              <Button
                variant="secondary"
                disabled={creatingGuardianLink}
                onClick={() => void createGuardianLink()}
              >
                {creatingGuardianLink ? 'Đang tạo…' : 'Tạo liên kết báo cáo phụ huynh'}
              </Button>
              {guardianLink && (
                <div className="admin-form">
                  <label>
                    Liên kết báo cáo
                    <input
                      readOnly
                      value={guardianLink}
                      onFocus={(event) => event.target.select()}
                    />
                  </label>
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(guardianLink);
                        pushToast({ tone: 'success', title: 'Đã sao chép liên kết báo cáo' });
                      } catch {
                        pushToast({
                          tone: 'danger',
                          title: 'Chưa sao chép được',
                          description: 'Bạn có thể chọn và sao chép liên kết trong ô bên trên.',
                        });
                      }
                    }}
                  >
                    Sao chép liên kết
                  </Button>
                </div>
              )}
            </section>
            <label>
              Trạng thái hồ sơ
              <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                {Object.entries(LIFECYCLE_NAMES).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
              <small>
                Thay đổi phân loại hồ sơ không tự hủy lịch, hoàn tiền hoặc thay đổi gói học.
              </small>
            </label>
            <div className="admin-dialog-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setSelected(null)}>
                Đóng
              </Button>
              <Button type="submit" disabled={busy || nextStatus === selected.lifecycleStatus}>
                {busy ? 'Đang lưu…' : 'Lưu trạng thái hồ sơ'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </AdminPage>
  );
}
