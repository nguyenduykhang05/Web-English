import { useEffect, useState } from 'react';
import { apiJson, type ApiTeacherDto } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { useUIStore } from '@/stores/useUIStore';

export interface ReassignmentTarget {
  kind: 'session' | 'enrollment';
  id: string;
  title: string;
  teacherId?: string;
  teacherName?: string;
}
export function AdminTeacherReassignment({
  target,
  onClose,
  onChanged,
}: {
  target: ReassignmentTarget;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [teachers, setTeachers] = useState<ApiTeacherDto[]>([]);
  const [teacherId, setTeacherId] = useState('');
  const [reason, setReason] = useState('');
  const [transfer, setTransfer] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<{ transferred: number; skipped: number } | null>(null);
  const pushToast = useUIStore((state) => state.pushToast);
  useEffect(() => {
    let active = true;
    void (async () => {
      const all: ApiTeacherDto[] = [];
      let page = 1;
      while (active) {
        const result = await apiJson<{ items: ApiTeacherDto[]; meta?: { total: number } }>(
          '/api/v1/teachers?limit=100&page=' + page,
        );
        if (!active) return;
        if (!result.ok) {
          setLoadError(result.message);
          setLoading(false);
          return;
        }
        all.push(...result.data.items);
        if (!result.data.items.length || all.length >= (result.data.meta?.total ?? all.length))
          break;
        page += 1;
      }
      if (active) {
        setTeachers(
          all.filter(
            (teacher) =>
              (teacher.userId || teacher.id) !== target.teacherId &&
              (!teacher.reviewRequired || teacher.reviewStatus === 'approved'),
          ),
        );
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [target.teacherId]);
  const save = async () => {
    if (!teacherId || reason.trim().length < 3 || busy) return;
    setBusy(true);
    setError('');
    const path = target.kind === 'session' ? 'sessions' : 'enrollments';
    const result = await apiJson<{
      transferredSessions?: number;
      skippedConflictSessions?: number;
    }>('/api/v1/' + path + '/' + target.id + '/reassign-teacher', {
      method: 'POST',
      body: JSON.stringify({
        teacherId,
        reason: reason.trim(),
        ...(target.kind === 'enrollment' ? { transferFutureSessions: transfer } : {}),
      }),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onChanged();
    pushToast({ tone: 'success', title: 'Đã cập nhật giáo viên phụ trách' });
    if (target.kind === 'enrollment')
      setOutcome({
        transferred: result.data.transferredSessions ?? 0,
        skipped: result.data.skippedConflictSessions ?? 0,
      });
    else onClose();
  };
  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={
        target.kind === 'session' ? 'Đổi giáo viên dạy thay' : 'Đổi giáo viên phụ trách gói học'
      }
      subtitle={target.title}
    >
      {outcome ? (
        <div className="admin-form">
          <p>Đã đổi giáo viên phụ trách và chuyển {outcome.transferred} buổi sắp tới.</p>
          {outcome.skipped > 0 && (
            <p className="admin-note">
              Có {outcome.skipped} buổi trùng lịch nên vẫn giữ giáo viên cũ. Kiểm tra các buổi này
              trong lịch toàn trung tâm.
            </p>
          )}
          <div className="admin-dialog-actions">
            <Button onClick={onClose}>Đóng</Button>
          </div>
        </div>
      ) : (
        <form
          className="admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <p className="admin-review-copy">
            Giáo viên hiện tại: {target.teacherName || 'Chưa phân công'}
          </p>
          {loading ? (
            <LoadingSkeleton rows={2} />
          ) : loadError ? (
            <ErrorNotice message={loadError} />
          ) : (
            <>
              <label>
                Giáo viên thay thế
                <select
                  aria-label="Giáo viên thay thế"
                  required
                  value={teacherId}
                  onChange={(event) => setTeacherId(event.target.value)}
                  disabled={busy}
                >
                  <option value="">Chọn giáo viên</option>
                  {teachers.map((teacher) => (
                    <option key={teacher.userId || teacher.id} value={teacher.userId || teacher.id}>
                      {teacher.fullName}
                    </option>
                  ))}
                </select>
              </label>
              {!teachers.length && (
                <p className="admin-note">Chưa có giáo viên khác đáp ứng điều kiện xét duyệt.</p>
              )}
              {target.kind === 'enrollment' && (
                <label className="admin-checkbox">
                  <input
                    type="checkbox"
                    checked={transfer}
                    disabled={busy}
                    onChange={(event) => setTransfer(event.target.checked)}
                  />
                  Chuyển cả những buổi sắp tới có khung giờ phù hợp. Buổi trùng lịch giữ nguyên giáo
                  viên cũ.
                </label>
              )}
              <label>
                Lý do điều phối
                <textarea
                  required
                  minLength={3}
                  maxLength={300}
                  value={reason}
                  disabled={busy}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            </>
          )}
          {error && (
            <p role="alert" className="admin-error">
              {error}
            </p>
          )}
          <div className="admin-dialog-actions">
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Để sau
            </Button>
            <Button
              type="submit"
              disabled={loading || !!loadError || busy || !teacherId || reason.trim().length < 3}
            >
              {busy ? 'Đang cập nhật…' : 'Xác nhận đổi giáo viên'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
