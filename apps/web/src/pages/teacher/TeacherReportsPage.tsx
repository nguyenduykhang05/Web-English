import { SectionBanner } from '@/components/ui/SectionBanner';
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Award, CheckCircle2, ClipboardCheck, Clock, Plus, Sparkles } from 'lucide-react';

import {
  apiJson,
  getAccessToken,
  getStoredAuthUser,
  type ApiPayrollDto,
  type ApiQuickNoteDto,
  type ApiSessionDto,
} from '@/lib/apiClient';
import { formatLocalDateTime, formatVND, SKILL_LABELS } from '@/lib/utils';
import { usePlatformStore } from '@/stores/usePlatformStore';
import { useUIStore } from '@/stores/useUIStore';
import type { SkillKey } from '@/types/domain';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import {
  GoalEvaluationFields,
  type GoalOutcome,
} from '@/components/continuity/GoalEvaluationFields';
import {
  TeacherPlacementGradingModal,
  type ApiPlacementSubmissionItem,
} from '@/components/placement/TeacherPlacementGradingModal';

const CORE_REPORT_SKILLS: SkillKey[] = [
  'speaking',
  'listening',
  'pronunciation',
  'vocabulary',
  'grammar',
];

export function TeacherReportsPage() {
  const { pushToast } = useUIStore();
  const [searchParams] = useSearchParams();
  const { sessions, mistakesVocab } = usePlatformStore();

  const [liveCompleted, setLiveCompleted] = useState<
    | {
        id: string;
        title: string;
        dateLabel: string;
        studentName: string;
        reportSubmitted: boolean;
        isLiveApi: boolean;
      }[]
    | null
  >(null);

  const fallbackCompleted = sessions
    .filter((s) => s.status === 'completed')
    .map((s) => ({
      id: s.id,
      title: s.title,
      dateLabel: s.dateLabel,
      studentName: s.studentName,
      reportSubmitted: s.reportSubmitted,
      isLiveApi: false,
    }));

  const completedSessions = liveCompleted ?? fallbackCompleted;
  const requestedSessionId = searchParams.get('sessionId');
  const [selectedId, setSelectedId] = useState(
    requestedSessionId ||
      completedSessions.find((s) => !s.reportSubmitted)?.id ||
      completedSessions[0]?.id ||
      '',
  );
  const [liveQuickNotes, setLiveQuickNotes] = useState<ApiQuickNoteDto[] | null>(null);
  const [summary, setSummary] = useState('');
  const [strengthsText, setStrengthsText] = useState('');
  const [weaknessesText, setWeaknessesText] = useState('');
  const [nextFocus, setNextFocus] = useState('');
  const [includeSkillScores, setIncludeSkillScores] = useState(false);
  const [skillRatings, setSkillRatings] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [goals, setGoals] = useState<{ code: string; label: string }[]>([]);
  const [goalOutcomes, setGoalOutcomes] = useState<GoalOutcome[]>([]);
  const [extraVocab, setExtraVocab] = useState<{ term: string; correction: string }[]>([]);
  const [newTerm, setNewTerm] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const draftKey = `we-report-draft:${getStoredAuthUser()?.id || 'preview'}:${selectedId}`;
  useEffect(() => {
    setExtraVocab([]);
    setNewTerm('');
    setNewMeaning('');
    setSkillRatings({});
    setIncludeSkillScores(false);
    if (getAccessToken()) {
      setSummary('');
      setStrengthsText('');
      setWeaknessesText('');
      setNextFocus('');
    }
  }, [selectedId]);
  const saveDraft = () => {
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          summary,
          strengthsText,
          weaknessesText,
          nextFocus,
          skillRatings,
          includeSkillScores,
          extraVocab,
          goalOutcomes,
        }),
      );
      pushToast({ tone: 'success', title: 'Đã lưu nháp trên thiết bị này' });
    } catch {
      pushToast({ tone: 'danger', title: 'Chưa lưu được nháp. Vui lòng giữ trang đang mở.' });
    }
  };
  const restoreDraft = () => {
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(draftKey) || 'null');
      if (!stored || typeof stored !== 'object') return;
      if ('goalOutcomes' in stored && Array.isArray(stored.goalOutcomes)) {
        const valid = stored.goalOutcomes.filter(
          (item): item is GoalOutcome =>
            item &&
            typeof item.code === 'string' &&
            typeof item.evidence === 'string' &&
            ['achieved', 'partial', 'not_achieved', 'not_observed'].includes(item.status),
        );
        setGoalOutcomes(valid.filter((item) => goals.some((goal) => goal.code === item.code)));
      }
      if ('summary' in stored && typeof stored.summary === 'string') setSummary(stored.summary);
      if ('strengthsText' in stored && typeof stored.strengthsText === 'string')
        setStrengthsText(stored.strengthsText);
      if ('weaknessesText' in stored && typeof stored.weaknessesText === 'string')
        setWeaknessesText(stored.weaknessesText);
      if ('nextFocus' in stored && typeof stored.nextFocus === 'string')
        setNextFocus(stored.nextFocus);
      if ('includeSkillScores' in stored && typeof stored.includeSkillScores === 'boolean')
        setIncludeSkillScores(stored.includeSkillScores);
      if (
        'skillRatings' in stored &&
        stored.skillRatings &&
        typeof stored.skillRatings === 'object'
      ) {
        const ratings: Record<string, number> = {};
        for (const [key, value] of Object.entries(stored.skillRatings)) {
          if (
            [
              'listening',
              'speaking',
              'reading',
              'writing',
              'vocabulary',
              'grammar',
              'pronunciation',
            ].includes(key) &&
            typeof value === 'number' &&
            value >= 0 &&
            value <= 100
          )
            ratings[key] = value;
        }
        setSkillRatings(ratings);
      }
      if ('extraVocab' in stored && Array.isArray(stored.extraVocab)) {
        setExtraVocab(
          stored.extraVocab.filter((item: unknown): item is { term: string; correction: string } =>
            Boolean(
              item &&
              typeof item === 'object' &&
              'term' in item &&
              typeof item.term === 'string' &&
              'correction' in item &&
              typeof item.correction === 'string',
            ),
          ),
        );
      }
    } catch {
      pushToast({ tone: 'danger', title: 'Không đọc được nháp trên thiết bị.' });
    }
  };

  // Placement Tests assigned to teacher
  const [activeTab, setActiveTab] = useState<'sessions' | 'placement'>('sessions');
  const [assignedSubmissions, setAssignedSubmissions] = useState<ApiPlacementSubmissionItem[]>([]);
  const [gradingTarget, setGradingTarget] = useState<ApiPlacementSubmissionItem | null>(null);

  const loadPlacementSubmissions = async () => {
    if (!getAccessToken()) return;
    const res = await apiJson<ApiPlacementSubmissionItem[]>(
      '/api/v1/learning-paths/placement-submissions',
    );
    if (res.ok) {
      const list = res.data;
      setAssignedSubmissions(list);
    }
  };

  useEffect(() => {
    const loadSessions = async () => {
      if (!getAccessToken()) return;
      void loadPlacementSubmissions();
      const [sesRes, dashRes] = await Promise.all([
        apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?status=completed'),
        apiJson<{ pendingReports: { sessionId: string }[] }>('/api/v1/dashboards/teacher'),
      ]);
      const pendingSet = new Set(
        (dashRes.ok ? dashRes.data.pendingReports : []).map((p) => p.sessionId),
      );
      if (sesRes.ok) {
        const mapped = sesRes.data.items.map((s) => ({
          id: s.id,
          title: s.title,
          dateLabel: formatLocalDateTime(s.startAt, s.teacherTimezone ?? 'Asia/Ho_Chi_Minh')
            .dateLabel,
          studentName: s.studentName ?? s.studentId,
          reportSubmitted: dashRes.ok ? !pendingSet.has(s.id) : false,
          isLiveApi: true,
        }));
        setLiveCompleted(mapped);
        if (requestedSessionId && mapped.some((m) => m.id === requestedSessionId)) {
          setSelectedId(requestedSessionId);
        } else {
          const firstPending = mapped.find((m) => !m.reportSubmitted);
          setSelectedId((firstPending ?? mapped[0])?.id || '');
        }
      }
    };
    void loadSessions();
  }, [requestedSessionId]);

  const selectedSession = completedSessions.find((s) => s.id === selectedId);

  useEffect(() => {
    const loadSelectedSessionQuickNotes = async () => {
      if (!selectedSession?.isLiveApi || !selectedId || !getAccessToken()) {
        setLiveQuickNotes(null);
        return;
      }
      const sesDetail = await apiJson<ApiSessionDto>(`/api/v1/sessions/${selectedId}`);
      if (sesDetail.ok) {
        setLiveQuickNotes(sesDetail.data.quickNotes ?? []);
        setGoals(sesDetail.data.learningGoals ?? []);
        setGoalOutcomes([]);
        const report = await apiJson<{ report: { goalOutcomes?: GoalOutcome[] } | null }>(
          `/api/v1/reports/sessions/${selectedId}`,
        );
        if (report.ok && report.data.report?.goalOutcomes)
          setGoalOutcomes(report.data.report.goalOutcomes);
      }
    };
    void loadSelectedSessionQuickNotes();
  }, [selectedId, selectedSession?.isLiveApi]);

  const displayedVocabItems = selectedSession?.isLiveApi ? (liveQuickNotes ?? []) : mistakesVocab;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedId || !summary.trim()) return;

    if (selectedSession?.isLiveApi && getAccessToken()) {
      setSubmitting(true);
      const strengths = strengthsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const weaknesses = weaknessesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await apiJson(`/api/v1/reports/sessions/${selectedId}`, {
        method: 'PUT',
        body: JSON.stringify({
          summary: summary.trim(),
          goalOutcomes,
          strengths: strengths.length > 0 ? strengths : ['Tương tác tự tin'],
          weaknesses: weaknesses.length > 0 ? weaknesses : ['Cần chú ý âm cuối'],
          nextFocus: nextFocus.trim() || undefined,
          skillRatings: includeSkillScores ? skillRatings : undefined,
          vocabItems: extraVocab.length
            ? [
                ...displayedVocabItems.map((item) => ({
                  term: item.term,
                  correction: item.correction,
                  contextNote: item.contextNote,
                })),
                ...extraVocab,
              ]
            : undefined,
        }),
      });
      setSubmitting(false);

      if (!res.ok) {
        pushToast({ tone: 'danger', title: 'Nộp báo cáo thất bại', description: res.message });
        return;
      }

      setLiveCompleted((prev) =>
        prev
          ? prev.map((item) => (item.id === selectedId ? { ...item, reportSubmitted: true } : item))
          : prev,
      );
      pushToast({
        tone: 'success',
        title: 'Đã nộp báo cáo buổi học lên máy chủ',
        description: includeSkillScores
          ? 'Đã đồng bộ từ vựng trong lớp & cập nhật EMA 7 kỹ năng cho học viên.'
          : 'Tự động đồng bộ từ vựng trong phòng học & thông báo cho học viên.',
      });
      return;
    }

    pushToast({ tone: 'danger', title: 'Vui lòng đăng nhập lại trước khi gửi đánh giá.' });
    return;
    pushToast({
      tone: 'success',
      title: 'Đã nộp báo cáo buổi học thành công',
      description: 'Học viên đã nhận được tóm tắt lỗi, từ vựng và điểm 7 kỹ năng mới.',
    });
  };

  return (
    <div className="space-y-6">
      <SectionBanner kind="insight">
        <div>
          <h1 className="text-2xl font-bold text-ink">Ghi nhận sau buổi học</h1>
          <p className="text-sm text-ink-secondary mt-0.5">
            Ghi nhận nhận xét sau buổi học hoặc chấm bài kiểm tra đầu vào được Admin phân công để
            kích hoạt lộ trình 1-1.
          </p>
        </div>
      </SectionBanner>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-hairline pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('sessions')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ui-transition cursor-pointer ${
            activeTab === 'sessions'
              ? 'bg-accent text-white shadow-xs'
              : 'text-ink-secondary hover:bg-subtle hover:text-ink'
          }`}
        >
          <ClipboardCheck className="h-4 w-4" />
          <span>Đánh giá sau buổi học ({completedSessions.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('placement')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ui-transition cursor-pointer ${
            activeTab === 'placement'
              ? 'bg-accent text-white shadow-xs'
              : 'text-ink-secondary hover:bg-subtle hover:text-ink'
          }`}
        >
          <Award className="h-4 w-4" />
          <span>Chấm bài kiểm tra đầu vào</span>
          {assignedSubmissions.filter((s) => s.status === 'assigned').length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-[11px] font-extrabold">
              {assignedSubmissions.filter((s) => s.status === 'assigned').length} cần chấm
            </span>
          )}
        </button>
      </div>

      {activeTab === 'placement' ? (
        <div className="space-y-4">
          {assignedSubmissions.length === 0 ? (
            <Panel className="py-12 text-center text-ink-muted text-sm">
              Bạn chưa có bài kiểm tra đầu vào nào được phân công.
            </Panel>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {assignedSubmissions.map((sub) => {
                const isGraded = sub.status === 'graded';
                const bandLabel =
                  sub.overallScore !== undefined
                    ? sub.overallScore <= 9
                      ? `IELTS Band ${sub.overallScore}`
                      : `${sub.overallScore}/100`
                    : 'Chưa có điểm';

                return (
                  <Panel key={sub._id} className="space-y-3 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-lg bg-accent/10 text-accent font-bold text-xs uppercase">
                          Mục tiêu: {sub.targetGoal}
                        </span>
                        {isGraded ? (
                          <Badge tone="completed">
                            <CheckCircle2 className="h-3 w-3 mr-1 inline" />
                            Đã nhận xét: {bandLabel} · {sub.cefrLevel}
                          </Badge>
                        ) : (
                          <Badge tone="proposed">
                            <Clock className="h-3 w-3 mr-1 inline" />
                            Tự chấm: {bandLabel} · Chờ nhận xét
                          </Badge>
                        )}
                      </div>

                      <h4 className="font-bold text-sm text-ink">{sub.studentName}</h4>
                      <p className="text-xs text-ink-muted">{sub.studentEmail}</p>
                      <p className="text-xs text-ink-secondary">Đề thi: {sub.testTitle}</p>

                      <div className="p-2.5 rounded-xl bg-subtle border border-hairline/80 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-ink-secondary font-medium">Kết quả tự động:</span>
                          <span className="font-bold text-accent font-mono">
                            {bandLabel} ({sub.cefrLevel || 'A1'})
                          </span>
                        </div>
                        {sub.submissionNote && (
                          <p className="text-[11px] text-ink-muted italic">
                            &quot;{sub.submissionNote}&quot;
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-hairline flex items-center justify-between">
                      <span className="text-[11px] text-ink-muted">
                        Nộp lúc: {new Date(sub.submittedAt).toLocaleDateString('vi-VN')}
                      </span>
                      <Button
                        variant={isGraded ? 'secondary' : 'primary'}
                        size="sm"
                        onClick={() => setGradingTarget(sub)}
                        className="font-bold shadow-xs bg-accent text-white hover:opacity-95"
                      >
                        <Sparkles className="h-3.5 w-3.5 mr-1" />
                        <span>
                          {isGraded
                            ? 'Xem lại nhận xét & Lời khuyên'
                            : 'Xem bài làm & Gửi lời khuyên →'}
                        </span>
                      </Button>
                    </div>
                  </Panel>
                );
              })}
            </div>
          )}
        </div>
      ) : !completedSessions.length ? (
        <Panel>
          <h2 className="text-lg font-bold">Chưa có buổi học để đánh giá</h2>
          <p className="mt-2 text-ink-secondary">
            Sau khi buổi học kết thúc, bạn có thể chọn buổi học tại đây để nhận xét và ghi nhận năng
            lực học viên.
          </p>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-5 items-start">
          <Panel className="space-y-2">
            <h2 className="text-sm font-bold text-ink mb-2">Danh sách buổi đã dạy</h2>
            <div className="divide-y divide-hairline">
              {completedSessions.map((ses) => (
                <button
                  key={ses.id}
                  type="button"
                  onClick={() => setSelectedId(ses.id)}
                  className={`w-full text-left py-3 px-3 rounded-[var(--radius-sm)] cursor-pointer ui-transition ${
                    selectedId === ses.id ? 'bg-accent-soft/70' : 'hover:bg-subtle'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-ink truncate">{ses.title}</span>
                    {ses.reportSubmitted ? (
                      <Badge tone="completed">Đã nộp</Badge>
                    ) : (
                      <Badge tone="proposed">Chờ nộp</Badge>
                    )}
                  </div>
                  <p className="text-xs font-mono text-ink-muted mt-1">
                    {ses.dateLabel} · {ses.studentName}
                  </p>
                </button>
              ))}
            </div>
          </Panel>

          <Panel>
            <form onSubmit={handleSubmit} className="space-y-4">
              <GoalEvaluationFields goals={goals} value={goalOutcomes} onChange={setGoalOutcomes} />
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-ink flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span>{selectedSession?.studentName || 'Chọn học viên và buổi học'}</span>
                </h2>
                <span className="text-xs font-mono text-ink-muted">Chỉnh sửa được trong 48h</span>
              </div>

              <fieldset className="quick-skill-rating">
                <legend>Kỹ năng đã quan sát</legend>
                <p className="muted-copy">
                  Mỗi chấm tương ứng 20 điểm trên thang 100 hiện có. Điểm chỉ cập nhật khi chọn lưu
                  báo cáo.
                </p>
                {(['listening', 'speaking', 'reading', 'writing'] as const).map((skill, index) => (
                  <div key={skill} className="skill-dot-row">
                    <span>{['Nghe', 'Nói', 'Đọc', 'Viết'][index]}</span>
                    <div role="group" aria-label={`Đánh giá ${SKILL_LABELS[skill].vi}`}>
                      {[1, 2, 3, 4, 5].map((value) => (
                        <button
                          key={value}
                          type="button"
                          className="skill-dot"
                          aria-label={`${SKILL_LABELS[skill].vi}: ${value}/5, ${value * 20}/100 điểm`}
                          aria-pressed={(skillRatings[skill] ?? 0) >= value * 20}
                          onClick={() => {
                            setIncludeSkillScores(true);
                            setSkillRatings((previous) => ({ ...previous, [skill]: value * 20 }));
                          }}
                        >
                          <span aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                    <strong>
                      {skillRatings[skill] === undefined
                        ? 'Chưa chấm'
                        : `${skillRatings[skill]}/100`}
                    </strong>
                  </div>
                ))}
              </fieldset>

              <div className="p-3 rounded-[var(--radius-md)] bg-subtle space-y-2">
                <p className="text-xs font-semibold text-ink">
                  Thẻ Lỗi &amp; Từ vựng tự động lấy từ Phòng học ({displayedVocabItems.length} mục):
                </p>
                {displayedVocabItems.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    Buổi học này chưa gắn thẻ lỗi/từ vựng nào.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {displayedVocabItems.map((m) => (
                      <Badge key={m.id} tone="neutral" className="font-mono">
                        {m.term} → {m.correction}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="report-summary"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Nhận xét tổng quan &amp; Định hướng buổi sau
                </label>
                <textarea
                  id="report-summary"
                  required
                  minLength={5}
                  maxLength={3000}
                  rows={4}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="w-full p-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-sm text-ink"
                />
              </div>

              <fieldset className="report-vocab">
                <legend>Từ cần luyện lại</legend>
                <div className="chip-row">
                  {extraVocab.map((item, index) => (
                    <Badge key={`${item.term}-${index}`}>
                      <span lang="en-US">{item.term}</span> · {item.correction}
                    </Badge>
                  ))}
                </div>
                <div className="report-vocab-inputs">
                  <label>
                    Từ tiếng Anh
                    <input
                      value={newTerm}
                      maxLength={200}
                      onChange={(event) => setNewTerm(event.target.value)}
                      lang="en-US"
                    />
                  </label>
                  <label>
                    Nghĩa hoặc cách sửa
                    <input
                      value={newMeaning}
                      maxLength={400}
                      onChange={(event) => setNewMeaning(event.target.value)}
                    />
                  </label>
                  <Button
                    variant="secondary"
                    disabled={
                      !newTerm.trim() ||
                      !newMeaning.trim() ||
                      extraVocab.length + displayedVocabItems.length >= 50
                    }
                    onClick={() => {
                      setExtraVocab((previous) => [
                        ...previous,
                        { term: newTerm.trim(), correction: newMeaning.trim() },
                      ]);
                      setNewTerm('');
                      setNewMeaning('');
                    }}
                  >
                    <Plus aria-hidden="true" />
                    Thêm từ
                  </Button>
                </div>
              </fieldset>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="report-strengths"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Điểm mạnh (mỗi dòng 1 ý)
                  </label>
                  <textarea
                    id="report-strengths"
                    rows={2}
                    value={strengthsText}
                    onChange={(e) => setStrengthsText(e.target.value)}
                    className="w-full p-2.5 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor="report-weaknesses"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Điểm cần cải thiện (mỗi dòng 1 ý)
                  </label>
                  <textarea
                    id="report-weaknesses"
                    rows={2}
                    value={weaknessesText}
                    onChange={(e) => setWeaknessesText(e.target.value)}
                    className="w-full p-2.5 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="report-next-focus"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  Trọng tâm buổi học kế tiếp
                </label>
                <input
                  id="report-next-focus"
                  type="text"
                  value={nextFocus}
                  onChange={(e) => setNextFocus(e.target.value)}
                  className="w-full h-9 px-3 rounded-[var(--radius-md)] bg-surface border border-hairline-strong text-xs text-ink"
                />
              </div>

              <div className="p-3 rounded-[var(--radius-md)] bg-subtle border border-hairline space-y-2.5">
                <label className="flex items-center justify-between gap-2 text-xs font-semibold text-ink cursor-pointer">
                  <span>Cập nhật điểm kỹ năng sau buổi học (EMA → Radar tiến bộ)</span>
                  <input
                    type="checkbox"
                    checked={includeSkillScores}
                    onChange={(e) => setIncludeSkillScores(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>
                {includeSkillScores && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {CORE_REPORT_SKILLS.map((sk) => (
                      <label key={sk} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink-secondary">{SKILL_LABELS[sk].vi}</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={20}
                            max={100}
                            value={skillRatings[sk] ?? 0}
                            onChange={(e) =>
                              setSkillRatings((prev) => ({ ...prev, [sk]: Number(e.target.value) }))
                            }
                            className="w-24 accent-[var(--accent)]"
                          />
                          <span className="font-mono font-bold text-ink w-7 text-right">
                            {skillRatings[sk] ?? '—'}
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="chip-row">
                <Button variant="secondary" disabled={!selectedId} onClick={saveDraft}>
                  Lưu nháp trên thiết bị
                </Button>
                <Button variant="ghost" disabled={!selectedId} onClick={restoreDraft}>
                  Khôi phục nháp
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={submitting || !selectedId}
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>{submitting ? 'Đang lưu...' : 'Lưu và chia sẻ cho học viên'}</span>
                </Button>
                {/* TODO(ui-parent-report): There is no dedicated parent delivery endpoint. Keep the existing student notification flow. */}
                <Button disabled variant="secondary">
                  Gửi phụ huynh · Sắp có
                </Button>
              </div>
            </form>
          </Panel>
        </div>
      )}

      {/* Teacher Placement Grading Modal */}
      <TeacherPlacementGradingModal
        submission={gradingTarget}
        onClose={() => setGradingTarget(null)}
        onGraded={() => void loadPlacementSubmissions()}
      />
    </div>
  );
}

export function TeacherEarningsPage() {
  const [livePayrolls, setLivePayrolls] = useState<ApiPayrollDto[] | null>(null);

  useEffect(() => {
    const loadPayrolls = async () => {
      if (!getAccessToken()) return;
      const res = await apiJson<ApiPayrollDto[]>('/api/v1/payrolls');
      if (res.ok && res.data.length > 0) {
        setLivePayrolls(res.data);
      }
    };
    void loadPayrolls();
  }, []);

  const payoutRows = livePayrolls
    ? livePayrolls.flatMap((pr) =>
        pr.lineItems.map((item) => ({
          id: `${pr.id}-${item.sessionId}`,
          date: item.startAt.slice(0, 10),
          student: item.studentName,
          session: `${pr.month} (${item.sessionStatus})`,
          rate: item.amountVnd,
          status:
            pr.status === 'paid' ? 'Đã chi trả' : pr.status === 'approved' ? 'Đã duyệt' : 'Nháp',
        })),
      )
    : [];

  return (
    <div className="space-y-6">
      <SectionBanner kind="finance">
        <div>
          <h1 className="text-2xl font-bold text-ink">Thù lao &amp; Bảng công dự kiến</h1>
          <p className="text-sm text-ink-secondary mt-0.5">
            Chốt số liệu đối soát vào cuối tháng dựa trên các buổi hoàn tất đúng SLA.
          </p>
        </div>
      </SectionBanner>

      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-hairline text-ink-muted">
                <th className="py-2.5 pr-4 font-semibold">Ngày dạy</th>
                <th className="py-2.5 pr-4 font-semibold">Học viên</th>
                <th className="py-2.5 pr-4 font-semibold">Buổi học</th>
                <th className="py-2.5 pr-4 font-semibold">Trạng thái</th>
                <th className="py-2.5 text-right font-semibold">Mức công</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {payoutRows.map((row) => (
                <tr key={row.id}>
                  <td className="py-3 pr-4 font-mono text-ink-muted">{row.date}</td>
                  <td className="py-3 pr-4 font-semibold text-ink">{row.student}</td>
                  <td className="py-3 pr-4 text-ink-secondary">{row.session}</td>
                  <td className="py-3 pr-4">
                    <Badge tone="completed">{row.status}</Badge>
                  </td>
                  <td className="py-3 text-right font-mono font-bold text-ink tabular-nums">
                    {formatVND(row.rate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
