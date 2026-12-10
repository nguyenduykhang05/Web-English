import { useCallback, useEffect, useState } from 'react';
import { apiJson, type ApiEnrollmentDto } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { AdminEmpty, AdminPager, AdminSearch } from './AdminWorkspace';
import { AdminTeacherReassignment, type ReassignmentTarget } from './AdminTeacherReassignment';

export function AdminEnrollmentTeachersPanel() {
  const [items, setItems] = useState<ApiEnrollmentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<ReassignmentTarget | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    const result = await apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments');
    if (result.ok) {
      setItems(result.data);
      setError('');
    } else setError(result.message);
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const filtered = items.filter(
    (item) =>
      ['active', 'paused', 'pending_payment'].includes(item.status) &&
      (!query.trim() ||
        [item.studentName, item.teacherName, item.courseTitle, item.packageName].some((value) =>
          value?.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')),
        )),
  );
  return (
    <>
      <header className="admin-section-heading">
        <div>
          <h2>Giáo viên phụ trách gói học</h2>
          <p>Điều phối giáo viên cho gói đang học, tạm dừng hoặc chờ thanh toán.</p>
        </div>
      </header>
      <div className="admin-toolbar">
        <AdminSearch
          label="Tìm gói đang học"
          placeholder="Học viên, giáo viên hoặc gói học…"
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(1);
          }}
        />
      </div>
      {error ? (
        <div className="admin-body">
          <ErrorNotice message={error} onRetry={() => void load()} />
        </div>
      ) : loading ? (
        <div className="admin-body">
          <LoadingSkeleton rows={3} />
        </div>
      ) : !filtered.length ? (
        <AdminEmpty
          title="Chưa có gói học phù hợp"
          description="Gói học đã kích hoạt hoặc tạm dừng xuất hiện tại đây."
        />
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Học viên</th>
                <th>Gói học</th>
                <th>Giáo viên phụ trách</th>
                <th>Số buổi còn lại</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice((page - 1) * 15, page * 15).map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.studentName || 'Chưa có tên học viên'}</strong>
                  </td>
                  <td>
                    <strong>{item.packageName || 'Gói học 1-1'}</strong>
                    <small>{item.courseTitle}</small>
                  </td>
                  <td>{item.teacherName || 'Chưa phân công'}</td>
                  <td className="admin-number">{item.remainingSessions}</td>
                  <td>
                    <Badge tone={item.status === 'active' ? 'completed' : 'neutral'}>
                      {item.status === 'active'
                        ? 'Đang học'
                        : item.status === 'paused'
                          ? 'Tạm dừng'
                          : 'Chờ thanh toán'}
                    </Badge>
                  </td>
                  <td className="admin-row-actions">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setTarget({
                          kind: 'enrollment',
                          id: item.id,
                          teacherId: item.teacherId,
                          teacherName: item.teacherName,
                          title: [item.studentName, item.packageName].filter(Boolean).join(' · '),
                        })
                      }
                    >
                      Đổi giáo viên
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AdminPager
        total={filtered.length}
        page={page}
        limit={15}
        onChange={setPage}
        disabled={loading}
      />
      {target && (
        <AdminTeacherReassignment
          target={target}
          onClose={() => setTarget(null)}
          onChanged={() => void load()}
        />
      )}
    </>
  );
}
