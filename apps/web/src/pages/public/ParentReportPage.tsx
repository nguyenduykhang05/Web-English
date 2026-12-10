import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarDays, CheckCircle2, Printer, ShieldCheck } from 'lucide-react';
import { apiJson, type ApiParentReportDto } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';

const SKILL_LABELS: Record<string, string> = {
  listening: 'Nghe (Listening)',
  speaking: 'Nói (Speaking)',
  reading: 'Đọc (Reading)',
  writing: 'Viết (Writing)',
  vocabulary: 'Từ vựng (Vocabulary)',
  grammar: 'Ngữ pháp (Grammar)',
  pronunciation: 'Phát âm (Pronunciation)',
};

const PACE_LABELS: Record<string, string> = {
  on_track: 'Đúng tiến độ mục tiêu',
  at_risk: 'Cần tăng nhẹ tần suất ôn tập',
  off_track: 'Cần điều chỉnh lịch học đều hơn',
};

function formatDateTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16);
  }
}

function formatDateOnly(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export default function ParentReportPage() {
  const { token } = useParams<{ token: string }>();
  const [report, setReport] = useState<ApiParentReportDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!token || token.trim().length < 16) {
      setLoading(false);
      setError('Liên kết báo cáo phụ huynh không hợp lệ.');
      return;
    }
    setLoading(true);
    const res = await apiJson<ApiParentReportDto>(
      `/api/v1/students/parent-report/${encodeURIComponent(token.trim())}`,
    );
    setLoading(false);
    if (!res.ok) {
      setError(res.message || 'Liên kết đã hết hạn hoặc không còn hiệu lực.');
      return;
    }
    setError('');
    setReport(res.data);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const timeZone = report?.timezone || 'Asia/Ho_Chi_Minh';
  const totalHours = report
    ? Math.round((report.attendance.totalStudyMinutes / 60) * 10) / 10
    : 0;

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--text-primary)] py-8 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border)]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent-text)]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>WebEnglish 1-1 · Cổng theo dõi dành cho Phụ huynh</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {report ? `Báo cáo học tập — ${report.studentName}` : 'Báo cáo học tập 1 kèm 1'}
            </h1>
            {report?.guardianName && (
              <p className="text-sm text-[var(--text-secondary)]">
                Kính gửi Phụ huynh {report.guardianName} · Chế độ xem trực tuyến (chỉ đọc)
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => window.print()}
              disabled={!report}
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>In / Lưu PDF</span>
            </Button>
            <Link
              to="/"
              className="text-sm font-medium text-[var(--accent-text)] hover:underline px-2 py-1"
            >
              Trang chủ
            </Link>
          </div>
        </header>

        {error && <ErrorNotice message={error} onRetry={() => void load()} />}

        {loading ? (
          <LoadingSkeleton rows={6} />
        ) : report ? (
          <main className="rounded-[14px] border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {/* 1. Key Summary Strip */}
            <section className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)]">
              <div className="p-5 space-y-1">
                <p className="text-xs text-[var(--text-secondary)]">Trình độ hiện tại</p>
                <p className="text-xl font-semibold text-[var(--text-primary)]">
                  {report.currentCefr ? `CEFR ${report.currentCefr}` : 'Đang đánh giá'}
                </p>
                {report.targetCefr && (
                  <p className="text-xs text-[var(--accent-text)]">Mục tiêu: {report.targetCefr}</p>
                )}
              </div>
              <div className="p-5 space-y-1">
                <p className="text-xs text-[var(--text-secondary)]">Buổi học đã hoàn thành</p>
                <p className="text-xl font-semibold text-[var(--text-primary)]">
                  {report.attendance.completed} buổi
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Tổng {totalHours} giờ · Vắng: {report.attendance.missed}
                </p>
              </div>
              <div className="p-5 space-y-1">
                <p className="text-xs text-[var(--text-secondary)]">Lịch học sắp tới</p>
                <p className="text-xl font-semibold text-[var(--text-primary)]">
                  {report.attendance.scheduled} buổi
                </p>
                <p className="text-xs text-[var(--text-secondary)]">Đã đặt lịch 1-1</p>
              </div>
              <div className="p-5 space-y-1">
                <p className="text-xs text-[var(--text-secondary)]">Nhịp độ lộ trình</p>
                <p className="text-base font-semibold text-[var(--text-primary)]">
                  {report.paceStatus ? (PACE_LABELS[report.paceStatus] ?? report.paceStatus) : 'Đang cập nhật'}
                </p>
                {report.goal?.targetScore && (
                  <p className="text-xs text-[var(--text-secondary)]">Đích: {report.goal.targetScore}</p>
                )}
              </div>
            </section>

            {/* 2. Upcoming 1-on-1 Schedule */}
            <section className="p-6 space-y-3">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Lịch học 1 kèm 1 sắp tới
                </h2>
              </div>
              {report.upcomingSessions.length === 0 ? (
                <p className="text-sm text-[var(--text-secondary)]">
                  Hiện chưa có buổi học sắp tới được đặt lịch.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                  {report.upcomingSessions.map((s) => (
                    <div
                      key={s.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <div>
                        <p className="font-medium text-[var(--text-primary)]">{s.title}</p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Giáo viên: {s.teacherName} · {s.durationMinutes} phút
                        </p>
                      </div>
                      <span className="text-xs font-medium text-[var(--accent-text)]">
                        {formatDateTime(s.startAt, timeZone)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 3. Measured Skill Profile & Focus Areas */}
            <section className="p-6 space-y-4">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Hồ sơ năng lực theo kỹ năng
              </h2>
              {report.measuredSkills.length === 0 ? (
                <p className="text-sm text-[var(--text-secondary)]">
                  Điểm từng kỹ năng sẽ hiển thị sau khi giáo viên hoàn tất đánh giá đầu vào hoặc nhận xét buổi học.
                </p>
              ) : (
                <div className="space-y-3">
                  {report.measuredSkills.map((skill) => {
                    const score = Math.round(report.skillScores[skill] ?? 0);
                    return (
                      <div key={skill} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[var(--text-primary)]">
                            {SKILL_LABELS[skill] ?? skill}
                          </span>
                          <span className="font-mono text-[var(--text-secondary)]">{score}/100</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[var(--surface-elevated)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--primary)]"
                            style={{ width: `${Math.min(100, Math.max(4, score))}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {report.weaknesses.length > 0 && (
                <div className="pt-2 border-t border-[var(--border)]">
                  <p className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Trọng tâm đang được giáo viên kèm sát:
                  </p>
                  <p className="text-sm text-[var(--text-primary)]">
                    {report.weaknesses.join(' · ')}
                  </p>
                </div>
              )}
            </section>

            {/* 4. Active Packages / Enrollments */}
            {report.enrollments.length > 0 && (
              <section className="p-6 space-y-3">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Gói học &amp; số buổi còn lại
                </h2>
                <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                  {report.enrollments.map((enr) => (
                    <div
                      key={enr.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <div>
                        <p className="font-medium text-[var(--text-primary)]">
                          {enr.courseTitle} — {enr.packageName}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {enr.teacherName ? `Giáo viên: ${enr.teacherName}` : 'Chờ xếp giáo viên'}
                          {enr.expiresAt ? ` · Hạn gói: ${formatDateOnly(enr.expiresAt, timeZone)}` : ''}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Còn {enr.remainingSessions}/{enr.purchasedSessions} buổi
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 5. Recent Teacher Feedback After Each Session */}
            <section className="p-6 space-y-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[var(--accent-text)]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Nhận xét của giáo viên sau từng buổi học
                </h2>
              </div>
              {report.recentReports.length === 0 ? (
                <p className="text-sm text-[var(--text-secondary)]">
                  Chưa có nhận xét buổi học nào được gửi. Sau mỗi buổi 1-1, giáo viên sẽ gửi báo cáo chi tiết tại đây và qua email.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                  {report.recentReports.map((rep) => (
                    <article key={rep.id} className="py-4 space-y-2 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-[var(--text-primary)]">
                          Giáo viên {rep.teacherName}
                        </strong>
                        <span className="text-xs text-[var(--text-secondary)]">
                          {formatDateOnly(rep.submittedAt, timeZone)}
                        </span>
                      </div>
                      <p className="text-[var(--text-primary)] leading-relaxed">{rep.summary}</p>
                      {rep.strengths.length > 0 && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          <strong className="text-[var(--text-primary)]">Điểm tốt:</strong>{' '}
                          {rep.strengths.join('; ')}
                        </p>
                      )}
                      {rep.weaknesses.length > 0 && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          <strong className="text-[var(--text-primary)]">Cần rèn thêm:</strong>{' '}
                          {rep.weaknesses.join('; ')}
                        </p>
                      )}
                      {rep.nextFocus && (
                        <p className="text-xs text-[var(--accent-text)]">
                          <strong>Mục tiêu buổi tới:</strong> {rep.nextFocus}
                        </p>
                      )}
                      {rep.homeworkSuggestion && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          <strong className="text-[var(--text-primary)]">Gợi ý ôn ở nhà:</strong>{' '}
                          {rep.homeworkSuggestion}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </main>
        ) : null}
      </div>
    </div>
  );
}
