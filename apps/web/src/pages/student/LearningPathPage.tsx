import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AudioLines,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  ClipboardCheck,
  Flag,
  Headphones,
  Languages,
  Library,
  Mic,
  PenLine,
  type LucideIcon,
} from 'lucide-react';
import { apiJson, type ApiLearningPathDto, type ApiLessonDto } from '@/lib/apiClient';
import { Panel } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { WorkspaceHeading, WorkspaceEmpty } from '@/components/ui/Workspace';
import { StudentLearningGoal } from '@/components/roadmap/StudentLearningGoal';
import { LevelAssessmentPanel } from '@/components/continuity/LevelAssessmentPanel';
import { PathRevisionPanel } from '@/components/continuity/PathRevisionPanel';
import {
  PlacementDiagnosticModal,
  type ApiPlacementSubmissionDto,
} from '@/components/placement/PlacementDiagnosticModal';
import { StudentCourseExams } from '@/components/placement/StudentCourseExams';
import { SKILL_LABELS } from '@/lib/utils';
const SKILL_ICONS: Record<keyof typeof SKILL_LABELS, LucideIcon> = {
  listening: Headphones,
  speaking: Mic,
  reading: BookOpen,
  writing: PenLine,
  vocabulary: Languages,
  grammar: Braces,
  pronunciation: AudioLines,
};

export default function LearningPathPage() {
  const [params] = useSearchParams();
  const tab = ['goal', 'assessment', 'roadmap', 'resources'].includes(params.get('tab') ?? '')
    ? params.get('tab')!
    : 'roadmap';
  const [path, setPath] = useState<ApiLearningPathDto | null>(null);
  const [placement, setPlacement] = useState<ApiPlacementSubmissionDto | null>(null);
  const [lessons, setLessons] = useState<ApiLessonDto[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [examOpen, setExamOpen] = useState(false);
  const load = useCallback(async () => {
    const [plan, submission, materials] = await Promise.all([
      apiJson<ApiLearningPathDto | null>('/api/v1/learning-paths/me'),
      apiJson<ApiPlacementSubmissionDto | null>(
        '/api/v1/learning-paths/placement-submissions/my-active',
      ),
      apiJson<ApiLessonDto[]>('/api/v1/curriculum/lessons'),
    ]);
    setError(
      !plan.ok
        ? plan.message
        : !submission.ok || !materials.ok
          ? 'Một số dữ liệu chưa tải được. Vui lòng thử lại.'
          : '',
    );
    if (plan.ok) setPath(plan.data);
    if (submission.ok) setPlacement(submission.data);
    if (materials.ok) setLessons(materials.data);
    setReady(true);
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('learning-updated', refresh);
    return () => window.removeEventListener('learning-updated', refresh);
  }, [load]);
  const stages = path?.milestones.filter((stage) => stage.status !== 'rejected') ?? [];
  return (
    <div className="workspace-stack">
      <WorkspaceHeading
        title="Lộ trình học"
        description="Từ mục tiêu của bạn đến kế hoạch học dựa trên kết quả đánh giá thực tế."
        visual="study"
      />
      <nav className="workspace-tabs" aria-label="Nội dung lộ trình">
        {Object.entries({
          goal: 'Mục tiêu học tập',
          assessment: 'Kiểm tra năng lực',
          roadmap: 'Lộ trình học',
          resources: 'Tài liệu học',
        }).map(([key, label]) => (
          <Link key={key} to={'?tab=' + key} aria-current={tab === key ? 'page' : undefined}>
            {key === 'goal' ? (
              <Flag size={16} />
            ) : key === 'assessment' ? (
              <ClipboardCheck size={16} />
            ) : key === 'roadmap' ? (
              <BookOpen size={16} />
            ) : (
              <Library size={16} />
            )}
            {label}
          </Link>
        ))}
      </nav>
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      {tab === 'goal' && <StudentLearningGoal />}
      {tab === 'assessment' && (
        <>
          <LevelAssessmentPanel onChanged={() => void load()} />
          <details className="workspace-disclosure">
            <summary>Bài kiểm tra do giáo viên giao</summary>
            <Panel className="workspace-panel">
              <h2>Bài đánh giá có giáo viên chấm</h2>
              <p>
                {placement
                  ? placement.status === 'graded'
                    ? 'Bài đã được chấm. Xem nhận xét và các kỹ năng được giáo viên đánh giá.'
                    : 'Bài đã được nộp và đang chờ giáo viên chấm.'
                  : 'Làm bài đầu vào để giáo viên đánh giá và nhận xét năng lực của bạn.'}
              </p>
              <Button onClick={() => setExamOpen(true)}>
                {placement ? 'Xem bài và kết quả' : 'Làm bài đánh giá đầu vào'}
              </Button>
            </Panel>
            <StudentCourseExams />
          </details>
        </>
      )}
      {tab === 'roadmap' &&
        (!ready ? (
          <LoadingSkeleton rows={3} />
        ) : !path ? (
          <Panel className="workspace-panel">
            <WorkspaceEmpty
              title="Chưa có lộ trình học"
              to="?tab=assessment"
              action="Mở kiểm tra năng lực"
            >
              Lộ trình chỉ được lập khi có kết quả đánh giá thực tế và mục tiêu học tập. Hoàn thành
              bài kiểm tra, chọn mục tiêu rồi giáo viên sẽ xác nhận kế hoạch phù hợp.
            </WorkspaceEmpty>
            <Link className="text-accent underline" to="?tab=goal">
              Chọn mục tiêu học tập
            </Link>
          </Panel>
        ) : (
          <>
            <Panel className="workspace-panel">
              <div className="workspace-section-title">
                <h2 title={path.title}>Tiến trình của bạn</h2>
                <span>Mục tiêu: {path.targetCefr}</span>
              </div>
              <p className="mb-4">Mở từng chặng để xem nội dung.</p>
              {stages.map((stage) => {
                const SkillIcon = SKILL_ICONS[stage.skillFocus];
                return (
                  <details className="path-stage" key={stage.id} data-stage-status={stage.status}>
                    <summary>
                      <span className="path-stage-number">
                        {stage.status === 'completed' ? (
                          <Check size={16} />
                        ) : (
                          <SkillIcon size={16} />
                        )}
                      </span>
                      <span className="path-stage-copy">
                        <strong>{stage.title}</strong>
                        <span>
                          {SKILL_LABELS[stage.skillFocus].vi} ·{' '}
                          {stage.status === 'proposed' ? 'Dự kiến ' : ''}
                          {stage.plannedSessions} buổi
                        </span>
                      </span>
                      <span className="path-stage-count">
                        <strong>
                          {stage.completedSessions}/{stage.plannedSessions}
                        </strong>
                        <small>buổi đã đánh giá</small>
                      </span>
                      <span className="workspace-status">
                        {
                          {
                            proposed: 'Chờ giáo viên duyệt',
                            pending: 'Chưa bắt đầu',
                            in_progress: 'Đang học',
                            completed: 'Đã hoàn thành',
                            rejected: 'Không áp dụng',
                          }[stage.status]
                        }
                      </span>
                      <ChevronDown size={16} />
                    </summary>
                    <div>
                      <p>{stage.description}</p>
                      <span>
                        {SKILL_LABELS[stage.skillFocus].vi} · {stage.completedSessions}/
                        {stage.plannedSessions} buổi đã được đánh giá
                      </span>
                      <progress
                        aria-label={'Tiến độ ' + stage.title}
                        value={stage.completedSessions}
                        max={Math.max(1, stage.plannedSessions)}
                      />
                    </div>
                  </details>
                );
              })}
            </Panel>
            <details className="workspace-disclosure">
              <summary>Căn cứ đánh giá &amp; điều chỉnh</summary>
              <PathRevisionPanel />
            </details>
          </>
        ))}
      {tab === 'resources' && (
        <Panel className="workspace-panel">
          <h2>Tài liệu học tập</h2>
          {lessons.length ? (
            lessons.map((lesson) => (
              <article key={lesson.id} className="workspace-list-item">
                <strong>{lesson.title}</strong>
                <p>{lesson.description}</p>
                <span>
                  {SKILL_LABELS[lesson.skillFocus].vi} · {lesson.cefrLevel}
                </span>
                {lesson.sourceUrl && (
                  <a
                    href={lesson.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent underline"
                  >
                    Mở tài liệu {lesson.sourceName ?? ''}
                  </a>
                )}
              </article>
            ))
          ) : (
            <WorkspaceEmpty title="Chưa có tài liệu được đăng">
              Tài liệu sẽ xuất hiện khi trung tâm hoặc giáo viên cập nhật.
            </WorkspaceEmpty>
          )}
        </Panel>
      )}
      <PlacementDiagnosticModal
        isOpen={examOpen}
        onClose={() => setExamOpen(false)}
        onGradedSuccess={async () => {
          await load();
        }}
      />
    </div>
  );
}
