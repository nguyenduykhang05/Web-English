import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  apiJson,
  type ApiEnrollmentDto,
  type ApiLearningPathDto,
  type ApiProgressDigestDto,
  type ApiSessionDto,
} from '@/lib/apiClient';
import { sessionStatusLabel } from '@/lib/sessionPresentation';
import { adminDate } from './AdminWorkspace';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { useUIStore } from '@/stores/useUIStore';

const STAGE_NAMES: Record<string, string> = {
  proposed: 'Chờ duyệt',
  pending: 'Chưa bắt đầu',
  in_progress: 'Đang học',
  completed: 'Đã hoàn thành',
  rejected: 'Đã từ chối',
};

/** The same evidence, enrollments and sessions used by the learner and teacher portals. */
export function AdminStudentLearningPanel({ studentId }: { studentId: string }) {
  const [details, setDetails] = useState<{
    digest: ApiProgressDigestDto | null;
    path: ApiLearningPathDto | null;
    enrollments: ApiEnrollmentDto[];
    sessions: ApiSessionDto[];
  } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [sending, setSending] = useState(false);
  const pushToast = useUIStore((state) => state.pushToast);
  useEffect(() => {
    let active = true;
    setDetails(null);
    setError('');
    void Promise.all([
      apiJson<ApiProgressDigestDto>(`/api/v1/reports/students/${studentId}/digest?days=180`),
      apiJson<ApiLearningPathDto | null>(`/api/v1/learning-paths/student/${studentId}`),
      apiJson<ApiEnrollmentDto[]>('/api/v1/enrollments'),
      apiJson<{ items: ApiSessionDto[] }>(
        `/api/v1/sessions?studentId=${studentId}&view=upcoming&limit=5`,
      ),
    ]).then(([digest, path, enrollments, sessions]) => {
      if (!active) return;
      const failure = [digest, path, enrollments, sessions].find((result) => !result.ok);
      if (failure && !failure.ok) setError(failure.message);
      setDetails({
        digest: digest.ok ? digest.data : null,
        path: path.ok ? path.data : null,
        enrollments: enrollments.ok
          ? enrollments.data.filter((item) => item.studentId === studentId)
          : [],
        sessions: sessions.ok ? sessions.data.items : [],
      });
    });
    return () => {
      active = false;
    };
  }, [studentId, retry]);

  const sendDigest = useCallback(async () => {
    if (sending) return;
    setSending(true);
    const result = await apiJson(`/api/v1/reports/students/${studentId}/digest/send`, {
      method: 'POST',
      body: JSON.stringify({ days: 90 }),
    });
    setSending(false);
    pushToast({
      tone: result.ok ? 'success' : 'danger',
      title: result.ok ? 'Đã gửi báo cáo tiến bộ' : 'Chưa gửi được báo cáo',
      description: result.ok ? undefined : result.message,
    });
  }, [studentId, sending, pushToast]);

  return (
    <section className="admin-student-learning" aria-label="Lộ trình và tiến độ học viên">
      <h3>Lộ trình & tiến độ học</h3>
      {error && <ErrorNotice message={error} onRetry={() => setRetry((value) => value + 1)} />}
      {!details ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <>
          {details.digest && (
            <dl className="admin-dialog-summary">
              <div>
                <dt>Buổi đã học</dt>
                <dd>{details.digest.attendance.completed}</dd>
              </div>
              <div>
                <dt>Buổi vắng</dt>
                <dd>{details.digest.attendance.missed}</dd>
              </div>
              <div>
                <dt>Bài tập đã hoàn thành</dt>
                <dd>
                  {details.digest.homework.completed}/{details.digest.homework.total}
                </dd>
              </div>
              <div>
                <dt>Đích trình độ</dt>
                <dd>{details.digest.targetCefr ?? 'Chưa xác định'}</dd>
              </div>
            </dl>
          )}
          <h4>Gói học & giáo viên phụ trách</h4>
          {details.enrollments.length ? (
            <ul className="admin-profile-rows">
              {details.enrollments.map((item) => (
                <li key={item.id}>
                  <strong>
                    {item.courseTitle} · {item.packageName}
                  </strong>
                  <span>
                    {item.teacherName ?? 'Chưa phân công giáo viên'} · Còn {item.remainingSessions}{' '}
                    buổi
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="admin-review-copy">Chưa đăng ký gói học.</p>
          )}
          <h4>Lộ trình cá nhân</h4>
          {details.path ? (
            <>
              <p className="admin-review-copy">{details.path.title}</p>
              <ol className="admin-profile-rows">
                {details.path.milestones.map((stage) => (
                  <li key={stage.id}>
                    <strong>{stage.title}</strong>
                    <span>
                      {STAGE_NAMES[stage.status] ?? 'Chưa xác định'} · {stage.completedSessions}/
                      {stage.plannedSessions} buổi
                    </span>
                  </li>
                ))}
              </ol>
              {details.path.monitoring?.warnings.map((warning) => (
                <p className="admin-review-copy" key={warning}>
                  {warning}
                </p>
              ))}
            </>
          ) : (
            <p className="admin-review-copy">Chưa có lộ trình được thiết lập.</p>
          )}
          <h4>Lịch học sắp tới</h4>
          {details.sessions.length ? (
            <ul className="admin-profile-rows">
              {details.sessions.map((session) => (
                <li key={session.id}>
                  <strong>{session.title}</strong>
                  <span>
                    {adminDate(session.startAt)} · {session.teacherName ?? 'Giáo viên'} ·{' '}
                    {sessionStatusLabel(session.status)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="admin-review-copy">Chưa có buổi học sắp tới.</p>
          )}
          {!!details.digest?.weaknesses.length && (
            <>
              <h4>Nội dung cần cải thiện</h4>
              <ul className="admin-profile-rows">
                {details.digest.weaknesses.map((item) => (
                  <li key={item}>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {!!details.digest?.highlights.length && (
            <>
              <h4>Nhận xét gần đây của giáo viên</h4>
              <ul className="admin-profile-rows">
                {details.digest.highlights.slice(0, 3).map((item) => (
                  <li key={item.sessionId}>
                    <strong>{item.summary}</strong>
                    <span>{item.nextFocus ?? item.weaknesses.join(' · ')}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="admin-actions">
            <Button
              variant="secondary"
              disabled={sending || !details.digest}
              onClick={() => void sendDigest()}
            >
              {sending ? 'Đang gửi…' : 'Gửi báo cáo tiến bộ qua email'}
            </Button>
            <Link className="desk-text-link" to="/admin/enrollments?tab=teachers">
              Quản lý giáo viên phụ trách
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
