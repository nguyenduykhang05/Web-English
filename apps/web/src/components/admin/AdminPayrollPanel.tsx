import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { apiJson, ensureAdminSession, getAccessToken, type ApiPayrollDto } from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { AdminEmpty, AdminMetrics, SESSION_NAMES, adminDate } from './AdminWorkspace';

export function AdminPayrollPanel() {
  const [month, setMonth] = useState(() => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - 1);
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
  });
  const [items, setItems] = useState<ApiPayrollDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ApiPayrollDto | null>(null);
  const [action, setAction] = useState<'details' | 'approve' | 'pay'>('details');
  const [bonus, setBonus] = useState(0);
  const [deduction, setDeduction] = useState(0);
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const pushToast = useUIStore((state) => state.pushToast);
  const load = useCallback(async () => {
    setLoading(true);
    const response = await apiJson<ApiPayrollDto[]>('/api/v1/payrolls?month=' + month);
    if (response.ok) {
      setItems(response.data);
      setError('');
    } else setError(response.message);
    setLoading(false);
  }, [month]);
  useEffect(() => {
    void load();
  }, [load]);
  const generate = async () => {
    setBusy(true);
    const result = await apiJson('/api/v1/payrolls/generate', {
      method: 'POST',
      body: JSON.stringify({ month }),
    });
    setBusy(false);
    if (result.ok) {
      pushToast({ tone: 'success', title: 'Đã tổng hợp bảng công tháng ' + month });
      await load();
    } else setError(result.message);
  };
  const open = (item: ApiPayrollDto) => {
    setSelected(item);
    setAction('details');
    setBonus(item.bonusVnd);
    setDeduction(item.deductionVnd);
    setNote(item.notes || '');
    setChecked(false);
  };
  const save = async () => {
    if (!selected || busy) return;
    setBusy(true);
    const result = await apiJson(
      '/api/v1/payrolls/' +
        selected.id +
        (action === 'details' ? '/adjustment' : action === 'approve' ? '/approve' : '/pay'),
      {
        method: action === 'details' ? 'PATCH' : 'POST',
        body: JSON.stringify(
          action === 'details' ? { bonusVnd: bonus, deductionVnd: deduction, notes: note } : {},
        ),
      },
    );
    setBusy(false);
    if (result.ok) {
      setSelected(null);
      pushToast({
        tone: 'success',
        title:
          action === 'details'
            ? 'Đã lưu điều chỉnh bảng công'
            : action === 'approve'
              ? 'Đã duyệt bảng công'
              : 'Đã ghi nhận chi trả thù lao',
      });
      await load();
    } else
      pushToast({
        tone: 'danger',
        title: 'Chưa cập nhật được bảng công',
        description: result.message,
      });
  };
  const exportCsv = async () => {
    setBusy(true);
    await ensureAdminSession();
    try {
      const result = await fetch('/api/v1/payrolls/export/csv?month=' + month, {
        headers: { Authorization: 'Bearer ' + getAccessToken() },
      });
      if (!result.ok) throw new Error('Không tải được bảng công.');
      const url = URL.createObjectURL(await result.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'bang-cong-' + month + '.csv';
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      pushToast({ tone: 'danger', title: 'Chưa xuất được bảng công' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="admin-toolbar">
        <label>
          Tháng{' '}
          <input
            type="month"
            aria-label="Tháng bảng công"
            value={month}
            onChange={(e) => {
              if (e.target.value) setMonth(e.target.value);
            }}
          />
        </label>
        <div className="admin-actions">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || loading}
            onClick={() => void exportCsv()}
          >
            <Download size={14} />
            Xuất CSV
          </Button>
          <Button size="sm" disabled={busy || loading} onClick={() => void generate()}>
            <RefreshCw size={14} />
            Tổng hợp bảng công
          </Button>
        </div>
      </div>
      {error && (
        <div className="admin-body">
          <ErrorNotice message={error} onRetry={() => void load()} />
        </div>
      )}
      <div className="admin-body">
        <AdminMetrics
          items={[
            { label: 'Chờ duyệt', value: items.filter((item) => item.status === 'draft').length },
            {
              label: 'Đã duyệt, chờ chi trả',
              value: formatVND(
                items
                  .filter((item) => item.status === 'approved')
                  .reduce((sum, item) => sum + item.netVnd, 0),
              ),
            },
            {
              label: 'Đã ghi nhận chi trả',
              value: formatVND(
                items
                  .filter((item) => item.status === 'paid')
                  .reduce((sum, item) => sum + item.netVnd, 0),
              ),
            },
          ]}
        />
      </div>
      {loading ? (
        <div className="admin-body">
          <LoadingSkeleton rows={3} />
        </div>
      ) : !items.length ? (
        <AdminEmpty
          title="Chưa tổng hợp bảng công tháng này"
          description="Tổng hợp từ những buổi học thực tế đã kết thúc và chính sách thù lao của trung tâm."
        />
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Giáo viên</th>
                <th>Buổi dạy / Vắng mặt</th>
                <th>Thù lao thực nhận</th>
                <th>Trạng thái</th>
                <th className="admin-row-actions">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.teacherName}</strong>
                    <small>Tháng {item.month}</small>
                  </td>
                  <td>
                    {item.completedSessionsCount} buổi đã dạy
                    <small>
                      {item.noShowStudentSessionsCount} buổi học viên vắng ·{' '}
                      {item.noShowTeacherSessionsCount} buổi giáo viên vắng
                    </small>
                  </td>
                  <td className="admin-number">{formatVND(item.netVnd)}</td>
                  <td>
                    <Badge
                      tone={
                        item.status === 'paid'
                          ? 'completed'
                          : item.status === 'approved'
                            ? 'confirmed'
                            : 'proposed'
                      }
                    >
                      {item.status === 'paid'
                        ? 'Đã chi trả'
                        : item.status === 'approved'
                          ? 'Đã duyệt'
                          : 'Bản nháp'}
                    </Badge>
                  </td>
                  <td className="admin-row-actions">
                    <Button variant="secondary" size="sm" onClick={() => open(item)}>
                      Xem bảng công
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal
        open={Boolean(selected)}
        onClose={() => {
          if (!busy) setSelected(null);
        }}
        title={
          action === 'approve'
            ? 'Duyệt bảng công'
            : action === 'pay'
              ? 'Ghi nhận đã chi trả'
              : 'Chi tiết bảng công'
        }
        subtitle={selected ? selected.teacherName + ' · ' + selected.month : undefined}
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
            <dl className="admin-dialog-summary">
              <div>
                <dt>Thù lao buổi dạy</dt>
                <dd>{formatVND(selected.grossVnd)}</dd>
              </div>
              <div>
                <dt>Thưởng / Khấu trừ</dt>
                <dd>
                  +{formatVND(selected.bonusVnd)} / −{formatVND(selected.deductionVnd)}
                </dd>
              </div>
              <div>
                <dt>Thực nhận</dt>
                <dd>
                  {formatVND(
                    action === 'details' && selected.status === 'draft'
                      ? Math.max(0, selected.grossVnd + bonus - deduction)
                      : selected.netVnd,
                  )}
                </dd>
              </div>
            </dl>
            {action === 'details' && (
              <>
                <div className="admin-table-scroll">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Ngày học</th>
                        <th>Học viên</th>
                        <th>Kết quả</th>
                        <th>Thù lao</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.lineItems.map((item) => (
                        <tr key={item.sessionId}>
                          <td>{adminDate(item.startAt)}</td>
                          <td>{item.studentName}</td>
                          <td>{SESSION_NAMES[item.sessionStatus] || item.sessionStatus}</td>
                          <td>{formatVND(item.amountVnd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {selected.status === 'draft' ? (
                  <>
                    <div className="admin-form-grid">
                      <label>
                        Thưởng (đ)
                        <input
                          type="number"
                          min={0}
                          max={100000000}
                          step={1}
                          value={bonus}
                          onChange={(e) => setBonus(Number(e.target.value))}
                        />
                      </label>
                      <label>
                        Khấu trừ (đ)
                        <input
                          type="number"
                          min={0}
                          max={100000000}
                          step={1}
                          value={deduction}
                          onChange={(e) => setDeduction(Number(e.target.value))}
                        />
                      </label>
                    </div>
                    <label>
                      Ghi chú điều chỉnh
                      <textarea
                        maxLength={500}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </label>
                  </>
                ) : (
                  <p className="admin-review-copy">
                    {selected.notes || 'Không có điều chỉnh bổ sung.'}
                  </p>
                )}
              </>
            )}
            {action !== 'details' && (
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  required
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                <span>
                  {action === 'approve'
                    ? 'Tôi đã đối chiếu số buổi, thù lao và điều chỉnh. Sau khi duyệt bảng công sẽ được khóa.'
                    : 'Trung tâm đã chi trả đúng số tiền cho giáo viên. Thao tác này chỉ ghi nhận, không tự chuyển tiền.'}
                </span>
              </label>
            )}
            <div className="admin-dialog-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setSelected(null)}>
                Đóng
              </Button>
              {action === 'details' ? (
                <>
                  {selected.status === 'draft' && (
                    <>
                      <Button variant="secondary" type="submit" disabled={busy}>
                        Lưu điều chỉnh
                      </Button>
                      <Button
                        disabled={busy}
                        onClick={() => {
                          if (
                            bonus !== selected.bonusVnd ||
                            deduction !== selected.deductionVnd ||
                            note !== (selected.notes || '')
                          ) {
                            pushToast({ tone: 'danger', title: 'Lưu điều chỉnh trước khi duyệt' });
                            return;
                          }
                          setAction('approve');
                          setChecked(false);
                        }}
                      >
                        Duyệt bảng công
                      </Button>
                    </>
                  )}
                  {selected.status === 'approved' && (
                    <Button
                      onClick={() => {
                        setAction('pay');
                        setChecked(false);
                      }}
                    >
                      Ghi nhận đã chi trả
                    </Button>
                  )}
                </>
              ) : (
                <Button type="submit" disabled={busy || !checked}>
                  {busy
                    ? 'Đang lưu…'
                    : action === 'approve'
                      ? 'Xác nhận duyệt'
                      : 'Xác nhận đã chi trả'}
                </Button>
              )}
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
