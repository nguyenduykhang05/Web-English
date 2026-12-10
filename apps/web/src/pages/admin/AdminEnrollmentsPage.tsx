import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw, ReceiptText } from 'lucide-react';
import { apiJson, ensureAdminSession, getAccessToken, type ApiInvoiceDto } from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { useUIStore } from '@/stores/useUIStore';
import { AdminEnrollmentTeachersPanel } from '@/components/admin/AdminEnrollmentTeachersPanel';
import {
  AdminPage,
  AdminMetrics,
  AdminSection,
  AdminTabs,
  AdminSearch,
  AdminPager,
  AdminEmpty,
  adminDate,
} from '@/components/admin/AdminWorkspace';

interface RefundPreview {
  invoiceStatus: string;
  totalVnd: number;
  purchasedSessions: number;
  remainingSessions: number;
  activeSessions: number;
  suggestedRefundVnd: number;
  canRefund: boolean;
  blocker?: string | null;
}
type Tab = 'review' | 'waiting' | 'history' | 'all' | 'teachers';
const hasProof = (invoice: ApiInvoiceDto) =>
  Boolean(invoice.payment?.paymentMeta?.proofSubmittedAt);
const needsReview = (invoice: ApiInvoiceDto) => invoice.status === 'unpaid' && hasProof(invoice);
const statusLabel = (invoice: ApiInvoiceDto) =>
  invoice.status === 'paid'
    ? 'Đã xác nhận'
    : invoice.status === 'refunded'
      ? 'Đã ghi nhận hoàn tiền'
      : invoice.status === 'void'
        ? 'Đã hủy / Hết giữ chỗ'
        : hasProof(invoice)
          ? 'Chờ đối soát chứng từ'
          : 'Chờ thanh toán';

export default function AdminEnrollmentsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (
    ['review', 'waiting', 'history', 'all', 'teachers'].includes(params.get('tab') ?? '')
      ? params.get('tab')
      : 'review'
  ) as Tab;
  const [rows, setRows] = useState<ApiInvoiceDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ApiInvoiceDto | null>(null);
  const [mode, setMode] = useState<'details' | 'confirm' | 'refund'>('details');
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const [formError, setFormError] = useState('');
  const [preview, setPreview] = useState<RefundPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const referenceRequired = mode === 'refund' ? Number(amount) > 0 : (selected?.totalVnd ?? 0) > 0;
  const pushToast = useUIStore((state) => state.pushToast);
  const load = useCallback(async () => {
    setLoading(true);
    const result = await apiJson<ApiInvoiceDto[]>('/api/v1/invoices');
    if (result.ok) {
      setRows(result.data);
      setError('');
    } else setError(result.message);
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const filtered = useMemo(
    () =>
      rows.filter((row) => {
        const matches =
          tab === 'all' ||
          (tab === 'review' && needsReview(row)) ||
          (tab === 'waiting' && row.status === 'unpaid' && !hasProof(row)) ||
          (tab === 'history' && ['paid', 'void', 'refunded'].includes(row.status));
        return (
          matches &&
          [
            row.invoiceCode,
            row.studentName,
            row.studentEmail,
            row.packageName,
            row.teacherName,
          ].some((value) =>
            value?.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')),
          )
        );
      }),
    [rows, tab, query],
  );
  useEffect(() => {
    setPage(1);
  }, [tab, query]);
  const open = async (invoice: ApiInvoiceDto, nextMode: typeof mode) => {
    setSelected(invoice);
    setMode(nextMode);
    setReference('');
    setAmount(nextMode === 'confirm' && invoice.totalVnd === 0 ? '0' : '');
    setNote('');
    setChecked(false);
    setFormError('');
    setPreview(null);
    if (nextMode === 'refund') {
      setPreviewLoading(true);
      const result = await apiJson<RefundPreview>(
        '/api/v1/invoices/' + invoice.id + '/refund-preview',
      );
      if (result.ok) {
        setPreview(result.data);
        setAmount(String(result.data.suggestedRefundVnd));
      } else setFormError(result.message);
      setPreviewLoading(false);
    }
  };
  const submit = async () => {
    if (!selected || busy || !checked || (referenceRequired && reference.trim().length < 3)) return;
    const actualAmount = Number(amount);
    if (!Number.isInteger(actualAmount) || actualAmount < 0) {
      setFormError('Nhập số tiền hợp lệ.');
      return;
    }
    if (mode === 'confirm' && actualAmount !== selected.totalVnd) {
      setFormError('Số tiền thực nhận chưa khớp hóa đơn.');
      return;
    }
    if (
      mode === 'refund' &&
      (!preview?.canRefund || note.trim().length < 3 || actualAmount > selected.totalVnd)
    )
      return;
    setBusy(true);
    setFormError('');
    const result = await apiJson(
      mode === 'refund'
        ? '/api/v1/invoices/' + selected.id + '/refund'
        : '/api/v1/payments/' + selected.payment?.id + '/confirm',
      {
        method: 'POST',
        body: JSON.stringify(
          mode === 'refund'
            ? {
                reason:
                  note.trim() +
                  (reference.trim() ? ' | Mã giao dịch hoàn tiền: ' + reference.trim() : ''),
                refundAmountVnd: actualAmount,
              }
            : {
                transactionRef: reference.trim() || undefined,
                paidAmountVnd: actualAmount,
                notes: note.trim() || undefined,
              },
        ),
      },
    );
    setBusy(false);
    if (result.ok) {
      setSelected(null);
      pushToast({
        tone: 'success',
        title:
          mode === 'refund'
            ? 'Đã ghi nhận hoàn tiền và thu hồi số buổi còn lại'
            : 'Đã xác nhận học phí và kích hoạt gói học',
      });
      await load();
    } else setFormError(result.message);
  };
  const viewProof = async () => {
    const url = selected?.payment?.paymentMeta?.proofFileUrl;
    if (!url) return;
    const parsed = new URL(url, window.location.origin);
    if (
      parsed.origin !== window.location.origin ||
      !parsed.pathname.startsWith('/api/v1/storage/')
    ) {
      if (parsed.protocol === 'https:') window.open(parsed.href, '_blank', 'noopener,noreferrer');
      return;
    }
    await ensureAdminSession();
    const response = await fetch(parsed.href, {
      headers: { Authorization: 'Bearer ' + getAccessToken() },
    });
    if (!response.ok) {
      setFormError('Không mở được chứng từ. Vui lòng tải lại và thử lại.');
      return;
    }
    const blobUrl = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = selected?.payment?.paymentMeta?.proofFileName || 'chung-tu';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  };
  return (
    <AdminPage
      title="Học phí & đăng ký"
      description="Đối soát chứng từ, xác nhận học phí và theo dõi lịch sử xử lý."
      actions={
        <Button variant="secondary" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={15} />
          Cập nhật
        </Button>
      }
    >
      <AdminMetrics
        items={[
          {
            label: 'Chứng từ chờ đối soát',
            value: loading ? null : rows.filter(needsReview).length,
          },
          {
            label: 'Chờ học viên thanh toán',
            value: loading
              ? null
              : rows.filter((row) => row.status === 'unpaid' && !hasProof(row)).length,
          },
          {
            label: 'Học phí đã xác nhận',
            value: loading
              ? null
              : formatVND(
                  rows
                    .filter((row) => row.status === 'paid')
                    .reduce((sum, row) => sum + row.totalVnd, 0),
                ),
            detail: 'Không gồm hóa đơn đã hoàn tiền',
          },
        ]}
      />
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      <AdminSection>
        <AdminTabs
          value={tab}
          onChange={(value) => setParams({ tab: value })}
          items={[
            { value: 'review', label: 'Cần đối soát', count: rows.filter(needsReview).length },
            { value: 'waiting', label: 'Chờ thanh toán' },
            { value: 'history', label: 'Lịch sử xử lý' },
            { value: 'all', label: 'Tất cả' },
            { value: 'teachers', label: 'Giáo viên phụ trách' },
          ]}
        />
        {tab === 'teachers' ? (
          <AdminEnrollmentTeachersPanel />
        ) : (
          <>
            <div className="admin-toolbar">
              <AdminSearch
                value={query}
                onChange={setQuery}
                label="Tìm hóa đơn"
                placeholder="Mã hóa đơn, tên học viên, email hoặc gói học…"
              />
            </div>
            {loading ? (
              <div className="admin-body">
                <LoadingSkeleton rows={4} />
              </div>
            ) : !filtered.length ? (
              <AdminEmpty
                title={query ? 'Không tìm thấy hóa đơn phù hợp' : 'Không có hóa đơn trong mục này'}
                description="Hóa đơn được tạo khi học viên đăng ký gói. Chứng từ đã gửi được chuyển vào mục cần đối soát."
              />
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Hóa đơn / Học viên</th>
                      <th>Gói đăng ký</th>
                      <th>Số tiền</th>
                      <th>Trạng thái</th>
                      <th className="admin-row-actions">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice((page - 1) * 15, page * 15).map((row) => (
                      <tr key={row.id}>
                        <td>
                          <strong className="admin-invoice-code">
                            <ReceiptText size={15} aria-hidden="true" />
                            {row.invoiceCode}
                          </strong>
                          <small>
                            {row.studentName || 'Chưa có tên học viên'}
                            <br />
                            {row.studentEmail}
                          </small>
                        </td>
                        <td>
                          <strong>{row.packageName || 'Gói học'}</strong>
                          <small>
                            {row.sessionsCount ?? '—'} buổi ·{' '}
                            {row.teacherName || 'Chưa ghép giáo viên'}
                          </small>
                        </td>
                        <td className="admin-number">{formatVND(row.totalVnd)}</td>
                        <td>
                          <Badge
                            tone={
                              row.status === 'paid'
                                ? 'completed'
                                : needsReview(row)
                                  ? 'proposed'
                                  : 'neutral'
                            }
                          >
                            {statusLabel(row)}
                          </Badge>
                          <small>{adminDate(row.paidAt || row.createdAt, false)}</small>
                        </td>
                        <td className="admin-row-actions">
                          <Button
                            variant={needsReview(row) ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => void open(row, needsReview(row) ? 'confirm' : 'details')}
                          >
                            {needsReview(row) ? 'Đối soát' : 'Chi tiết'}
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
              total={filtered.length}
              limit={15}
              onChange={setPage}
              disabled={loading}
            />
          </>
        )}
      </AdminSection>
      <Modal
        open={Boolean(selected)}
        onClose={() => {
          if (!busy && !previewLoading) setSelected(null);
        }}
        title={
          mode === 'refund'
            ? 'Ghi nhận hoàn tiền'
            : mode === 'confirm'
              ? 'Đối soát học phí'
              : 'Chi tiết hóa đơn'
        }
        subtitle={selected?.invoiceCode}
      >
        {selected && (
          <form
            className="admin-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <dl className="admin-dialog-summary">
              {[
                ['Học viên', selected.studentName || selected.studentEmail || 'Chưa có thông tin'],
                ['Gói học', selected.packageName || 'Gói học'],
                ['Số tiền trên hóa đơn', formatVND(selected.totalVnd)],
                ['Trạng thái', statusLabel(selected)],
                ['Người chuyển', selected.payment?.paymentMeta?.payerName || 'Chưa gửi chứng từ'],
                [
                  'Liên hệ người chuyển',
                  selected.payment?.paymentMeta?.payerPhone || 'Chưa cung cấp',
                ],
                [
                  'Email nhận phiếu thu',
                  selected.payment?.paymentMeta?.receiptEmail ||
                    selected.studentEmail ||
                    'Chưa cung cấp',
                ],
                [
                  'Yêu cầu phiếu thu / hóa đơn',
                  selected.payment?.paymentMeta?.needOfficialReceipt
                    ? 'Có yêu cầu'
                    : 'Không có yêu cầu bổ sung',
                ],
                ...(selected.payment?.paymentMeta?.needOfficialReceipt
                  ? [
                      [
                        'Tên đơn vị / Người nhận',
                        selected.payment.paymentMeta.receiptEntityName || 'Chưa cung cấp',
                      ],
                      [
                        'Mã số thuế / Định danh',
                        selected.payment.paymentMeta.taxOrIdNumber || 'Chưa cung cấp',
                      ],
                    ]
                  : []),
                ['Mã giao dịch đã ghi nhận', selected.payment?.transactionRef || 'Chưa có'],
                ...(selected.status === 'refunded'
                  ? [
                      [
                        'Số tiền đã hoàn',
                        selected.refundAmountVnd !== undefined
                          ? formatVND(selected.refundAmountVnd)
                          : 'Tra cứu lịch sử đối soát',
                      ],
                      ['Lý do hoàn', selected.refundReason || 'Tra cứu lịch sử đối soát'],
                    ]
                  : []),
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {selected.payment?.paymentMeta?.proofFileUrl && (
              <Button variant="secondary" onClick={() => void viewProof()}>
                <ReceiptText size={15} />
                Tải chứng từ để kiểm tra
              </Button>
            )}
            {formError && (
              <p className="admin-error" role="alert">
                {formError}
              </p>
            )}
            {mode === 'refund' &&
              (previewLoading ? (
                <LoadingSkeleton rows={2} />
              ) : (
                preview && (
                  <>
                    <dl className="admin-dialog-summary">
                      <div>
                        <dt>Buổi còn lại</dt>
                        <dd>
                          {preview.remainingSessions} / {preview.purchasedSessions} buổi
                        </dd>
                      </div>
                      <div>
                        <dt>Buổi còn hiệu lực</dt>
                        <dd>{preview.activeSessions}</dd>
                      </div>
                      <div>
                        <dt>Gợi ý theo buổi chưa sử dụng</dt>
                        <dd>{formatVND(preview.suggestedRefundVnd)}</dd>
                      </div>
                    </dl>
                    <p className={preview.blocker ? 'admin-error' : 'admin-note'}>
                      {preview.blocker ||
                        'Ghi nhận sẽ kết thúc gói và thu hồi toàn bộ buổi còn lại. Khoản tiền hoàn cần được trung tâm chuyển qua ngân hàng.'}
                    </p>
                  </>
                )
              ))}
            {mode !== 'details' && (
              <>
                <label>
                  {mode === 'confirm' ? 'Số tiền thực nhận (đ)' : 'Số tiền đã hoàn (đ)'}
                  <input
                    type="number"
                    required
                    min={0}
                    max={mode === 'refund' ? selected.totalVnd : undefined}
                    step={1}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                {mode === 'confirm' && amount && Number(amount) !== selected.totalVnd && (
                  <p className="admin-error">Số tiền chưa khớp hóa đơn. Chưa thể xác nhận.</p>
                )}
                <label>
                  Mã giao dịch ngân hàng
                  <input
                    required={referenceRequired}
                    disabled={!referenceRequired}
                    minLength={3}
                    maxLength={120}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="Nhập mã từ giao dịch thực tế"
                  />
                </label>
                <label>
                  {mode === 'refund' ? 'Lý do hoàn tiền' : 'Ghi chú đối soát'}
                  <textarea
                    required={mode === 'refund'}
                    minLength={mode === 'refund' ? 3 : undefined}
                    maxLength={mode === 'refund' ? 350 : 500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
                <label className="admin-checkbox">
                  <input
                    type="checkbox"
                    required
                    checked={checked}
                    onChange={(e) => setChecked(e.target.checked)}
                  />
                  <span>
                    {mode === 'confirm'
                      ? selected.totalVnd === 0
                        ? 'Tôi xác nhận cấp quyền lợi gói không thu phí cho học viên.'
                        : 'Tôi đã đối chiếu khoản tiền thực nhận với hóa đơn và chứng từ.'
                      : Number(amount) > 0
                        ? 'Tôi đã kiểm tra số buổi và hoàn tiền cho học viên qua ngân hàng.'
                        : 'Tôi đã kiểm tra và đồng ý kết thúc gói, không phát sinh tiền hoàn.'}
                  </span>
                </label>
              </>
            )}
            <div className="admin-dialog-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setSelected(null)}>
                Đóng
              </Button>
              {mode === 'details' ? (
                selected.status === 'paid' ? (
                  <Button variant="danger" onClick={() => void open(selected, 'refund')}>
                    Xem phương án hoàn tiền
                  </Button>
                ) : selected.status === 'unpaid' &&
                  selected.payment?.id &&
                  selected.payment.provider !== 'vnpay_sandbox' ? (
                  <Button onClick={() => void open(selected, 'confirm')}>
                    {selected.totalVnd === 0 ? 'Kích hoạt gói miễn phí' : 'Đối soát khoản đã nhận'}
                  </Button>
                ) : null
              ) : (
                <Button
                  type="submit"
                  variant={mode === 'refund' ? 'danger' : 'primary'}
                  disabled={
                    busy ||
                    !checked ||
                    (referenceRequired && reference.trim().length < 3) ||
                    !amount ||
                    (mode === 'confirm' && Number(amount) !== selected.totalVnd) ||
                    (mode === 'refund' && (!preview?.canRefund || note.trim().length < 3))
                  }
                >
                  {busy
                    ? 'Đang ghi nhận…'
                    : mode === 'refund'
                      ? 'Xác nhận ghi nhận hoàn tiền'
                      : 'Xác nhận đã nhận đủ học phí'}
                </Button>
              )}
            </div>
          </form>
        )}
      </Modal>
    </AdminPage>
  );
}
