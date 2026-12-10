import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import {
  apiJson,
  type ApiCourseExamDto,
  type ApiSessionDto,
  type ApiStudentProgressDto,
} from '@/lib/apiClient';
import { SKILL_LABELS } from '@/lib/utils';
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
  const tab: ProgressTab =
    rawTab === 'history' || rawTab === 'overview' ? rawTab : defaultTab;

  const setTab = (next: ProgressTab) => {
    setParams({ tab: next }, { replace: true });
  };

  const [progress, setProgress] = useState<ApiStudentProgressDto | null>(null);
  const [exams, setExams] = useState<ApiCourseExamDto[]>([]);
  const [sessions, setSessions] = useState<ApiSessionDto[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const [result, tests, classes] = await Promise.all([
      apiJson<ApiStudentProgressDto>('/api/v1/reports/students/me/progress'),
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
    if (tests.ok) setExams(tests.data);
    if (classes.ok) setSessions(classes.data.items);
  }, []);
  useEffect(() => {
    if (tab !== 'overview') return;
    void load();
  }, [load, tab]);
  const measured = progress?.measuredSkills ?? [];
  const notes = sessions.flatMap((session) =>
    (session.quickNotes ?? []).map((note) => ({ ...note, sessionTitle: session.title })),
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
                {progress.currentCefr ? 'CEFR ' + progress.currentCefr : 'Chưa xác định trình độ'}
              </span>
            </div>
            {!measured.length ? (
              <WorkspaceEmpty title="Chưa có kết quả đánh giá">
                Làm bài kiểm tra hoặc hoàn thành buổi học để giáo viên đánh giá. Kỹ năng chưa được
                đánh giá sẽ không được gán điểm.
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
