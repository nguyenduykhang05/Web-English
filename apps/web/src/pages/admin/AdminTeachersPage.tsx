import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MailPlus, RefreshCw } from 'lucide-react';
import { apiJson, type ApiTeacherDto } from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { TeacherQualityPanel } from '@/components/ui/TeacherQualityPanel';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { AdminPayrollPanel } from '@/components/admin/AdminPayrollPanel';
import {
  AdminPage,
  AdminSection,
  AdminTabs,
  AdminSearch,
  AdminPager,
  AdminEmpty,
  AdminQueueHeading,
  AdminProfileHeading,
  GOAL_NAMES,
  adminDate,
} from '@/components/admin/AdminWorkspace';

interface Application {
  _id: string;
  teacherId: { _id: string; fullName: string; email: string } | null;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: string;
  decidedAt?: string;
  note?: string;
  profile: {
    bio: string;
    certifications: string[];
    specialties: string[];
    cefrLevels: string[];
    education: string;
    experienceYears: number;
  };
}
type Tab = 'reviews' | 'roster' | 'quality' | 'payroll';

export default function AdminTeachersPage() {
  const [params, setParams] = useSearchParams();
  const tab = (
    ['reviews', 'roster', 'quality', 'payroll'].includes(params.get('tab') || '')
      ? params.get('tab')
      : 'reviews'
  ) as Tab;
  const [items, setItems] = useState<ApiTeacherDto[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [review, setReview] = useState<Application | null>(null);
  const [decision, setDecision] = useState<'approved' | 'rejected'>('approved');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [editing, setEditing] = useState<ApiTeacherDto | null>(null);
  const [pay, setPay] = useState(0);
  const [capacity, setCapacity] = useState(20);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const pushToast = useUIStore((state) => state.pushToast);
  const load = useCallback(async () => {
    setLoading(true);
    const [teachers, reviews] = await Promise.all([
      apiJson<{ items: ApiTeacherDto[]; meta: { total: number } }>(
        '/api/v1/teachers?' +
          new URLSearchParams({ q: query.trim(), page: String(page), limit: '20' }),
      ),
      apiJson<Application[]>('/api/v1/teachers/applications'),
    ]);
    if (teachers.ok) {
      setItems(teachers.data.items);
      setTotal(teachers.data.meta.total);
    }
    if (reviews.ok) setApplications(reviews.data.filter((item) => item.teacherId));
    setError(!teachers.ok ? teachers.message : !reviews.ok ? reviews.message : '');
    setLoading(false);
  }, [query, page]);
  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 200);
    return () => clearTimeout(timer);
  }, [load]);
  const pending = applications.filter((item) => item.status === 'pending');
  const history = applications.filter((item) => item.status !== 'pending');
  const decide = async (event: FormEvent) => {
    event.preventDefault();
    if (!review || busy) return;
    setBusy(true);
    const result = await apiJson('/api/v1/teachers/applications/' + review._id + '/decision', {
      method: 'POST',
      body: JSON.stringify({ accepted: decision === 'approved', note: note.trim() }),
    });
    setBusy(false);
    if (result.ok) {
      setReview(null);
      pushToast({
        tone: 'success',
        title:
          decision === 'approved' ? 'Đã duyệt hồ sơ giáo viên' : 'Đã gửi yêu cầu điều chỉnh hồ sơ',
      });
      await load();
    } else setFormError(result.message);
  };
  const saveTeacher = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing || busy) return;
    setBusy(true);
    const result = await apiJson('/api/v1/teachers/' + editing.userId, {
      method: 'PUT',
      body: JSON.stringify({ payPerSessionVnd: pay, maxStudents: capacity }),
    });
    setBusy(false);
    if (result.ok) {
      setEditing(null);
      pushToast({ tone: 'success', title: 'Đã cập nhật thông tin vận hành' });
      await load();
    } else setFormError(result.message);
  };
  const invite = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await apiJson('/api/v1/users/invite-teacher', {
      method: 'POST',
      body: JSON.stringify({ fullName: inviteName.trim(), email: inviteEmail.trim() }),
    });
    setBusy(false);
    if (result.ok) {
      setInviteOpen(false);
      pushToast({
        tone: 'success',
        title: 'Đã tạo lời mời giáo viên',
        description: 'Lời mời thiết lập tài khoản có hiệu lực trong 72 giờ.',
      });
      await load();
    } else setFormError(result.message);
  };
  return (
    <AdminPage
      title="Đội ngũ giáo viên"
      description="Duyệt chuyên môn, quản lý năng lực tiếp nhận và đối chiếu thù lao giảng dạy."
      actions={
        <>
          <Button variant="secondary" disabled={loading} onClick={() => void load()}>
            <RefreshCw size={15} />
            Cập nhật
          </Button>
          <Button
            onClick={() => {
              setInviteOpen(true);
              setInviteName('');
              setInviteEmail('');
              setFormError('');
            }}
          >
            <MailPlus size={15} />
            Mời giáo viên
          </Button>
        </>
      }
    >
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <AdminSection>
        <AdminTabs
          value={tab}
          onChange={(value) => setParams({ tab: value })}
          items={[
            {
              value: 'reviews',
              label: 'Xét duyệt hồ sơ',
              count: loading ? undefined : pending.length,
            },
            { value: 'roster', label: 'Danh sách giáo viên', count: loading ? undefined : total },
            { value: 'quality', label: 'Chất lượng giảng dạy' },
            { value: 'payroll', label: 'Bảng công & thù lao' },
          ]}
        />
        {tab === 'reviews' && (
          <>
            <AdminQueueHeading
              title="Hồ sơ chờ duyệt"
              description="Kiểm tra chuyên môn trước khi công bố giáo viên cho học viên."
              count={loading ? null : pending.length}
            />
            {loading ? (
              <div className="admin-body">
                <LoadingSkeleton rows={3} />
              </div>
            ) : !pending.length ? (
              <AdminEmpty
                title="Đã xử lý hết hồ sơ đang chờ"
                description="Hồ sơ giáo viên mới gửi sẽ xuất hiện tại đây. Những hồ sơ đã xử lý được lưu bên dưới."
              />
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Giáo viên</th>
                      <th>Chuyên môn / Trình độ</th>
                      <th>Kinh nghiệm</th>
                      <th>Ngày gửi</th>
                      <th className="admin-row-actions">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pending.map((item) => (
                      <tr key={item._id}>
                        <td>
                          <strong>{item.teacherId?.fullName}</strong>
                          <small>{item.teacherId?.email}</small>
                        </td>
                        <td>
                          {item.profile.specialties
                            .map((goal) => GOAL_NAMES[goal] || goal)
                            .join(', ')}
                          <small>{item.profile.cefrLevels.join(' · ')}</small>
                        </td>
                        <td>{item.profile.experienceYears} năm</td>
                        <td>{adminDate(item.createdAt, false)}</td>
                        <td className="admin-row-actions">
                          <Button
                            size="sm"
                            onClick={() => {
                              setReview(item);
                              setDecision('approved');
                              setNote('');
                              setFormError('');
                            }}
                          >
                            Xem hồ sơ & xét duyệt
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <details className="admin-body">
              <summary className="admin-link">Lịch sử hồ sơ đã xử lý ({history.length})</summary>
              {!history.length ? (
                <AdminEmpty title="Chưa có lịch sử xét duyệt" />
              ) : (
                <div className="admin-table-scroll">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Giáo viên</th>
                        <th>Kết quả</th>
                        <th>Thời gian</th>
                        <th>Nhận xét</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((item) => (
                        <tr key={item._id}>
                          <td>{item.teacherId?.fullName}</td>
                          <td>
                            <Badge tone={item.status === 'approved' ? 'completed' : 'alert'}>
                              {item.status === 'approved' ? 'Đã phê duyệt' : 'Cần điều chỉnh'}
                            </Badge>
                          </td>
                          <td>{adminDate(item.decidedAt)}</td>
                          <td>{item.note || 'Không có ghi chú'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>
          </>
        )}
        {tab === 'roster' && (
          <>
            <div className="admin-toolbar">
              <AdminSearch
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(1);
                }}
                label="Tìm giáo viên"
                placeholder="Tên hoặc email giáo viên…"
              />
            </div>
            {loading ? (
              <div className="admin-body">
                <LoadingSkeleton rows={4} />
              </div>
            ) : !items.length ? (
              <AdminEmpty
                title="Chưa tìm thấy giáo viên"
                description="Thử tìm theo tên hoặc email khác."
              />
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Giáo viên</th>
                      <th>Chuyên môn</th>
                      <th>Hồ sơ</th>
                      <th>Học viên đang nhận</th>
                      <th>Thù lao / buổi</th>
                      <th className="admin-row-actions">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <div className="admin-person">
                            <span className="admin-person-mark">
                              {item.fullName.trim().charAt(0)}
                            </span>
                            <div>
                              <strong>{item.fullName}</strong>
                              <small>{item.email}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          {item.specialties.map((goal) => GOAL_NAMES[goal] || goal).join(', ')}
                          <small>{item.cefrLevels.join(' · ')}</small>
                        </td>
                        <td>
                          <Badge tone={item.reviewStatus === 'approved' ? 'completed' : 'neutral'}>
                            {item.reviewStatus === 'approved'
                              ? 'Đã duyệt'
                              : item.reviewStatus === 'rejected'
                                ? 'Cần điều chỉnh'
                                : 'Chưa có lần duyệt'}
                          </Badge>
                          <small>{item.weeklyAvailability?.length || 0} khung giờ mỗi tuần</small>
                        </td>
                        <td>
                          {item.activeStudentsCount ?? 0} / {item.maxStudents ?? '—'}
                          <small>
                            {item.reviewsCount
                              ? item.ratingAvg.toFixed(1) +
                                '/5 · ' +
                                item.reviewsCount +
                                ' đánh giá'
                              : 'Chưa có đánh giá'}
                          </small>
                        </td>
                        <td className="admin-number">
                          {item.payPerSessionVnd !== undefined
                            ? formatVND(item.payPerSessionVnd)
                            : 'Chưa thiết lập'}
                        </td>
                        <td className="admin-row-actions">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setEditing(item);
                              setPay(item.payPerSessionVnd ?? 0);
                              setCapacity(item.maxStudents ?? 20);
                              setFormError('');
                            }}
                          >
                            Thiết lập
                          </Button>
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
        {tab === 'quality' && <TeacherQualityPanel />}
        {tab === 'payroll' && <AdminPayrollPanel />}
      </AdminSection>
      <Modal
        open={Boolean(review)}
        onClose={() => {
          if (!busy) setReview(null);
        }}
        title="Xét duyệt hồ sơ chuyên môn"
        maxWidthClass="max-w-2xl"
      >
        {review && (
          <form className="admin-form" onSubmit={(event) => void decide(event)}>
            <AdminProfileHeading
              name={review.teacherId?.fullName || 'Giáo viên'}
              email={review.teacherId?.email}
              detail={review.profile.experienceYears + ' năm kinh nghiệm'}
            />
            <dl className="admin-dialog-summary">
              {[
                ['Học vấn', review.profile.education],
                ['Kinh nghiệm', review.profile.experienceYears + ' năm'],
                [
                  'Chuyên môn',
                  review.profile.specialties.map((goal) => GOAL_NAMES[goal] || goal).join(', '),
                ],
                ['Trình độ giảng dạy', review.profile.cefrLevels.join(', ')],
                ['Chứng chỉ', review.profile.certifications.join(', ')],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <p className="admin-review-copy">{review.profile.bio}</p>
            <label>
              Quyết định
              <select
                value={decision}
                onChange={(e) => setDecision(e.target.value as typeof decision)}
              >
                <option value="approved">Phê duyệt chuyên môn</option>
                <option value="rejected">Yêu cầu điều chỉnh hồ sơ</option>
              </select>
            </label>
            <label>
              {decision === 'rejected' ? 'Nội dung cần điều chỉnh' : 'Nhận xét xét duyệt'}
              <textarea
                required={decision === 'rejected'}
                minLength={decision === 'rejected' ? 3 : undefined}
                maxLength={1000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            {formError && (
              <p className="admin-error" role="alert">
                {formError}
              </p>
            )}
            <div className="admin-dialog-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setReview(null)}>
                Để sau
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Đang xử lý…' : 'Xác nhận quyết định'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
      <Modal
        open={Boolean(editing)}
        onClose={() => {
          if (!busy) setEditing(null);
        }}
        title="Thiết lập giảng dạy"
        subtitle={editing?.fullName}
      >
        <form className="admin-form" onSubmit={(event) => void saveTeacher(event)}>
          <label>
            Thù lao mỗi buổi (đ)
            <input
              type="number"
              min={0}
              max={10000000}
              step={1000}
              required
              value={pay}
              onChange={(e) => setPay(Number(e.target.value))}
            />
          </label>
          <label>
            Số học viên có thể phụ trách
            <input
              type="number"
              min={1}
              max={50}
              required
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
            />
            <small>
              Mỗi buổi là 1 giáo viên – 1 học viên. Giáo viên có thể dạy nhiều học viên ở các giờ
              khác nhau.
            </small>
          </label>
          {editing?.weeklyAvailability?.length ? (
            <div>
              <p className="admin-review-copy">
                Lịch rảnh theo múi giờ{' '}
                {editing.timezone === 'Asia/Ho_Chi_Minh' ? 'Việt Nam (UTC+7)' : editing.timezone}.
              </p>
              <dl className="admin-dialog-summary">
                {editing.weeklyAvailability.map((slot, index) => (
                  <div key={index}>
                    <dt>{slot.dayOfWeek === 0 ? 'Chủ nhật' : 'Thứ ' + (slot.dayOfWeek + 1)}</dt>
                    <dd>
                      {slot.startTime}–{slot.endTime}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <p className="admin-note">Giáo viên chưa khai báo lịch rảnh.</p>
          )}
          {formError && (
            <p className="admin-error" role="alert">
              {formError}
            </p>
          )}
          <div className="admin-dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setEditing(null)}>
              Hủy
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang lưu…' : 'Lưu thiết lập'}
            </Button>
          </div>
        </form>
      </Modal>
      <Modal
        open={inviteOpen}
        onClose={() => {
          if (!busy) setInviteOpen(false);
        }}
        title="Mời giáo viên"
      >
        <form className="admin-form" onSubmit={(event) => void invite(event)}>
          <p className="admin-note">
            Giáo viên nhận liên kết thiết lập tài khoản có hạn 72 giờ. Hồ sơ chuyên môn vẫn cần được
            xét duyệt.
          </p>
          <label>
            Họ tên
            <input
              required
              minLength={2}
              maxLength={120}
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
            />
          </label>
          <label>
            Email
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
          </label>
          {formError && (
            <p className="admin-error" role="alert">
              {formError}
            </p>
          )}
          <div className="admin-dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setInviteOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang gửi…' : 'Tạo lời mời'}
            </Button>
          </div>
        </form>
      </Modal>
    </AdminPage>
  );
}
