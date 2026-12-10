import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  AudioLines,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  Headphones,
  Languages,
  Mic,
  PenLine,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { apiJson, type ApiLearningPathDto, type ApiLessonDto } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Panel } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { WorkspaceEmpty } from '@/components/ui/Workspace';
import { CourseRoadmapHub } from '@/components/roadmap/CourseRoadmapHub';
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

type PathTab = 'roadmap' | 'plan' | 'goal' | 'assessment' | 'resources';

export default function LearningPathPage({
  forcedTab,
  embedded = false,
}: {
  forcedTab?: PathTab;
  embedded?: boolean;
} = {}) {
  const [params] = useSearchParams();
  const rawTab = params.get('tab') ?? '';
  const tab: PathTab =
    forcedTab ??
    (rawTab === 'plan' || rawTab === 'goal' || rawTab === 'assessment' || rawTab === 'resources'
      ? rawTab
      : 'roadmap');

  const { pushToast } = useUIStore();
  const [path, setPath] = useState<ApiLearningPathDto | null>(null);
  const [placement, setPlacement] = useState<ApiPlacementSubmissionDto | null>(null);
  const [lessons, setLessons] = useState<ApiLessonDto[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [examOpen, setExamOpen] = useState(false);
  const [proposingPath, setProposingPath] = useState(false);

  const handleRequestAiPathProposal = async () => {
    setProposingPath(true);
    let res = await apiJson<{ summary?: string }>('/api/v1/ai/path-proposal', {
      method: 'POST',
      body: JSON.stringify({ focusGoal: path?.goalType }),
    });
    if (!res.ok && res.status === 403) {
      await apiJson('/api/v1/students/me', {
        method: 'PATCH',
        body: JSON.stringify({
          consents: { dataPrivacyAccepted: true, aiProcessingAccepted: true },
        }),
      });
      res = await apiJson<{ summary?: string }>('/api/v1/ai/path-proposal', {
        method: 'POST',
        body: JSON.stringify({ focusGoal: path?.goalType }),
      });
    }
    setProposingPath(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa tạo được chặng AI đề xuất', description: res.message });
      return;
    }
    pushToast({
      tone: 'success',
      title: 'AI đã đề xuất thêm chặng bổ sung',
      description: 'Chặng mới đang ở trạng thái chờ giáo viên 1-1 kiểm duyệt.',
    });
    await load();
  };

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
    if (tab === 'roadmap') return;
    void load();
    const refresh = () => void load();
    window.addEventListener('learning-updated', refresh);
    return () => window.removeEventListener('learning-updated', refresh);
  }, [load, tab]);

  if (tab === 'roadmap') {
    return <CourseRoadmapHub />;
  }

  const stages = path?.milestones.filter((stage) => stage.status !== 'rejected') ?? [];

  return (
    <div className="workspace-stack">
      {!embedded && (
        <div>
          <Link
            to="/student/path"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
          >
            <ArrowLeft size={15} />
            <span>Quay lại Khóa học &amp; Lộ trình</span>
          </Link>
        </div>
      )}
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      {tab === 'goal' && <StudentLearningGoal />}

      {tab === 'assessment' && (
        <>
          <LevelAssessmentPanel onChanged={() => void load()} />
          <Panel className="workspace-panel space-y-2">
            <h2>Bài đánh giá có giáo viên chấm</h2>
            <p>
              {placement
                ? placement.status === 'graded'
                  ? 'Bài đã được chấm. Xem nhận xét và các kỹ năng được giáo viên đánh giá.'
                  : 'Bài đã được nộp và đang chờ giáo viên chấm.'
                : 'Làm bài đầu vào hoặc tạo đề AI để đánh giá điểm mạnh/yếu và nhận lộ trình cá nhân hóa.'}
            </p>
            <Button onClick={() => setExamOpen(true)}>
              {placement ? 'Xem bài và kết quả' : 'Mở bài kiểm tra đầu vào'}
            </Button>
          </Panel>
          <StudentCourseExams />
        </>
      )}

      {tab === 'plan' &&
        (!ready ? (
          <LoadingSkeleton rows={3} />
        ) : !path ? (
          <Panel className="workspace-panel">
            <WorkspaceEmpty
              title="Chưa có kế hoạch học 1-1"
              to="?tab=assessment"
              action="Mở kiểm tra năng lực"
            >
              Lộ trình 1-1 chỉ được lập khi có kết quả đánh giá thực tế và mục tiêu học tập. Hoàn
              thành bài kiểm tra, chọn mục tiêu rồi giáo viên sẽ xác nhận kế hoạch phù hợp.
            </WorkspaceEmpty>
            <Link className="text-accent underline" to="?tab=goal">
              Chọn mục tiêu học tập
            </Link>
          </Panel>
        ) : (
          <>
            <Panel className="workspace-panel">
              <div className="workspace-section-title">
                <h2 title={path.title}>Kế hoạch 1-1 với giáo viên</h2>
                <div className="flex flex-wrap items-center gap-3">
                  <span>Mục tiêu: {path.targetCefr}</span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={proposingPath}
                    onClick={() => void handleRequestAiPathProposal()}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    <span>{proposingPath ? 'AI đang đề xuất...' : 'AI đề xuất chặng bổ sung'}</span>
                  </Button>
                </div>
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
