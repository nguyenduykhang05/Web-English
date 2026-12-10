import { SectionBanner } from '@/components/ui/SectionBanner';
import { useEffect, useState } from 'react';
import { CheckCircle2, UserRoundCog } from 'lucide-react';
import {
  apiJson,
  getAccessToken,
  mapApiInvoiceToRecord,
  type ApiEnrollmentDto,
  type ApiInvoiceDto,
  type ApiTeacherDto,
  type LiveInvoiceRecord,
} from '@/lib/apiClient';
import { formatVND } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';

export default function AdminEnrollmentsPage() {
  const { pushToast } = useUIStore();
  const [liveRows, setLiveRows] = useState<LiveInvoiceRecord[] | null>(null);
  const [loadingLive, setLoadingLive] = useState(() => Boolean(getAccessToken()));
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const [enrollments, setEnrollments] = useState<ApiEnrollmentDto[]>([]);
  const [teachers, setTeachers] = useState<ApiTeacherDto[]>([]);
  const [reassignTarget, setReassignTarget] = useState<ApiEnrollmentDto | null>(null);
  const [newTeacherId, setNewTeacherId] = useState('');
  const [transferFuture, setTransferFuture] = useState(true);
  const [reassignReason, setReassignReason] = useState('Điều phối giảng viên phụ trách');
  const [reassigning, setReassigning] = useState(false);

  const loadInvoices = async () => {
    if (!getAccessToken()) {
      setLoadingLive(false);
      return;
    }
    try {
      setLoadError('');
      const [res, enrRes, teacherRes] = await Promise.all([
        apiJson<ApiInvoiceDto[]>('/api/v1/invoices'),
        apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
        apiJson<{ items: ApiTeacherDto[] }>('/api/v1/teachers?limit=100'),
      ]);
      if (res.ok) {
        setLiveRows(res.data.map((inv) => mapApiInvoiceToRecord(inv, inv.studentId)));
      } else {
        setLoadError(res.message);
      }
      if (enrRes.ok) setEnrollments(enrRes.data);
      if (teacherRes.ok) setTeachers(teacherRes.data.items);
    } finally {
      setLoadingLive(false);
    }
  };

  const handleReassignEnrollmentTeacher = async () => {
    if (!reassignTarget || !newTeacherId) return;
    setReassigning(true);
    const res = await apiJson<{
      transferredSessions: number;
      skippedConflicts: number;
      teacherName: string;
    }>(`/api/v1/enrollments/${reassignTarget.id}/reassign-teacher`, {
      method: 'POST',
      body: JSON.stringify({
        teacherId: newTeacherId,
        transferFutureSessions: transferFuture,
        reason: reassignReason.trim() || undefined,
      }),
    });
    setReassigning(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa đổi được giảng viên phụ trách', description: res.message });
      return;
    }
    pushToast({
      tone: 'success',
      title: `Đã chuyển sang GV ${res.data.teacherName}`,
      description: `Đã chuyển ${res.data.transferredSessions} buổi sắp tới${res.data.skippedConflicts > 0 ? ` (${res.data.skippedConflicts} buổi giữ nguyên do trùng lịch)` : ''}.`,
    });
    setReassignTarget(null);
    await loadInvoices();
  };

  useEffect(() => {
    void loadInvoices();
  }, []);

  const displayedInvoices = liveRows ?? [];

  const handleConfirm = async (inv: LiveInvoiceRecord) => {
    if (inv.paymentId && getAccessToken()) {
      setConfirmingId(inv.id);
      const res = await apiJson<{
        enrollmentStatus: string;
        remainingSessions: number;
      }>(`/api/v1/payments/${inv.paymentId}/confirm`, {
        method: 'POST',
        body: JSON.stringify({
          transactionRef: `ADMIN-CONFIRM-${inv.code}`,
          paidAmountVnd: inv.amountVnd,
        }),
      });
      setConfirmingId(null);

      if (res.ok) {
        pushToast({
          tone: 'success',
          title: `Đã duyệt ${inv.code} (+${res.data.remainingSessions} buổi)`,
          description: 'Học phí đã được xác nhận và số buổi học đã được cập nhật.',
        });
        await loadInvoices();
      } else {
        pushToast({
          tone: 'danger',
          title: 'Xác nhận thanh toán thất bại',
          description: res.message,
        });
      }
      return;
    }

    pushToast({
      tone: 'danger',
      title: 'Chưa thể xác nhận thanh toán',
      description:
        'Thiếu thông tin giao dịch hoặc phiên đăng nhập đã hết hạn. Vui lòng tải lại trang.',
    });
  };

  const handleRefund = async (inv: LiveInvoiceRecord) => {
    if (!getAccessToken()) return;
    setConfirmingId(inv.id);
    const res = await apiJson<{ deductedSessions: number; refundAmountVnd: number }>(
      `/api/v1/invoices/${inv.id}/refund`,
      {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin hoàn tiền qua cổng đối soát' }),
      },
    );
    setConfirmingId(null);
    if (res.ok) {
      pushToast({
        tone: 'success',
        title: `Đã hoàn tiền hoá đơn ${inv.code}`,
        description: `Hoàn ${formatVND(res.data.refundAmountVnd)} & thu hồi ${res.data.deductedSessions} buổi còn dư.`,
      });
      await loadInvoices();
    } else {
      pushToast({ tone: 'danger', title: 'Hoàn tiền thất bại', description: res.message });
    }
  };

  return (
    <div className="space-y-6">
      <SectionBanner kind="finance">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink">Tuyển sinh &amp; Xác nhận thanh toán</h1>
            <p className="text-sm text-ink-secondary mt-0.5">
              Đối chiếu chuyển khoản với hoá đơn trước khi xác nhận và cộng buổi học cho học viên.
            </p>
          </div>
          <Badge tone="confirmed" className="font-mono">
            {displayedInvoices.length} hoá đơn
          </Badge>
        </div>
      </SectionBanner>

      <Panel>
        {loadError && (
          <p role="alert" className="mb-3 text-sm text-red-700">
            Không tải được hoá đơn: {loadError}{' '}
            <button type="button" className="underline" onClick={() => void loadInvoices()}>
              Thử lại
            </button>
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-hairline text-ink-muted">
                <th className="py-2.5 pr-4 font-semibold">Mã hoá đơn</th>
                <th className="py-2.5 pr-4 font-semibold">Học viên</th>
                <th className="py-2.5 pr-4 font-semibold">Gói đăng ký</th>
                <th className="py-2.5 pr-4 font-semibold">Số tiền</th>
                <th className="py-2.5 pr-4 font-semibold">Trạng thái</th>
                <th className="py-2.5 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {!loadingLive && !loadError && displayedInvoices.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-ink-muted">
                    Chưa có hoá đơn. Hoá đơn sẽ xuất hiện khi học viên đăng ký gói học.
                  </td>
                </tr>
              )}
              {loadingLive && displayedInvoices.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-ink-muted">
                    Đang tải danh sách hoá đơn từ máy chủ...
                  </td>
                </tr>
              )}
              {displayedInvoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-3 pr-4 font-mono font-bold text-ink">{inv.code}</td>
                  <td className="py-3 pr-4 font-medium text-ink">{inv.studentName}</td>
                  <td className="py-3 pr-4">
                    <p className="text-ink">{inv.packageName}</p>
                    <p className="font-mono text-ink-muted">
                      {inv.sessionsCount > 0 ? `+${inv.sessionsCount} buổi` : ''}
                      {inv.teacherName ? ` · GV: ${inv.teacherName}` : ''}
                    </p>
                  </td>
                  <td className="py-3 pr-4 font-mono font-bold text-ink tabular-nums">
                    {formatVND(inv.amountVnd)}
                  </td>
                  <td className="py-3 pr-4">
                    {inv.invoiceRawStatus === 'refunded' ? (
                      <Badge tone="neutral">Đã hoàn tiền</Badge>
                    ) : inv.invoiceRawStatus === 'void' ? (
                      <Badge tone="neutral">Đã huỷ / Hết giữ chỗ</Badge>
                    ) : inv.status === 'paid' ? (
                      <Badge tone="completed">Đã xác nhận · Đã cộng sổ cái</Badge>
                    ) : inv.status === 'pending_verification' ? (
                      <div className="space-y-1">
                        <Badge tone="confirmed">Học viên đã gửi bill</Badge>
                        {inv.paymentProof && (
                          <p className="text-[11px] text-ink-muted leading-snug">
                            Người chuyển: {inv.paymentProof.payerName} · {inv.paymentProof.payerPhone}
                            {inv.paymentProof.proofFileName
                              ? ` · Bill: ${inv.paymentProof.proofFileName}`
                              : ''}
                            {inv.paymentProof.needOfficialReceipt ? ' · Yêu cầu phiếu thu/VAT' : ''}
                          </p>
                        )}
                      </div>
                    ) : (
                      <Badge tone="proposed">Chờ chuyển khoản</Badge>
                    )}
                  </td>
                  <td className="py-3 text-right">
                    {inv.invoiceRawStatus === 'void' || inv.invoiceRawStatus === 'refunded' ? (
                      <span className="text-ink-muted font-mono">{inv.createdAtLabel}</span>
                    ) : inv.status !== 'paid' ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={confirmingId === inv.id}
                        onClick={() => void handleConfirm(inv)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {confirmingId === inv.id ? 'Đang xác nhận...' : 'Xác nhận đã nhận tiền'}
                        </span>
                      </Button>
                    ) : (
                      <div className="inline-flex items-center gap-2">
                        <span className="text-ink-muted font-mono">{inv.createdAtLabel}</span>
                        {inv.isLiveApi && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={confirmingId === inv.id}
                            onClick={() => void handleRefund(inv)}
                          >
                            Hoàn tiền
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Active Enrollments & Teacher Reassignment */}
      <Panel className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
          <div>
            <h2 className="text-base font-bold text-ink">
              Gói học đang hoạt động &amp; Phân công giảng viên 1-1
            </h2>
            <p className="text-xs text-ink-secondary mt-0.5">
              Đổi giảng viên phụ trách dài hạn cho học viên và tự động chuyển các buổi học sắp tới không trùng lịch.
            </p>
          </div>
          <Badge tone="neutral" className="font-mono">
            {enrollments.filter((e) => e.status === 'active' || e.status === 'paused').length} gói đang học
          </Badge>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-hairline text-ink-muted">
                <th className="py-2 pr-4 font-semibold">Học viên</th>
                <th className="py-2 pr-4 font-semibold">Khóa học &amp; Gói</th>
                <th className="py-2 pr-4 font-semibold">Giảng viên phụ trách</th>
                <th className="py-2 pr-4 font-semibold">Buổi còn lại</th>
                <th className="py-2 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {enrollments
                .filter((e) => e.status === 'active' || e.status === 'paused')
                .map((enr) => (
                  <tr key={enr.id}>
                    <td className="py-2.5 pr-4 font-medium text-ink">
                      {enr.studentName || enr.studentId.slice(-6)}
                    </td>
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-ink">{enr.courseTitle || 'Khóa học 1-1'}</p>
                      <p className="text-ink-muted">{enr.packageName}</p>
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-ink">
                      {enr.teacherName || 'Chưa phân công'}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-ink">
                      {enr.remainingSessions}/{enr.purchasedSessions}
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setReassignTarget(enr);
                          const alt = teachers.find((t) => t.userId !== enr.teacherId);
                          setNewTeacherId(alt?.userId ?? '');
                          setTransferFuture(true);
                        }}
                      >
                        <UserRoundCog className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Đổi GV phụ trách</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              {enrollments.filter((e) => e.status === 'active' || e.status === 'paused').length === 0 && (
                <tr>
                  <td colSpan={5} className="py-5 text-center text-ink-muted">
                    Chưa có gói học đang hoạt động.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {reassignTarget && (
        <Modal
          open={Boolean(reassignTarget)}
          onClose={() => setReassignTarget(null)}
          title="Đổi giảng viên phụ trách gói học"
          subtitle={`${reassignTarget.studentName || 'Học viên'} · ${reassignTarget.courseTitle || 'Khóa học 1-1'}`}
        >
          <div className="space-y-4">
            <div>
              <label htmlFor="enr-new-teacher" className="block text-xs font-semibold text-ink mb-1">
                Chọn giảng viên phụ trách mới
              </label>
              <select
                id="enr-new-teacher"
                value={newTeacherId}
                onChange={(e) => setNewTeacherId(e.target.value)}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink"
              >
                <option value="">— Chọn giảng viên —</option>
                {teachers
                  .filter((t) => t.userId !== reassignTarget.teacherId)
                  .map((t) => (
                    <option key={t.userId} value={t.userId}>
                      {t.fullName}
                    </option>
                  ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={transferFuture}
                onChange={(e) => setTransferFuture(e.target.checked)}
              />
              <span>Tự động chuyển các buổi học sắp tới (không trùng lịch) sang giảng viên mới</span>
            </label>
            <div>
              <label htmlFor="enr-reassign-reason" className="block text-xs font-semibold text-ink mb-1">
                Lý do điều phối
              </label>
              <input
                id="enr-reassign-reason"
                type="text"
                value={reassignReason}
                onChange={(e) => setReassignReason(e.target.value)}
                className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline text-sm text-ink"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setReassignTarget(null)}>
                Đóng
              </Button>
              <Button
                variant="primary"
                disabled={reassigning || !newTeacherId}
                onClick={() => void handleReassignEnrollmentTeacher()}
              >
                {reassigning ? 'Đang chuyển...' : 'Xác nhận đổi giảng viên'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
