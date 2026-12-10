import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { apiJson, type ApiSessionDto } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import {
  AdminTeacherReassignment,
  type ReassignmentTarget,
} from '@/components/admin/AdminTeacherReassignment';
import { useUIStore } from '@/stores/useUIStore';
import {
  AdminPage,
  AdminSection,
  AdminTabs,
  AdminSearch,
  AdminPager,
  AdminEmpty,
  AdminSessionTime,
  SESSION_NAMES,
  adminDate,
} from '@/components/admin/AdminWorkspace';

type View = 'upcoming' | 'today' | 'history' | 'all';
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export default function AdminSchedulePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab');
  const view: View = tab === 'today' || tab === 'history' || tab === 'all' ? tab : 'upcoming';
  const [items, setItems] = useState<ApiSessionDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [date, setDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ApiSessionDto | null>(null);
  const [reassign, setReassign] = useState<ReassignmentTarget | null>(null);
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const pushToast = useUIStore((state) => state.pushToast);
  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      page: String(page),
      limit: '20',
      view: date || view === 'today' ? 'all' : view,
    });
    if (query.trim()) params.set('q', query.trim());
    if (status) params.set('status', status);
    const chosen = date || (view === 'today' ? today() : '');
    if (chosen) {
      params.set('from', new Date(chosen + 'T00:00:00+07:00').toISOString());
      params.set('to', new Date(chosen + 'T23:59:59.999+07:00').toISOString());
    }
    const response = await apiJson<{ items: ApiSessionDto[]; meta: { total: number } }>(
      '/api/v1/sessions?' + params,
    );
    if (response.ok) {
      setItems(response.data.items);
      setTotal(response.data.meta.total);
      setError('');
    } else setError(response.message);
    setLoading(false);
  }, [view, query, status, date, page]);
  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 200);
    return () => clearTimeout(timer);
  }, [load]);
  const handleCancel = async () => {
    if (!selected || busy || reason.trim().length < 3) return;
    setBusy(true);
    const response = await apiJson('/api/v1/sessions/' + selected.id + '/cancel', {
      method: 'POST',
      body: JSON.stringify({ reason: reason.trim() }),
    });
    setBusy(false);
    if (response.ok) {
      setSelected(null);
      pushToast({ tone: 'success', title: 'Đã hủy lịch và cập nhật quyền lợi buổi học' });
      await load();
    } else setFormError(response.message);
  };
  const canCancel = selected?.status === 'scheduled' && Date.parse(selected.startAt) > Date.now();
  return (
    <AdminPage
      title="Lịch học toàn trung tâm"
      description="Theo dõi lịch theo giáo viên, học viên và trạng thái. Thời gian hiển thị theo giờ Việt Nam."
      actions={
        <Button variant="secondary" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={15} />
          Cập nhật lịch
        </Button>
      }
    >
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <AdminSection>
        <AdminTabs
          value={view}
          onChange={(value) => {
            setSearchParams({ tab: value });
            setDate('');
            setStatus('');
            setPage(1);
          }}
          label="Khoảng thời gian lịch học"
          items={[
            { value: 'upcoming', label: 'Sắp diễn ra' },
            { value: 'today', label: 'Hôm nay' },
            { value: 'history', label: 'Lịch sử buổi học' },
            { value: 'all', label: 'Tất cả' },
          ]}
        />
        <div className="admin-toolbar">
          <AdminSearch
            value={query}
            onChange={(value) => {
              setQuery(value);
              setPage(1);
            }}
            label="Tìm buổi học"
            placeholder="Tên giáo viên, học viên hoặc nội dung buổi học…"
          />
          <input
            aria-label="Lọc theo ngày học"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setPage(1);
            }}
          />
          <select
            aria-label="Trạng thái buổi học"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(SESSION_NAMES).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          {(query || status || date) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuery('');
                setStatus('');
                setDate('');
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
            title="Không có buổi học phù hợp"
            description="Lịch xuất hiện sau khi đặt buổi học thành công hoặc yêu cầu lịch được giáo viên xác nhận."
          />
        ) : (
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Nội dung buổi học</th>
                  <th>Giáo viên / Học viên</th>
                  <th>Trạng thái</th>
                  <th className="admin-row-actions">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="admin-number">
                      <AdminSessionTime
                        startAt={item.startAt}
                        durationMinutes={item.durationMinutes}
                        isTrial={item.isTrial}
                      />
                    </td>
                    <td>
                      <strong>{item.title}</strong>
                      <small>Mã phòng: {item.roomCode}</small>
                    </td>
                    <td>
                      <strong>{item.teacherName || 'Chưa có tên giáo viên'}</strong>
                      <small>{item.studentName || 'Chưa có tên học viên'}</small>
                    </td>
                    <td>
                      <Badge
                        tone={
                          item.status === 'completed'
                            ? 'completed'
                            : item.status === 'in_progress'
                              ? 'proposed'
                              : item.status === 'scheduled'
                                ? 'confirmed'
                                : 'neutral'
                        }
                      >
                        {SESSION_NAMES[item.status] || item.status}
                      </Badge>
                    </td>
                    <td className="admin-row-actions">
                      {item.status === 'scheduled' && Date.parse(item.startAt) > Date.now() && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setReassign({
                              kind: 'session',
                              id: item.id,
                              title: item.title,
                              teacherId: item.teacherId,
                              teacherName: item.teacherName,
                            })
                          }
                        >
                          Đổi giáo viên
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSelected(item);
                          setCancel(false);
                          setReason('');
                          setFormError('');
                        }}
                      >
                        Chi tiết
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
      {reassign && (
        <AdminTeacherReassignment
          target={reassign}
          onClose={() => setReassign(null)}
          onChanged={() => void load()}
        />
      )}
      <Modal
        open={Boolean(selected)}
        onClose={() => {
          if (!busy) setSelected(null);
        }}
        title={cancel ? 'Hủy buổi học' : 'Thông tin buổi học'}
      >
        {selected && (
          <form
            className="admin-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleCancel();
            }}
          >
            <dl className="admin-dialog-summary">
              {[
                ['Nội dung', selected.title],
                ['Giáo viên', selected.teacherName || 'Chưa có thông tin'],
                ['Học viên', selected.studentName || 'Chưa có thông tin'],
                ['Bắt đầu', adminDate(selected.startAt)],
                ['Kết thúc', adminDate(selected.endAt)],
                ['Trạng thái', SESSION_NAMES[selected.status] || selected.status],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {!cancel && (
              <p className="admin-note">
                Phòng học dành riêng cho giáo viên và học viên được phân công. Quản trị viên theo
                dõi và hỗ trợ lịch tại đây.
              </p>
            )}
            {cancel && (
              <>
                <p className="admin-note">
                  Khung giờ sẽ được mở lại. Hệ thống ghi nhận lý do và áp dụng chính sách quyền lợi
                  buổi học của gói.
                </p>
                <label>
                  Lý do hủy
                  <textarea
                    required
                    minLength={3}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
              </>
            )}
            {formError && (
              <p className="admin-error" role="alert">
                {formError}
              </p>
            )}
            <div className="admin-dialog-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setSelected(null)}>
                Đóng
              </Button>
              {canCancel &&
                (cancel ? (
                  <Button
                    variant="danger"
                    type="submit"
                    disabled={busy || reason.trim().length < 3}
                  >
                    {busy ? 'Đang hủy…' : 'Xác nhận hủy buổi học'}
                  </Button>
                ) : (
                  <Button variant="danger" onClick={() => setCancel(true)}>
                    Hủy lịch này
                  </Button>
                ))}
            </div>
            {!cancel && (
              <Link
                className="admin-link"
                to={'/admin/students?q=' + encodeURIComponent(selected.studentName || '')}
              >
                Tra cứu hồ sơ học viên →
              </Link>
            )}
          </form>
        )}
      </Modal>
    </AdminPage>
  );
}
