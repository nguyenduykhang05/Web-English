import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ClipboardCheck, ExternalLink, Mail, PlayCircle, Printer } from 'lucide-react';
import {
  apiJson,
  type ApiCourseExamDto,
  type ApiProgressDigestDto,
  type ApiSessionDto,
  type ApiStudentProgressDto,
} from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { WorkspaceHeading, WorkspaceEmpty } from '@/components/ui/Workspace';
import { SkillRadar } from '@/components/ui/SkillRadar';
import { CourseResultDetails } from '@/components/placement/CourseResultDetails';

const StudentHistoryPage = lazy(() => import('./StudentHistoryPage'));

type ProgressTab = 'overview' | 'history';

export default function ProgressPage({
  defaultTab = 'overview',
  inControlPanel = false,
}: { defaultTab?: ProgressTab; inControlPanel?: boolean } = {}) {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  const tab: ProgressTab = rawTab === 'history' || rawTab === 'overview' ? rawTab : defaultTab;

  const setTab = (next: ProgressTab) => {
    setParams({ tab: next }, { replace: true });
  };

  const { pushToast } = useUIStore();
  const [progress, setProgress] = useState<ApiStudentProgressDto | null>(null);
  const [digest, setDigest] = useState<ApiProgressDigestDto | null>(null);
  const [exams, setExams] = useState<ApiCourseExamDto[]>([]);
  const [sessions, setSessions] = useState<ApiSessionDto[]>([]);
  const [error, setError] = useState('');
  const [sendingDigest, setSendingDigest] = useState(false);
  const [aiBusy, setAiBusy] = useState<'weakness' | 'placement' | null>(null);
  const [aiInsight, setAiInsight] = useState<{
    title: string;
    summary: string;
    bullets: string[];
  } | null>(null);

  const load = useCallback(async () => {
    const [result, digestRes, tests, classes] = await Promise.all([
      apiJson<ApiStudentProgressDto>('/api/v1/reports/students/me/progress'),
      apiJson<ApiProgressDigestDto>('/api/v1/reports/students/me/digest?days=30'),
      apiJson<ApiCourseExamDto[]>('/api/v1/learning-paths/final-exams'),
      apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=30'),
    ]);
    setError(
      !result.ok
        ? result.message
        : !tests.ok || !classes.ok
          ? 'Một số kết quả chưa tải được. Vui lòng thử lại.'
          : '',
    );
    if (result.ok) setProgress(result.data);
    if (digestRes.ok) setDigest(digestRes.data);
    if (tests.ok) setExams(tests.data);
    if (classes.ok) setSessions(classes.data.items);
  }, []);

  const handleSendDigest = async () => {
    setSendingDigest(true);
    const res = await apiJson<{ sent: boolean; ccGuardian: boolean }>(
      '/api/v1/reports/students/me/digest/send',
      {
        method: 'POST',
        body: JSON.stringify({ days: 30 }),
      },
    );
    setSendingDigest(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa gửi được báo cáo', description: res.message });
      return;
    }
    pushToast({
      tone: 'success',
      title: 'Đã gửi báo cáo tiến bộ 30 ngày',
      description: res.data.ccGuardian
        ? 'Đã gửi vào ứng dụng, email học viên và CC email phụ huynh.'
        : 'Đã gửi vào ứng dụng và email học viên.',
    });
  };

  const runAiInsight = async (kind: 'weakness' | 'placement') => {
    setAiBusy(kind);
    const endpoint =
      kind === 'weakness' ? '/api/v1/ai/weakness-analysis' : '/api/v1/ai/placement-explanation';
    const body = kind === 'weakness' ? {} : { assessmentId: 'latest' };
    const res = await apiJson<{ summary: string; result?: Record<string, unknown> }>(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    setAiBusy(null);
    if (!res.ok) {
      pushToast({
        tone: 'danger',
        title: 'AI chưa phân tích được lúc này',
        description: res.message,
      });
      return;
    }
    const r = res.data.result ?? {};
    const bullets: string[] = [];
    if (Array.isArray(r.focusAreas)) {
      bullets.push(...r.focusAreas.map(String));
    }
    if (Array.isArray(r.prioritySkills)) {
      bullets.push(`Kỹ năng ưu tiên: ${r.prioritySkills.map(String).join(', ')}`);
    }
    if (typeof r.recommendedWeeklyPracticeMinutes === 'number') {
      bullets.push(`Khuyến nghị tự luyện: ${r.recommendedWeeklyPracticeMinutes} phút/tuần`);
    }
    setAiInsight({
      title:
        kind === 'weakness'
          ? 'Phân tích điểm yếu trọng tâm bằng AI'
          : 'Giải thích kết quả kiểm tra đầu vào bằng AI',
      summary: res.data.summary,
      bullets,
    });
  };
  useEffect(() => {
    if (tab !== 'overview') return;
    void load();
  }, [load, tab]);
  const measured = progress?.measuredSkills ?? [];
  const notes = sessions.flatMap((session) =>
    (session.quickNotes ?? []).map((note) => ({ ...note, sessionTitle: session.title })),
  );
  const sessionsWithMedia = sessions.filter(
    (s) => Boolean(s.recordingUrl) || (s.materials && s.materials.length > 0),
  );
  if (inControlPanel && rawTab === 'history') {
    return <Navigate to="/student/history" replace />;
  }
  return (
    <div className="workspace-stack">
      <WorkspaceHeading
        title={inControlPanel ? 'Năng lực & Đánh giá' : 'Tiến độ & Lịch sử'}
        visual="insight"
        description={
          inControlPanel
            ? 'Theo dõi hồ sơ 7 kỹ năng tiếng Anh, kết quả đánh giá sau buổi học và ghi chú từ vựng.'
            : 'Theo dõi năng lực 7 kỹ năng, kết quả đánh giá và nhật ký làm bài trên lộ trình.'
        }
        action={
          <Link className="workspace-button" to="/student/path?tab=assessment">
            Làm bài kiểm tra
          </Link>
        }
      />

      {!inControlPanel && (
        <div className="ws-subtabs" role="tablist" aria-label="Phân mục Tiến độ & Lịch sử">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'overview'}
            onClick={() => setTab('overview')}
          >
            Năng lực &amp; Đánh giá
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            onClick={() => setTab('history')}
          >
            Lịch sử làm bài
          </button>
        </div>
      )}

      {tab === 'history' ? (
        <Suspense fallback={<LoadingSkeleton rows={3} />}>
          <StudentHistoryPage embedded />
        </Suspense>
      ) : (
        <>
          {error && <ErrorNotice message={error} onRetry={() => void load()} />}
          {!progress ? (
            !error && <LoadingSkeleton rows={3} />
          ) : (
            <>
              <Panel className="workspace-panel">
                <div className="workspace-section-title">
                  <h2>Năng lực hiện tại</h2>
                  <span>
                    {progress.currentCefr
                      ? 'CEFR ' + progress.currentCefr
                      : 'Chưa xác định trình độ'}
                  </span>
                </div>
                {!measured.length ? (
                  <WorkspaceEmpty title="Chưa có kết quả đánh giá">
                    Làm bài kiểm tra hoặc hoàn thành buổi học để giáo viên đánh giá. Kỹ năng chưa
                    được đánh giá sẽ không được gán điểm.
                  </WorkspaceEmpty>
                ) : (
                  <div className={measured.length === 7 ? 'workspace-columns' : ''}>
                    {measured.length === 7 && (
                      <SkillRadar
                        current={progress.skillScores}
                        measuredSkills={measured}
                        maxScore={100}
                        height={280}
                      />
                    )}
                    <div className="workspace-skill-grid">
                      {Object.entries(SKILL_LABELS).map(([key, label]) => (
                        <div key={key}>
                          <span>{label.vi}</span>
                          <strong>
                            {measured.includes(key)
                              ? Math.round(
                                  progress.skillScores[key as keyof typeof progress.skillScores],
                                ) + '/100'
                              : 'Chưa đánh giá'}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Panel>
              <Panel className="workspace-panel">
                <h2>Lịch sử đánh giá năng lực</h2>
                {!progress.snapshots.length ? (
                  <WorkspaceEmpty title="Chưa có lịch sử đánh giá">
                    Kết quả bài kiểm tra và đánh giá buổi học sẽ được lưu theo thời gian.
                  </WorkspaceEmpty>
                ) : (
                  [...progress.snapshots].reverse().map((snapshot) => (
                    <article className="workspace-list-item" key={snapshot.id}>
                      <strong>
                        {{
                          session_report: 'Đánh giá sau buổi học',
                          assessment: 'Kết quả bài kiểm tra',
                          manual: 'Đánh giá của giáo viên',
                        }[snapshot.source] ?? 'Đánh giá năng lực'}
                      </strong>
                      <span>
                        {new Date(snapshot.capturedAt).toLocaleString('vi-VN')} ·{' '}
                        {snapshot.cefrLevel ? 'CEFR ' + snapshot.cefrLevel : 'Đánh giá kỹ năng'}
                      </span>
                    </article>
                  ))
                )}
              </Panel>
            </>
          )}
          <Panel className="workspace-panel">
            <div className="workspace-section-title">
              <h2>Bài kiểm tra cuối khóa</h2>
              <Link to="/student/path?tab=assessment">Xem bài kiểm tra</Link>
            </div>
            {exams.length ? (
              exams.map((exam) => (
                <article className="workspace-list-item" key={exam.id}>
                  <strong>{exam.title}</strong>
                  <span>
                    {exam.status === 'graded'
                      ? exam.passed
                        ? 'Đạt yêu cầu'
                        : 'Cần cải thiện'
                      : exam.status === 'submitted'
                        ? 'Chờ giáo viên chấm'
                        : 'Chưa làm bài'}
                  </span>
                  {exam.status === 'graded' && <CourseResultDetails exam={exam} />}
                </article>
              ))
            ) : (
              <WorkspaceEmpty title="Chưa có bài kiểm tra cuối khóa">
                Giáo viên sẽ giao bài khi bạn hoàn thành các nội dung cần thiết.
              </WorkspaceEmpty>
            )}
          </Panel>
          <Panel className="workspace-panel space-y-4">
            <div className="workspace-section-title">
              <h2>Báo cáo tiến bộ 30 ngày &amp; Phân tích AI</h2>
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={aiBusy !== null}
                  onClick={() => void runAiInsight('weakness')}
                >
                  <ClipboardCheck size={14} aria-hidden="true" />
                  <span>
                    {aiBusy === 'weakness' ? 'Đang phân tích...' : 'Phân tích điểm yếu AI'}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={aiBusy !== null}
                  onClick={() => void runAiInsight('placement')}
                >
                  <span>
                    {aiBusy === 'placement' ? 'Đang giải thích...' : 'Giải thích kết quả đầu vào'}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={sendingDigest}
                  onClick={() => void handleSendDigest()}
                >
                  <Mail size={14} aria-hidden="true" />
                  <span>{sendingDigest ? 'Đang gửi...' : 'Gửi Email / Phụ huynh'}</span>
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => window.print()}>
                  <Printer size={14} aria-hidden="true" />
                  <span>In / PDF</span>
                </Button>
              </div>
            </div>

            {digest && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-[var(--border)] text-sm">
                <div>
                  <span className="block text-xs text-[var(--text-secondary)]">
                    Buổi học 30 ngày
                  </span>
                  <strong className="text-[var(--text-primary)]">
                    {digest.attendance.completed} buổi (
                    {Math.round((digest.attendance.totalStudyMinutes / 60) * 10) / 10} giờ)
                  </strong>
                </div>
                <div>
                  <span className="block text-xs text-[var(--text-secondary)]">
                    Hoàn thành bài tập
                  </span>
                  <strong className="text-[var(--text-primary)]">
                    {digest.homework.completed}/{digest.homework.total} (
                    {digest.homework.completionRate}%)
                  </strong>
                </div>
                <div>
                  <span className="block text-xs text-[var(--text-secondary)]">
                    Từ vựng đã thuộc
                  </span>
                  <strong className="text-[var(--text-primary)]">
                    {digest.vocabMasteredCount} từ SRS
                  </strong>
                </div>
                <div>
                  <span className="block text-xs text-[var(--text-secondary)]">
                    Email phụ huynh
                  </span>
                  <strong className="text-[var(--text-primary)]">
                    {digest.hasGuardianEmail ? 'Đã kết nối CC' : 'Chưa gắn email'}
                  </strong>
                </div>
              </div>
            )}

            {aiInsight && (
              <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] space-y-2 text-sm">
                <strong className="text-[var(--text-primary)] block">{aiInsight.title}</strong>
                <p className="text-[var(--text-secondary)] leading-relaxed">{aiInsight.summary}</p>
                {aiInsight.bullets.length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-[var(--text-secondary)] space-y-0.5">
                    {aiInsight.bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Panel>

          {sessionsWithMedia.length > 0 && (
            <Panel className="workspace-panel">
              <h2>Bản ghi xem lại &amp; Tài liệu buổi học</h2>
              {sessionsWithMedia.map((ses) => (
                <article className="workspace-list-item" key={ses.id}>
                  <div>
                    <strong>{ses.title}</strong>
                    <span>
                      {new Date(ses.startAt).toLocaleDateString('vi-VN')}
                      {ses.teacherName ? ` · GV ${ses.teacherName}` : ''}
                    </span>
                    {ses.recordingNote && (
                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                        {ses.recordingNote}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {ses.recordingUrl && (
                      <a
                        href={ses.recordingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[var(--accent-text)] hover:underline"
                      >
                        <PlayCircle size={14} aria-hidden="true" />
                        <span>Xem lại buổi học</span>
                      </a>
                    )}
                    {(ses.materials ?? []).map((mat) => (
                      <a
                        key={mat.id}
                        href={mat.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:underline"
                      >
                        <span>{mat.title}</span>
                        <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                </article>
              ))}
            </Panel>
          )}

          <Panel className="workspace-panel">
            <h2>Ghi chú từ buổi học</h2>
            {notes.length ? (
              notes.map((note) => (
                <article className="workspace-list-item" key={note.id}>
                  <strong>{note.term}</strong>
                  <p>{note.correction}</p>
                  <span>{note.sessionTitle}</span>
                </article>
              ))
            ) : (
              <WorkspaceEmpty title="Chưa có ghi chú">
                Từ vựng và điểm cần sửa được giáo viên ghi trong buổi học sẽ hiển thị tại đây.
              </WorkspaceEmpty>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
