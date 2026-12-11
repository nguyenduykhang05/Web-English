import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Check,
  Plus,
  Send,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react';
import { apiJson, type ApiLearningPathDto } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import type { MistakeVocabEntry, SkillRatings } from '@/types/domain';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SkillRadar } from '@/components/ui/SkillRadar';
import { GoalEvaluationFields, type GoalOutcome } from '@/components/continuity/GoalEvaluationFields';
import type { ApiSessionDto } from '@/lib/apiClient';

interface PostSessionEvaluationModalProps {
  open: boolean;
  onClose: () => void;
  sessionId: string;
  sessionTitle: string;
  role: 'teacher' | 'student' | 'admin';
  teacherName: string;
  studentName: string;
  studentId?: string;
  quickNotes?: MistakeVocabEntry[];
  learningPath?: ApiLearningPathDto | null;
  leaveAfterClose?: boolean;
  onSaved?: () => void;
}

const DEFAULT_SKILL_RATINGS: SkillRatings = {
  listening: 0,
  speaking: 0,
  reading: 0,
  writing: 0,
  vocabulary: 0,
  grammar: 0,
  pronunciation: 0,
};

const SKILL_CONFIG: {
  key: keyof SkillRatings;
  label: string;
  desc: string;
  color: string;
}[] = [
  { key: 'speaking', label: 'Nói & Phản xạ', desc: 'Độ trôi chảy, phản xạ câu hỏi Part 1-3', color: 'emerald' },
  { key: 'pronunciation', label: 'Phát âm & Ngữ điệu', desc: 'Trọng âm, âm đuôi /s, z, ed/, nối âm', color: 'teal' },
  { key: 'listening', label: 'Nghe hiểu', desc: 'Nắm bắt ý chính, từ khoá và ngữ cảnh', color: 'sky' },
  { key: 'vocabulary', label: 'Vốn từ vựng', desc: 'Từ vựng chủ đề, cụm collocation tự nhiên', color: 'indigo' },
  { key: 'grammar', label: 'Ngữ pháp ứng dụng', desc: 'Cấu trúc câu, chia thì, mệnh đề quan hệ', color: 'purple' },
  { key: 'reading', label: 'Đọc & Thấu hiểu', desc: 'Skimming, scanning, đọc diễn cảm', color: 'amber' },
  { key: 'writing', label: 'Viết câu & Diễn đạt', desc: 'Tổ chức ý tứ, diễn đạt mạch lạc', color: 'rose' },
];

const STUDENT_REVIEW_TAGS = [
  'Sửa phát âm rất kỹ',
  'Giọng chuẩn & dễ nghe',
  'Nhiệt tình & kiên nhẫn',
  'Phương pháp dễ hiểu',
  'Không khí thoải mái',
  'Tương tác 2 chiều tốt',
  'Bài tập sát thực tế',
  'Đúng giờ & chuyên nghiệp',
];
const EMPTY_QUICK_NOTES: MistakeVocabEntry[] = [];

export function PostSessionEvaluationModal({
  open,
  onClose,
  sessionId,
  sessionTitle,
  role,
  teacherName,
  studentName,
  studentId,
  quickNotes = EMPTY_QUICK_NOTES,
  learningPath,
  leaveAfterClose = false,
  onSaved,
}: PostSessionEvaluationModalProps) {
  const navigate = useNavigate();
  const { pushToast } = useUIStore();

  const [activeTab, setActiveTab] = useState<'skills' | 'vocab' | 'review' | 'milestone'>(
    role === 'student' ? 'review' : 'skills',
  );

  // Teacher Form State
  const [initialSkills, setInitialSkills] = useState<SkillRatings>(DEFAULT_SKILL_RATINGS);
  const [initialMeasuredSkills, setInitialMeasuredSkills] = useState<string[]>([]);
  const [updatedSkills, setUpdatedSkills] = useState<SkillRatings>(DEFAULT_SKILL_RATINGS);
  const [summary, setSummary] = useState('');
  const [strengthsText, setStrengthsText] = useState('');
  const [weaknessesText, setWeaknessesText] = useState('');
  const [nextFocus, setNextFocus] = useState('');
  const [homeworkSuggestion, setHomeworkSuggestion] = useState('');
  const [vocabItems, setVocabItems] = useState<{ term: string; correction: string; contextNote?: string }[]>([]);
  const [newTerm, setNewTerm] = useState('');
  const [newCorrection, setNewCorrection] = useState('');
  const [teacherRating, setTeacherRating] = useState<number>(0);

  // Student Form State
  const [studentStarRating, setStudentStarRating] = useState<number>(5);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [studentComment, setStudentComment] = useState('');

  // Status State
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [aiSummarizing, setAiSummarizing] = useState(false);
  const [reportSaved, setReportSaved] = useState(false);
  const [skillsReady, setSkillsReady] = useState(false);
  const [assessedSkills, setAssessedSkills] = useState<(keyof SkillRatings)[]>([]);
  const [goals, setGoals] = useState<{ code: string; label: string }[]>([]);
  const [goalOutcomes, setGoalOutcomes] = useState<GoalOutcome[]>([]);
  const [reviewSaved, setReviewSaved] = useState(false);

  // Load existing report and student progress
  useEffect(() => {
    if (!open || !sessionId) return;

    let cancelled = false;
    const fetchData = async () => {
      setLoading(true);
      setActiveTab(role === 'student' ? 'review' : 'skills');
      setReportSaved(false); setReviewSaved(false); setGoalOutcomes([]);
      setSkillsReady(false); setTeacherRating(5);
      setAssessedSkills([]);
      setSummary(''); setStrengthsText(''); setWeaknessesText(''); setNextFocus(''); setHomeworkSuggestion('');
      setVocabItems([]); setGoals([]); setStudentComment(''); setSelectedTags([]); setStudentStarRating(5); setInitialMeasuredSkills([]);
      setInitialSkills(DEFAULT_SKILL_RATINGS); setUpdatedSkills(DEFAULT_SKILL_RATINGS);
      const detail = await apiJson<ApiSessionDto>(`/api/v1/sessions/${sessionId}`);
      if (!cancelled && detail.ok) setGoals(detail.data.learningGoals ?? []);
      try {
        // Fetch existing session report if any
        const reportRes = await apiJson<{ report: {
          summary?: string;
          strengths?: string[];
          weaknesses?: string[];
          nextFocus?: string;
          homeworkSuggestion?: string;
          skillRatings?: Partial<SkillRatings>;
          engagementRating?: number;
          vocabItems?: { term: string; correction: string; contextNote?: string }[];
          goalOutcomes?: GoalOutcome[];
        } | null; review: { rating: number; comment?: string; tags: string[] } | null }>(`/api/v1/reports/sessions/${sessionId}`);

        const existingReport = reportRes.ok ? reportRes.data.report : null;
        if (!cancelled && reportRes.ok && reportRes.data.review) {
          setReviewSaved(true); setStudentStarRating(reportRes.data.review.rating);
          setStudentComment(reportRes.data.review.comment || ''); setSelectedTags(reportRes.data.review.tags);
        }

        if (!cancelled && existingReport) {
          const r = existingReport;
          setTeacherRating(r.engagementRating ?? 0);
          setGoalOutcomes(r.goalOutcomes ?? []);
          if (r.summary) setSummary(r.summary);
          if (r.strengths?.length) setStrengthsText(r.strengths.join(', '));
          if (r.weaknesses?.length) setWeaknessesText(r.weaknesses.join(', '));
          if (r.nextFocus) setNextFocus(r.nextFocus);
          if (r.homeworkSuggestion) setHomeworkSuggestion(r.homeworkSuggestion);
          if (r.vocabItems?.length) setVocabItems(r.vocabItems);
          if (r.skillRatings) {
            setAssessedSkills(Object.keys(r.skillRatings) as (keyof SkillRatings)[]);
            setUpdatedSkills((prev) => ({ ...prev, ...r.skillRatings }));
          }
          setReportSaved(true);
        } else {
          // Prepopulate vocabItems from live quick notes
          if (quickNotes.length > 0) {
            setVocabItems(
              quickNotes.map((q) => ({
                term: q.term,
                correction: q.correction,
                contextNote: q.contextNote,
              })),
            );
          }
        }

        // Fetch student progress for baseline skills
        const targetId = studentId || (role === 'student' ? 'me' : undefined);
        if (targetId) {
          const progRes = await apiJson<{
            skillScores?: SkillRatings;
            measuredSkills?: string[];
          }>(`/api/v1/reports/students/${targetId}/progress`);

          if (!cancelled && progRes.ok && progRes.data?.skillScores) {
            const baseScores = progRes.data.skillScores;
            setSkillsReady(true);
            setInitialSkills(baseScores);
            setInitialMeasuredSkills(progRes.data.measuredSkills ?? []);
            setUpdatedSkills({
              speaking: existingReport?.skillRatings?.speaking ?? baseScores.speaking,
              pronunciation: existingReport?.skillRatings?.pronunciation ?? baseScores.pronunciation,
              listening: existingReport?.skillRatings?.listening ?? baseScores.listening,
              vocabulary: existingReport?.skillRatings?.vocabulary ?? baseScores.vocabulary,
              grammar: existingReport?.skillRatings?.grammar ?? baseScores.grammar,
              reading: existingReport?.skillRatings?.reading ?? baseScores.reading,
              writing: existingReport?.skillRatings?.writing ?? baseScores.writing,
            });
          }
        }
      } catch (err) {
        console.error('Error fetching evaluation data:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchData();

    return () => {
      cancelled = true;
    };
  }, [open, sessionId, studentId, role, quickNotes, sessionTitle]);

  const handleAdjustSkill = (key: keyof SkillRatings, delta: number) => {
    setAssessedSkills((previous) => previous.includes(key) ? previous : [...previous, key]);
    setUpdatedSkills((prev) => ({
      ...prev,
      [key]: Math.max(0, Math.min(100, prev[key] + delta)),
    }));
  };

  const handleAddVocabItem = () => {
    if (!newTerm.trim() || !newCorrection.trim()) return;
    setVocabItems((prev) => [
      ...prev,
      { term: newTerm.trim(), correction: newCorrection.trim() },
    ]);
    setNewTerm('');
    setNewCorrection('');
  };

  const handleRemoveVocabItem = (idx: number) => {
    setVocabItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const speakWord = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    window.speechSynthesis.speak(utterance);
  };

  const handleAiSuggestSummary = async () => {
    setAiSummarizing(true);
    try {
      const res = await apiJson<{
        summary?: string;
        result?: {
          draftSummary?: string;
          strengths?: string[];
          weaknesses?: string[];
          nextFocus?: string;
          homeworkSuggestion?: string;
        };
      }>('/api/v1/ai/session-summary', {
        method: 'POST',
        body: JSON.stringify({ sessionId }),
      });
      if (!res.ok) {
        pushToast({
          tone: 'danger',
          title: 'Chưa thể tạo gợi ý AI',
          description: res.message,
        });
        return;
      }
      const structured = res.data.result ?? {};
      if (structured.draftSummary || res.data.summary) {
        setSummary(structured.draftSummary || res.data.summary || '');
      }
      if (Array.isArray(structured.strengths) && structured.strengths.length > 0) {
        setStrengthsText(structured.strengths.join(', '));
      }
      if (Array.isArray(structured.weaknesses) && structured.weaknesses.length > 0) {
        setWeaknessesText(structured.weaknesses.join(', '));
      }
      if (structured.nextFocus) {
        setNextFocus(structured.nextFocus);
      }
      if (structured.homeworkSuggestion) {
        setHomeworkSuggestion(structured.homeworkSuggestion);
      }
      pushToast({
        tone: 'success',
        title: 'AI đã điền bản nháp nhận xét buổi học',
        description: 'Giảng viên vui lòng rà soát và chỉnh sửa trước khi gửi về App & Email học viên.',
      });
    } finally {
      setAiSummarizing(false);
    }
  };

  // Submit Teacher Report
  const handleSubmitTeacherReport = async () => {
    if (goalOutcomes.length !== goals.length || goalOutcomes.some((g) => g.evidence.trim().length < 3)) {
      setActiveTab('skills');
      pushToast({ tone: 'danger', title: 'Hãy đánh giá và nhập minh chứng cho từng mục tiêu buổi học' });
      return;
    }
    if (summary.trim().length < 5) {
      setActiveTab('review');
      pushToast({ tone: 'danger', title: 'Hãy nhập tóm tắt nhận xét buổi học (tối thiểu 5 ký tự)' });
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        summary: summary.trim() || `Buổi học ${sessionTitle} hoàn tất thành công.`,
        strengths: strengthsText
          .split(/[,;\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
        weaknesses: weaknessesText
          .split(/[,;\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
        nextFocus: nextFocus.trim() || undefined,
        homeworkSuggestion: homeworkSuggestion.trim() || undefined,
        skillRatings: skillsReady && assessedSkills.length ? Object.fromEntries(assessedSkills.map((key) => [key, updatedSkills[key]])) : undefined,
        engagementRating: teacherRating || undefined,
        goalOutcomes,
        vocabItems: vocabItems.map((v) => ({
          term: v.term,
          correction: v.correction,
          contextNote: v.contextNote,
        })),
      };

      const res = await apiJson(`/api/v1/reports/sessions/${sessionId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setReportSaved(true);
        pushToast({
          tone: 'success',
          title: 'Đã lưu đánh giá buổi học',
          description: 'Kết quả và đề xuất điều chỉnh lộ trình đã được lưu, thông báo đã gửi tới học viên.',
        });
        onSaved?.();
      } else {
        pushToast({
          tone: 'danger',
          title: 'Không thể lưu báo cáo',
          description: res.message || 'Vui lòng kiểm tra lại thông tin.',
        });
      }
    } catch {
      pushToast({
        tone: 'danger',
        title: 'Lỗi kết nối máy chủ khi lưu đánh giá',
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Student Review
  const handleSubmitStudentReview = async () => {
    if (studentStarRating < 1) { pushToast({ tone: 'danger', title: 'Hãy chọn mức đánh giá trước khi gửi' }); return; }
    setSubmitting(true);
    try {
      const payload = {
        rating: studentStarRating,
        tags: selectedTags,
        comment: studentComment.trim() || undefined,
      };

      const res = await apiJson(`/api/v1/reports/sessions/${sessionId}/review`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setReviewSaved(true);
        pushToast({
          tone: 'success',
          title: 'Đã gửi đánh giá giảng viên!',
          description: 'Cảm ơn bạn đã đóng góp ý kiến để nâng cao chất lượng giảng dạy.',
        });
        onSaved?.();
      } else {
        pushToast({
          tone: 'danger',
          title: 'Không thể gửi đánh giá',
          description: res.message,
        });
      }
    } catch {
      pushToast({
        tone: 'danger',
        title: 'Lỗi mạng khi gửi đánh giá',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const activeMilestone = useMemo(() => {
    if (!learningPath?.milestones) return null;
    return learningPath.milestones.find((m) => m.status === 'in_progress') ?? learningPath.milestones[0];
  }, [learningPath]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="evaluation-modal-title"
    >
      <div className="relative w-full max-w-4xl rounded-2xl bg-[#141720] border border-white/15 text-white shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header Bar */}
        <div className="p-4 sm:p-5 border-b border-white/10 bg-[#1A1D27] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/35 flex items-center justify-center shrink-0">
              <Award className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="evaluation-modal-title" className="text-base sm:text-lg font-bold text-white truncate">
                  {role === 'student'
                    ? 'Tổng kết buổi học & Đánh giá buổi học'
                    : 'Đánh giá học viên & Cập nhật tiến độ 7 kỹ năng'}
                </h2>
                <Badge tone="confirmed">1-1 Live</Badge>
              </div>
              <p className="text-xs text-white/60 font-medium truncate mt-0.5">
                {sessionTitle} · {teacherName} ↔ {studentName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 cursor-pointer ui-transition"
            aria-label="Đóng cửa sổ"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 px-4 py-2 border-b border-white/10 bg-[#12141C] text-xs shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('skills')}
            className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer ui-transition whitespace-nowrap ${
              activeTab === 'skills'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-white/60 hover:text-white hover:bg-white/5'
            }`}
          >
            <TrendingUp className="h-4 w-4" />
            <span>Tiến độ 7 kỹ năng</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('vocab')}
            className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer ui-transition whitespace-nowrap ${
              activeTab === 'vocab'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-white/60 hover:text-white hover:bg-white/5'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            <span>Từ vựng & Sửa lỗi ({vocabItems.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('review')}
            className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer ui-transition whitespace-nowrap ${
              activeTab === 'review'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-white/60 hover:text-white hover:bg-white/5'
            }`}
          >
            <Star className="h-4 w-4 text-amber-400" />
            <span>
              {role === 'student' ? 'Đánh giá giảng viên' : 'Nhận xét & Bài tập về nhà'}
            </span>
          </button>

          {activeMilestone && (
            <button
              type="button"
              onClick={() => setActiveTab('milestone')}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer ui-transition whitespace-nowrap ${
                activeMilestone
                  ? activeTab === 'milestone'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'text-white/60 hover:text-white hover:bg-white/5'
                  : 'hidden'
              }`}
            >
              <Target className="h-4 w-4 text-teal-400" />
              <span>Chặng mục tiêu lộ trình</span>
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 p-4 sm:p-6 overflow-y-auto space-y-6">
          {loading ? (
            <div className="py-16 text-center space-y-3">
              <div className="h-8 w-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-white/60">Đang tải dữ liệu tiến độ và báo cáo buổi học...</p>
            </div>
          ) : (
            <>
              {/* TAB 1: 7 SKILLS RADAR & DELTA UPDATE */}
              {activeTab === 'skills' && (
                <div className="space-y-6">
                  {role !== 'student' && <GoalEvaluationFields goals={goals} value={goalOutcomes} onChange={setGoalOutcomes} />}
                  {/* Banner summary */}
                  <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-950/60 to-teal-950/40 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-emerald-400" />
                        <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                          {role === 'teacher' ? 'Đánh giá kỹ năng sau buổi học' : 'Kết quả đánh giá kỹ năng'}
                        </span>
                      </div>
                      <p className="text-xs text-white/80">
                        {role === 'teacher'
                          ? 'Đánh giá dựa trên hoạt động và minh chứng trong buổi học; giữ nguyên kỹ năng chưa đánh giá.'
                          : reportSaved ? 'Điểm giáo viên đánh giá được đối chiếu với điểm hồ sơ hiện tại.' : 'Giáo viên chưa gửi đánh giá cho buổi học này. Điểm hồ sơ gần nhất được hiển thị để tham khảo.'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-white/60">CEFR Target:</span>
                      <Badge tone="confirmed">{learningPath?.targetCefr || 'Theo mục tiêu cá nhân'}</Badge>
                    </div>
                  </div>

                  {/* Split Layout: Radar Chart vs Skill Sliders */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Radar Chart */}
                    <div className="lg:col-span-5 p-4 rounded-xl bg-[#1A1D27] border border-white/10 flex flex-col items-center justify-center">
                      <p className="text-xs font-bold text-white/90 text-center mb-1">
                        Biểu đồ Radar Năng lực 7 Kỹ năng
                      </p>
                      <p className="text-[11px] text-white/50 font-mono text-center mb-2">
                        Xanh lá: Điểm đánh giá · Mờ: Điểm hồ sơ
                      </p>
                      <div className="w-full flex items-center justify-center">
                        <SkillRadar current={updatedSkills} target={initialMeasuredSkills.length === 7 ? initialSkills : undefined}
                          measuredSkills={[...new Set([...initialMeasuredSkills, ...assessedSkills])]} maxScore={100} height={240} />
                      </div>
                    </div>

                    {/* Skill Controllers */}
                    <div className="lg:col-span-7 space-y-3">
                      {SKILL_CONFIG.map(({ key, label, desc }) => {
                        const current = updatedSkills[key];
                        const initial = initialSkills[key];
                        const delta = current - initial;

                        return (
                          <div
                            key={key}
                            className="p-3 rounded-xl bg-[#1A1D27] border border-white/10 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="text-xs font-bold text-white truncate block">{label}</span>
                                <span className="text-[11px] text-white/50 block truncate">{desc}</span>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs font-mono text-white/80">
                                  {initial} → <span className="font-bold text-emerald-300">{current}</span>
                                </span>
                                {delta > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/35 text-[11px] font-mono font-bold text-emerald-300">
                                    +{delta}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Progress bar */}
                            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden relative">
                              <div
                                className="h-full bg-emerald-500 transition-all duration-300 rounded-full"
                                style={{ width: `${Math.min(100, current)}%` }}
                              />
                            </div>

                            {/* Teacher Quick-add delta buttons */}
                            {role === 'teacher' && skillsReady && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={assessedSkills.includes(key)} onChange={(e) => setAssessedSkills((previous) => e.target.checked ? [...previous, key] : previous.filter((skill) => skill !== key))} />Đã quan sát và đánh giá kỹ năng này</label>}
                            {role === 'teacher' && skillsReady && (
                              <div className="flex items-center justify-end gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleAdjustSkill(key, -1)}
                                  className="h-6 px-2 rounded bg-white/5 hover:bg-white/10 text-[11px] text-white/60 cursor-pointer ui-transition"
                                >
                                  -1
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAdjustSkill(key, 1)}
                                  className="h-6 px-2 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer ui-transition"
                                >
                                  +1
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAdjustSkill(key, 2)}
                                  className="h-6 px-2.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-[11px] font-bold text-emerald-300 cursor-pointer ui-transition"
                                >
                                  +2
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAdjustSkill(key, 5)}
                                  className="h-6 px-2.5 rounded bg-emerald-500/30 hover:bg-emerald-500/40 text-[11px] font-bold text-emerald-200 cursor-pointer ui-transition"
                                >
                                  +5
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: VOCABULARY & CORRECTIONS */}
              {activeTab === 'vocab' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-gradient-to-r from-teal-950/60 to-sky-950/40 border border-teal-500/30 flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-teal-300 uppercase tracking-wider">
                        Sổ từ vựng & Sửa lỗi thu thập được trong buổi học
                      </h3>
                      <p className="text-xs text-white/70 mt-0.5">
                        Tổng cộng {vocabItems.length} từ vựng/lỗi phát âm đã được ghi nhận trực tiếp.
                      </p>
                    </div>
                    <Badge tone="confirmed">{vocabItems.length} Mục</Badge>
                  </div>

                  {/* Add form if teacher */}
                  {role === 'teacher' && (
                    <div className="p-3.5 rounded-xl bg-[#1A1D27] border border-white/10 space-y-2">
                      <span className="text-xs font-bold text-white block">Thêm từ mới hoặc sửa lỗi bổ sung</span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={newTerm}
                          onChange={(e) => setNewTerm(e.target.value)}
                          placeholder="Từ vựng / Phát âm sai..."
                          className="h-8 px-2.5 rounded-lg bg-[#0F1117] border border-white/15 text-xs text-white placeholder-white/40"
                        />
                        <input
                          type="text"
                          value={newCorrection}
                          onChange={(e) => setNewCorrection(e.target.value)}
                          placeholder="Cách sửa chuẩn / Nghĩa..."
                          className="h-8 px-2.5 rounded-lg bg-[#0F1117] border border-white/15 text-xs text-white placeholder-white/40"
                        />
                      </div>
                      <div className="flex justify-end">
                        <Button variant="primary" size="sm" onClick={handleAddVocabItem}>
                          <Plus className="h-3.5 w-3.5" />
                          <span>Thêm vào danh sách</span>
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Vocab List */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {vocabItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-xl bg-[#1A1D27] border border-white/10 space-y-1.5 relative group"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-sm font-bold text-white truncate">
                              {item.term}
                            </span>
                            <button
                              type="button"
                              onClick={() => speakWord(item.term)}
                              className="p-1 rounded text-white/50 hover:text-emerald-400 hover:bg-white/10 cursor-pointer ui-transition"
                              title="Nghe phát âm"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {role === 'teacher' && (
                            <button
                              type="button"
                              onClick={() => handleRemoveVocabItem(idx)}
                              className="text-white/40 hover:text-red-400 text-xs px-1 cursor-pointer"
                              title="Xoá mục này"
                            >
                              ✕
                            </button>
                          )}
                        </div>

                        <p className="text-xs font-semibold text-emerald-400">
                          → {item.correction}
                        </p>

                        {item.contextNote && (
                          <p className="text-[11px] text-white/60 italic">
                            &quot;{item.contextNote}&quot;
                          </p>
                        )}
                      </div>
                    ))}

                    {vocabItems.length === 0 && (
                      <div className="col-span-full py-8 text-center text-xs text-white/50">
                        Chưa có từ vựng nào được thêm trong buổi học này.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: TEACHER REPORT & STUDENT REVIEW */}
              {activeTab === 'review' && (
                <div className="space-y-6">
                  {role === 'teacher' ? (
                    /* TEACHER EVALUATION FORM */
                    <div className="space-y-4">
                      {/* Attendance & Attitude */}
                      <div className="p-4 rounded-xl bg-[#1A1D27] border border-white/10 space-y-2">
                        <label className="text-xs font-bold text-white block">
                          Đánh giá thái độ học tập & sự chuyên cần
                        </label>
                        <div className="flex items-center gap-2">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => setTeacherRating(star)}
                              className="p-1 text-2xl cursor-pointer hover:scale-110 ui-transition"
                            >
                              <Star
                                className={`h-6 w-6 ${
                                  star <= teacherRating
                                    ? 'text-amber-400 fill-amber-400'
                                    : 'text-white/20'
                                }`}
                              />
                            </button>
                          ))}
                          <span className="text-xs font-mono text-amber-300 ml-2">
                            {teacherRating === 0 ? 'Chưa chọn mức đánh giá' : teacherRating === 5
                              ? 'Xuất sắc & Tích cực'
                              : teacherRating === 4
                                ? 'Rất tốt'
                                : 'Đạt yêu cầu'}
                          </span>
                        </div>
                      </div>

                      {/* Summary */}
                      <div className="p-4 rounded-xl bg-[#1A1D27] border border-white/10 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-bold text-white block">
                            Nhận xét tổng quan buổi học (Summary)
                          </label>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={aiSummarizing}
                            onClick={() => void handleAiSuggestSummary()}
                          >
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{aiSummarizing ? 'AI đang tổng hợp...' : 'Gợi ý tóm tắt bằng AI'}</span>
                          </Button>
                        </div>
                        <textarea
                          rows={3}
                          value={summary}
                          onChange={(e) => setSummary(e.target.value)}
                          placeholder="Học viên hoàn thành buổi học..."
                          className="w-full p-2.5 rounded-lg bg-[#0F1117] border border-white/15 text-xs text-white placeholder-white/40 focus:border-emerald-500"
                        />
                      </div>

                      {/* Strengths & Weaknesses */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="p-4 rounded-xl bg-[#1A1D27] border border-white/10 space-y-1.5">
                          <label className="text-xs font-bold text-emerald-400 block">
                            Điểm sáng nổi bật (Strengths)
                          </label>
                          <textarea
                            rows={2}
                            value={strengthsText}
                            onChange={(e) => setStrengthsText(e.target.value)}
                            placeholder="Phát âm chuẩn, phản xạ nhanh..."
                            className="w-full p-2.5 rounded-lg bg-[#0F1117] border border-white/15 text-xs text-white placeholder-white/40"
                          />
                        </div>

                        <div className="p-4 rounded-xl bg-[#1A1D27] border border-white/10 space-y-1.5">
                          <label className="text-xs font-bold text-amber-300 block">
                            Điểm cần khắc phục (Weaknesses)
                          </label>
                          <textarea
                            rows={2}
                            value={weaknessesText}
                            onChange={(e) => setWeaknessesText(e.target.value)}
                            placeholder="Còn ngập ngừng ở thì quá khứ..."
                            className="w-full p-2.5 rounded-lg bg-[#0F1117] border border-white/15 text-xs text-white placeholder-white/40"
                          />
                        </div>
                      </div>

                      {/* Next Focus & Homework */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="p-4 rounded-xl bg-[#1A1D27] border border-white/10 space-y-1.5">
                          <label className="text-xs font-bold text-white block">
                            Trọng tâm buổi học tiếp theo (Next Focus)
                          </label>
                          <input
                            type="text"
                            value={nextFocus}
                            onChange={(e) => setNextFocus(e.target.value)}
                            placeholder="Luyện IELTS Speaking Part 3..."
                            className="w-full h-9 px-2.5 rounded-lg bg-[#0F1117] border border-white/15 text-xs text-white"
                          />
                        </div>

                        <div className="p-4 rounded-xl bg-[#1A1D27] border border-white/10 space-y-1.5">
                          <label className="text-xs font-bold text-teal-300 block">
                            Giao bài tập về nhà (Homework)
                          </label>
                          <input
                            type="text"
                            value={homeworkSuggestion}
                            onChange={(e) => setHomeworkSuggestion(e.target.value)}
                            placeholder="Luyện 20 câu hỏi phản xạ..."
                            className="w-full h-9 px-2.5 rounded-lg bg-[#0F1117] border border-white/15 text-xs text-white"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* STUDENT EVALUATION OF TEACHER */
                    <div className="space-y-4">
                      <div className="p-5 rounded-xl bg-gradient-to-br from-[#1A1D27] to-[#12141C] border border-white/15 space-y-4">
                        <div>
                          <h3 className="text-sm font-bold text-white">
                            Bạn thấy buổi học 1-1 với giảng viên {teacherName} thế nào?
                          </h3>
                          <p className="text-xs text-white/60 mt-0.5">
                            Đánh giá của bạn giúp giảng viên hoàn thiện và nâng cao chất lượng các buổi học tiếp theo.
                          </p>
                        </div>

                        {/* Star Rating */}
                        <div className="flex items-center gap-2">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => setStudentStarRating(star)}
                              className="p-1 cursor-pointer hover:scale-110 ui-transition"
                            >
                              <Star
                                className={`h-8 w-8 ${
                                  star <= studentStarRating
                                    ? 'text-amber-400 fill-amber-400'
                                    : 'text-white/20'
                                }`}
                              />
                            </button>
                          ))}
                          <span className="text-sm font-bold text-amber-300 ml-2">
                            {studentStarRating ? studentStarRating + '/5' : 'Chọn mức đánh giá'}
                          </span>
                        </div>

                        {/* Quick Tags */}
                        <div className="space-y-2">
                          <label className="text-xs font-semibold text-white/80 block">
                            Điểm bạn ấn tượng nhất hôm nay:
                          </label>
                          <div className="flex flex-wrap gap-2">
                            {STUDENT_REVIEW_TAGS.map((tag) => {
                              const active = selectedTags.includes(tag);
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() =>
                                    setSelectedTags((prev) =>
                                      active ? prev.filter((t) => t !== tag) : [...prev, tag],
                                    )
                                  }
                                  className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer ui-transition ${
                                    active
                                      ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40'
                                      : 'bg-white/5 text-white/65 hover:bg-white/10 hover:text-white border border-white/10'
                                  }`}
                                >
                                  {active ? '✓ ' : '+ '}
                                  {tag}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Feedback comment */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-white/80 block">
                            Lời nhắn hoặc cảm nhận gửi tới giảng viên (tuỳ chọn):
                          </label>
                          <textarea
                            rows={3}
                            value={studentComment}
                            onChange={(e) => setStudentComment(e.target.value)}
                            placeholder={`Em cảm ơn giảng viên ${teacherName}, hôm nay buổi học rất dễ hiểu và sửa lỗi phát âm rất kỹ...`}
                            className="w-full p-3 rounded-lg bg-[#0F1117] border border-white/15 text-xs text-white placeholder-white/40 focus:border-emerald-500"
                          />
                        </div>

                        <div className="flex justify-end pt-2">
                          <Button
                            variant="primary"
                            disabled={submitting || reviewSaved}
                            onClick={() => void handleSubmitStudentReview()}
                          >
                            <Send className="h-4 w-4" />
                            <span>{reviewSaved ? 'Đã gửi đánh giá thành công' : 'Gửi đánh giá buổi học'}</span>
                          </Button>
                        </div>
                      </div>

                      {/* Display Teacher's Feedback to Student if already submitted */}
                      {summary && (
                        <div className="p-4 rounded-xl bg-[#1A1D27] border border-white/10 space-y-2">
                          <span className="text-xs font-bold text-emerald-400 block">
                            Lời nhận xét từ Giảng viên {teacherName}:
                          </span>
                          <p className="text-xs text-white/80 leading-relaxed italic">
                            &quot;{summary}&quot;
                          </p>
                          {homeworkSuggestion && (
                            <div className="pt-2 border-t border-white/10 flex items-start gap-2">
                              <BookOpen className="h-4 w-4 text-teal-400 shrink-0 mt-0.5" />
                              <div className="text-xs">
                                <span className="font-bold text-teal-300">Bài tập về nhà: </span>
                                <span className="text-white/80">{homeworkSuggestion}</span>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: MILESTONE ADVANCEMENT */}
              {activeTab === 'milestone' && activeMilestone && (
                <div className="p-5 rounded-xl bg-[#1A1D27] border border-white/10 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Target className="h-5 w-5 text-emerald-400" />
                      <h3 className="text-sm font-bold text-white">
                        Lộ trình: {activeMilestone.title}
                      </h3>
                    </div>
                    <Badge tone="confirmed">Chặng đang học</Badge>
                  </div>

                  <p className="text-xs text-white/70 leading-relaxed">
                    {activeMilestone.description ||
                      'Mục tiêu bứt phá từ vựng Part 1-2, làm chủ ngữ điệu và phản xạ giao tiếp tự nhiên.'}
                  </p>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-white/60">Tiến độ chặng hiện tại</span>
                      <span className="text-emerald-400 font-bold">
                        {Math.round(
                          (activeMilestone.completedSessions /
                            Math.max(1, activeMilestone.plannedSessions)) *
                            100,
                        )}
                        %
                      </span>
                    </div>
                    <div className="w-full h-3 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (activeMilestone.completedSessions /
                                Math.max(1, activeMilestone.plannedSessions)) *
                                100,
                            ),
                          )}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-white/5 space-y-1">
                      <span className="text-white/50 block">Mục tiêu CEFR tiếp theo:</span>
                      <span className="font-bold text-emerald-300">CEFR {activeMilestone.cefrTarget}</span>
                    </div>
                    <div className="p-3 rounded-lg bg-white/5 space-y-1">
                      <span className="text-white/50 block">Buổi học tiếp theo:</span>
                      <span className="font-bold text-teal-300">Chọn giữ lịch, đổi lịch hoặc nghỉ một tuần trong Lịch học.</span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 sm:p-5 border-t border-white/10 bg-[#1A1D27] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {role === 'teacher' ? (
              <span className="text-xs text-white/60">
                {reportSaved ? '✓ Đã đồng bộ với Sổ theo dõi học viên' : 'Chưa lưu đánh giá'}
              </span>
            ) : (
              <span className="text-xs text-white/60">
                {reviewSaved ? '✓ Đã gửi đánh giá' : 'Nhận xét của bạn giúp cải thiện chất lượng giảng dạy'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              <span>
                {leaveAfterClose
                  ? reportSaved || reviewSaved
                    ? 'Hoàn tất & Rời phòng'
                    : 'Rời phòng học'
                  : role === 'teacher'
                    ? 'Đóng lại'
                    : 'Về phòng học'}
              </span>
            </Button>
            {role === 'student' && <Button variant="secondary" size="sm" onClick={() => { onClose(); navigate('/student/booking'); }}>Chọn lịch buổi tiếp theo</Button>}

            {role === 'teacher' ? (
              <Button
                variant="primary"
                size="sm"
                disabled={submitting}
                onClick={() => void handleSubmitTeacherReport()}
              >
                {reportSaved ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>
                  {submitting
                    ? 'Đang lưu...'
                    : reportSaved
                      ? 'Cập nhật lại đánh giá'
                      : 'Lưu đánh giá & Cập nhật tiến độ'}
                </span>
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  onClose();
                  navigate('/student/progress');
                }}
              >
                <span>Xem Sổ tiến độ & Lộ trình →</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
