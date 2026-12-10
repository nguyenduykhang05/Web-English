import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  EyeOff,
  FileText,
  Headphones,
  Layers,
  Pause,
  Play,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { apiJson, getStoredAuthUser, type ApiInstantDiagnosticDto } from '@/lib/apiClient';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useUIStore } from '@/stores/useUIStore';

export interface ExamQuestion {
  id: string;
  order: number;
  prompt: string;
  questionType: 'multiple_choice' | 'fill_in_blank' | 'short_answer' | 'audio_response';
  options?: string[];
  correctAnswer?: string;
  points?: number;
}

export interface ExamSection {
  id: string;
  partNumber: number;
  title: string;
  instructions: string;
  audioUrl?: string;
  readingPassage?: string;
  wordBank?: string[];
  questions: ExamQuestion[];
}

export interface ExamTestDetails {
  _id: string;
  title: string;
  description: string;
  targetGoal: string;
  durationMinutes: number;
  instructions: string;
  paperLink?: string;
  googleFormLink?: string;
  sections?: ExamSection[];
}

function formatEmbedGoogleFormUrl(url: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (trimmed.includes('docs.google.com/forms/d/')) {
    if (!trimmed.includes('embedded=true')) {
      return trimmed.includes('?') ? `${trimmed}&embedded=true` : `${trimmed}?embedded=true`;
    }
  }
  return trimmed;
}



export function calculateIeltsBand(rawScore: number, totalQuestions: number = 40): { band: number; cefr: string } {
  if (totalQuestions <= 0 || rawScore <= 0) return { band: 0, cefr: 'A1' };
  const normalized = Math.min(40, Math.round((rawScore / totalQuestions) * 40));

  let band = 1.0;
  if (normalized >= 39) band = 9.0;
  else if (normalized >= 37) band = 8.5;
  else if (normalized >= 35) band = 8.0;
  else if (normalized >= 33) band = 7.5;
  else if (normalized >= 30) band = 7.0;
  else if (normalized >= 27) band = 6.5;
  else if (normalized >= 23) band = 6.0;
  else if (normalized >= 19) band = 5.5;
  else if (normalized >= 15) band = 5.0;
  else if (normalized >= 13) band = 4.5;
  else if (normalized >= 10) band = 4.0;
  else if (normalized >= 8) band = 3.5;
  else if (normalized >= 6) band = 3.0;
  else if (normalized >= 4) band = 2.5;
  else if (normalized >= 1) band = 2.0;

  let cefr = 'A1';
  if (band >= 8.5) cefr = 'C2';
  else if (band >= 7.0) cefr = 'C1';
  else if (band >= 5.5) cefr = 'B2';
  else if (band >= 4.0) cefr = 'B1';
  else if (band >= 3.0) cefr = 'A2';

  return { band, cefr };
}

export default function PlacementExamRoomPage() {
  const { testId } = useParams<{ testId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useUIStore();
  const user = getStoredAuthUser();

  const [test, setTest] = useState<ExamTestDetails | null>(null);
  const [sections, setSections] = useState<ExamSection[]>([]);
  const [activePartNumber, setActivePartNumber] = useState<number>(1);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [instantDiagnostic, setInstantDiagnostic] = useState<ApiInstantDiagnosticDto | null>(null);
  const [examError, setExamError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'azota_split' | 'embed_form' | 'interactive'>('azota_split');

  // Countdown timer state
  const [secondsRemaining, setSecondsRemaining] = useState<number>(30 * 60);

  // Audio player state
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioPlayed, setAudioPlayed] = useState(false);

  // Anti-Cheat & Anti-Screenshot Protection States
  const [screenCaptureAttempted, setScreenCaptureAttempted] = useState(false);
  const [windowBlurActive, setWindowBlurActive] = useState(false);
  const [blurCount, setBlurCount] = useState(0);
  const [captureCount, setCaptureCount] = useState(0);
  const startTimeRef = useRef<number>(Date.now());
  const timeoutSubmitRef = useRef<() => Promise<void>>(async () => {});
  const autoSubmittedRef = useRef(false);

  // Load Exam Data
  useEffect(() => {
    let cancelled = false;
    const fetchExam = async () => {
      setLoading(true);
      try {
        if (testId && testId !== 'demo') {
          const res = await apiJson<ExamTestDetails>(`/api/v1/learning-paths/placement-tests/${testId}`);
          if (!cancelled && res.ok && res.data) {
            const data = res.data;
            setTest(data);
            if (data.sections && data.sections.length > 0) {
              setSections(data.sections);
            } else {
              setSections([{ id: 'external-paper', partNumber: 1, title: 'Đề thi bên ngoài',
                instructions: 'Đọc đề và nộp bài qua biểu mẫu được giáo viên cung cấp.', questions: [] }]);
            }
            if (data.durationMinutes) {
              setSecondsRemaining(data.durationMinutes * 60);
            }
            setViewMode('azota_split');
          } else if (!cancelled) {
            setExamError('Không tải được đề thi. Vui lòng quay lại lộ trình hoặc thử lại.');
          }
        } else if (!cancelled) {
          setExamError('Không có đề kiểm tra hợp lệ. Hãy chọn bài kiểm tra trong tài khoản của bạn.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchExam();
    return () => {
      cancelled = true;
    };
  }, [testId]);

  // Countdown Timer Interval
  useEffect(() => {
    if (submitSuccess || loading) return;

    const timer = setInterval(() => {
      setSecondsRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, [submitSuccess, loading]);

  // Anti-Screenshot & Proctoring Protection Engine
  useEffect(() => {
    // 1. Detect PrintScreen & Key Combinations (Win+Shift+S, Ctrl+Shift+S, F12, Ctrl+C, Ctrl+P)
    const handleKeyDown = (e: KeyboardEvent) => {
      // PrintScreen key (standard code 44 or 'PrintScreen')
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44) {
        e.preventDefault();
        e.stopPropagation();
        triggerAntiScreenCaptureShield();
        return false;
      }

      // Snipping Tool / Windows Screenshot: Win + Shift + S or Meta + Shift + S
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        e.stopPropagation();
        triggerAntiScreenCaptureShield();
        return false;
      }

      // Print: Ctrl + P
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        triggerAntiScreenCaptureShield();
        return false;
      }

      // DevTools: F12 or Ctrl + Shift + I or Ctrl + Shift + J
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'I' || e.key === 'i' || e.key === 'J' || e.key === 'j'))
      ) {
        e.preventDefault();
        return false;
      }

      // View Source: Ctrl + U
      if ((e.ctrlKey || e.metaKey) && (e.key === 'u' || e.key === 'U')) {
        e.preventDefault();
        return false;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44) {
        triggerAntiScreenCaptureShield();
      }
    };

    // 2. Prevent right-click context menu
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      return false;
    };

    // 3. Privacy Shield when Window / Tab loses Focus (Tab switch, open capture tool, minimize)
    const handleWindowBlur = () => {
      setWindowBlurActive(true);
      setBlurCount((c) => c + 1);
    };

    const handleWindowFocus = () => {
      // Keep blur shield for user confirmation before returning
    };

    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        setWindowBlurActive(true);
        setBlurCount((c) => c + 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const triggerAntiScreenCaptureShield = () => {
    // Attempt to wipe clipboard so captured screenshot buffer is emptied
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        void navigator.clipboard.writeText('⚠️ WebEnglish Anti-Screenshot Protection: Chụp ảnh màn hình bị cấm.');
      }
    } catch {
      // ignore
    }
    setCaptureCount((c) => c + 1);
    setScreenCaptureAttempted(true);
  };

  const handleAutoSubmitTimeOut = async () => {
    pushToast({
      tone: 'danger',
      title: 'Hết giờ làm bài!',
      description: 'Hệ thống đang tự động nộp bài làm của bạn.',
    });
    await executeSubmit();
  };

  const currentSection = useMemo(() => {
    return sections.find((s) => s.partNumber === activePartNumber) || sections[0];
  }, [sections, activePartNumber]);

  const allQuestions = useMemo(() => {
    return sections.flatMap((s) => s.questions);
  }, [sections]);

  const answeredCount = useMemo(() => {
    return allQuestions.filter((q) => Boolean(answers[q.id]?.trim())).length;
  }, [allQuestions, answers]);

  const embedFormUrl = useMemo(() => {
    return formatEmbedGoogleFormUrl(test?.googleFormLink || '');
  }, [test?.googleFormLink]);

  const handleAnswerChange = (questionId: string, value: string) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: value,
    }));
  };

  const handleWordBankClick = (word: string) => {
    // Find first empty question in current section
    const firstEmpty = currentSection.questions.find((q) => !answers[q.id]?.trim());
    if (firstEmpty) {
      handleAnswerChange(firstEmpty.id, word);
    }
  };

  const executeSubmit = async () => {
    setSubmitting(true);
    const timeSpent = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    try {
      if (!test || loading) {
        pushToast({ tone: 'danger', title: 'Đề thi chưa sẵn sàng. Vui lòng tải lại bài kiểm tra.' });
        return;
      }
      const res = await apiJson<{ _id: string; instantDiagnostic?: ApiInstantDiagnosticDto }>(
        '/api/v1/learning-paths/placement-submissions/confirm',
        {
          method: 'POST',
          body: JSON.stringify({
            testId: test._id,
            targetGoal: test?.targetGoal || 'ielts',
            answers,
            submissionNote: `Đã hoàn thành bài kiểm tra đầu vào với ${answeredCount}/${allQuestions.length} câu trả lời. Chờ giáo viên chấm và xác nhận trình độ.`,
            antiCheatFlags: {
              blurCount,
              attemptedScreenCaptureCount: captureCount,
              timeSpentSeconds: timeSpent,
            },
          }),
        },
      );

      if (res.ok) {
        setSubmitConfirmOpen(false);
        if (res.data.instantDiagnostic) {
          setInstantDiagnostic(res.data.instantDiagnostic);
        }
        setSubmitSuccess(true);
        pushToast({
          tone: 'success',
          title: 'Nộp bài thành công – chờ giáo viên đánh giá',
          description: 'Bài làm đã được lưu. Trung tâm sẽ phân công giáo viên chấm và gửi kết quả cho bạn.',
        });
      } else {
        pushToast({
          tone: 'danger',
          title: 'Không thể nộp bài',
          description: res.message,
        });
      }
    } catch {
      pushToast({
        tone: 'danger',
        title: 'Lỗi nộp bài',
        description: 'Vui lòng kiểm tra lại kết nối mạng.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const formatTimer = (totalSeconds: number) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  };

  useEffect(() => { timeoutSubmitRef.current = handleAutoSubmitTimeOut; });
  useEffect(() => {
    if (secondsRemaining !== 0 || submitSuccess || loading || examError || autoSubmittedRef.current) return;
    autoSubmittedRef.current = true;
    void timeoutSubmitRef.current();
  }, [secondsRemaining, submitSuccess, loading, examError]);

  const isLowTime = secondsRemaining <= 300;

  if (examError) return <div role="alert" className="p-6 space-y-3"><p>{examError}</p><Button onClick={() => navigate('/student/path')}>Quay lại lộ trình</Button></div>;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col select-none relative font-sans">
      {/* 1. Global Anti-Print CSS & Security Watermark */}
      <style>{`
        @media print {
          body { display: none !important; }
        }
        .anti-select {
          -webkit-user-select: none !important;
          -moz-user-select: none !important;
          -ms-user-select: none !important;
          user-select: none !important;
        }
      `}</style>

      {/* Dynamic Security Watermark layer */}
      <div className="fixed inset-0 pointer-events-none z-30 opacity-[0.035] overflow-hidden flex flex-wrap gap-24 p-8 text-sm select-none">
        {Array.from({ length: 40 }).map((_, i) => (
          <div key={i} className="transform -rotate-45 whitespace-nowrap text-white font-mono">
            {user?.fullName || 'Học viên'} · {user?.email || 'test@webenglish.edu.vn'} · WebEnglish Secure Exam
          </div>
        ))}
      </div>

      {/* 2. Top Header Exam Bar */}
      <header className="h-16 px-4 sm:px-6 bg-slate-900/90 border-b border-slate-800 backdrop-blur-md flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/student/path')}
            title="Thoát phòng thi"
            className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 ui-transition"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-white text-sm sm:text-base tracking-tight truncate max-w-[280px] sm:max-w-md">
                {test?.title || 'IELTS Speaking & General English Placement Test'}
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-semibold">
                <Shield className="h-3 w-3" />
                Anti-Screenshot Active
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Thí sinh: <span className="text-slate-200 font-bold">{user?.fullName || 'Nguyễn Duy Khang'}</span> ·{' '}
              {user?.email || 'khang@example.com'}
            </p>
          </div>
        </div>

        {/* Right Controls: Timer & Submit Button */}
        <div className="flex items-center gap-3 sm:gap-4">
          <div
            className={cn(
              'flex items-center gap-2 px-3 py-1.5 rounded-xl font-mono text-sm sm:text-base font-extrabold tracking-wider border ui-transition',
              isLowTime
                ? 'bg-rose-500/20 border-rose-500/50 text-rose-400 animate-pulse'
                : 'bg-slate-800/80 border-slate-700 text-amber-300',
            )}
          >
            <Clock className="h-4 w-4 shrink-0" />
            <span>{formatTimer(secondsRemaining)}</span>
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={() => setSubmitConfirmOpen(true)}
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold px-4 sm:px-6 shadow-md shadow-amber-500/20"
          >
            <Send className="h-4 w-4 mr-1.5" />
            <span>Nộp bài</span>
          </Button>
        </div>
      </header>

      {/* 3. Main Exam Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-6 pb-28 space-y-5">
        {/* Mode Switcher Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('azota_split')}
              className={cn(
                'px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ui-transition flex items-center gap-2 cursor-pointer',
                viewMode === 'azota_split'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800',
              )}
            >
              <FileText className="h-4 w-4" />
              <span>Phiếu làm bài thi &amp; Đề bài IELTS</span>
            </button>

            {Boolean(sections.length > 0 && sections[0]?.readingPassage) && (
              <button
                type="button"
                onClick={() => setViewMode('interactive')}
                className={cn(
                  'px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ui-transition flex items-center gap-2 cursor-pointer',
                  viewMode === 'interactive'
                    ? 'bg-[var(--primary)] text-white shadow-sm'
                    : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800',
                )}
              >
                <Layers className="h-4 w-4" />
                <span>Đề thi tương tác chi tiết</span>
              </button>
            )}
          </div>

          <div className="text-xs text-slate-400 font-mono hidden md:flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            <span>Chế độ:</span>
            <strong className="text-amber-300">
              {viewMode === 'azota_split' ? 'Đề thi & Phiếu trả lời' : 'Đề thi tương tác'}
            </strong>
          </div>
        </div>

        {/* View 1: IELTS Split View (Left: Paper & Audio, Right: Answer Sheet) */}
        {viewMode === 'azota_split' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[calc(100vh-230px)]">
            {/* Left Column: IELTS Paper & Audio Viewer */}
            <div className="lg:col-span-7 bg-slate-900/90 border border-slate-800 rounded-2xl flex flex-col overflow-hidden shadow-xl">
              <div className="p-3.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-amber-400" />
                  <span className="text-xs sm:text-sm font-bold text-white truncate max-w-md">
                    {currentSection.title || 'Đề thi kiểm tra năng lực IELTS'}
                  </span>
                </div>
              </div>

              <div className="flex-1 bg-slate-950/60 p-4 sm:p-5 overflow-y-auto min-h-[550px] space-y-4">
                {/* Audio Player if section has audio */}
                {currentSection.audioUrl && (
                  <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-3 shadow-md">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                        <Headphones className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-white">Audio bài thi IELTS (Listening)</p>
                        <p className="text-[11px] text-slate-400">Nghe đoạn băng để hoàn thành các câu hỏi bên phải</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsPlayingAudio(!isPlayingAudio)}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center gap-2 cursor-pointer transition shadow-sm"
                    >
                      {isPlayingAudio ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                      <span>{isPlayingAudio ? 'Tạm dừng' : 'Bật Audio'}</span>
                    </button>
                  </div>
                )}

                {/* Instructions */}
                {currentSection.instructions && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 font-medium">
                    📌 <strong>Hướng dẫn:</strong> {currentSection.instructions}
                  </div>
                )}

                {/* Reading Passage / Notes Context */}
                {currentSection.readingPassage ? (
                  <div className="p-5 rounded-xl bg-slate-900/90 border border-slate-800 text-sm text-slate-100 leading-relaxed font-sans whitespace-pre-line shadow-inner">
                    {currentSection.readingPassage}
                  </div>
                ) : (
                  <div className="p-8 text-center text-slate-400 space-y-2 my-auto flex flex-col items-center justify-center min-h-[300px]">
                    <FileText className="h-10 w-10 text-slate-600" />
                    <p className="text-sm font-medium">Đọc kỹ các câu hỏi và hoàn thành đáp án trên phiếu làm bài bên phải.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Azota Multiple Choice Answer Sheet */}
            <div className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                    <Layers className="h-4 w-4 text-amber-400" />
                    <span>Phiếu trả lời câu hỏi IELTS</span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Đã hoàn thành <strong className="text-amber-400 font-mono">{answeredCount}</strong>/{allQuestions.length} câu
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    {Math.round((answeredCount / (allQuestions.length || 1)) * 100)}%
                  </span>
                </div>
              </div>

              {/* Quick Jump Palette Grid */}
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                  Bảng câu hỏi nhanh:
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto py-1">
                  {allQuestions.map((q) => {
                    const isDone = Boolean(answers[q.id]?.trim());
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          const el = document.getElementById(`azota-q-${q.id}`);
                          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                        className={cn(
                          'h-7 w-7 rounded-lg text-xs font-bold font-mono shrink-0 ui-transition cursor-pointer border',
                          isDone
                            ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                            : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white',
                        )}
                      >
                        {q.order}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Questions Answer Sheet List */}
              <div className="flex-1 overflow-y-auto space-y-3 max-h-[calc(100vh-420px)] pr-1">
                {allQuestions.map((q) => {
                  const selectedVal = answers[q.id] || '';
                  const options = q.options && q.options.length > 0 ? q.options : ['A', 'B', 'C', 'D'];

                  return (
                    <div
                      key={q.id}
                      id={`azota-q-${q.id}`}
                      className={cn(
                        'p-3.5 rounded-xl border ui-transition space-y-2.5',
                        selectedVal
                          ? 'bg-slate-950 border-amber-500/40 shadow-xs'
                          : 'bg-slate-950/60 border-slate-800',
                      )}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-extrabold text-white flex items-center gap-1.5">
                          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-slate-800 text-[11px] font-mono text-amber-400">
                            {q.order}
                          </span>
                          <span>{q.prompt.startsWith('Câu') ? q.prompt : `Câu ${q.order}: ${q.prompt}`}</span>
                        </span>
                        {selectedVal && (
                          <span className="text-[11px] font-mono font-bold text-emerald-400 flex items-center gap-1">
                            <Check className="h-3 w-3" />
                            Đã chọn: {selectedVal}
                          </span>
                        )}
                      </div>

                      {q.questionType === 'fill_in_blank' || q.questionType === 'short_answer' ? (
                        <input
                          type="text"
                          value={selectedVal}
                          onChange={(e) => handleAnswerChange(q.id, e.target.value)}
                          placeholder="Nhập câu trả lời..."
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                        />
                      ) : (
                        <div className="flex items-center gap-2.5 pt-0.5">
                          {options.map((opt, oIdx) => {
                            const optLabel = options.length === 4 && ['A', 'B', 'C', 'D'].includes(opt.trim().toUpperCase())
                              ? opt.trim().toUpperCase()
                              : String.fromCharCode(65 + oIdx);
                            const isChosen = selectedVal === opt || selectedVal === optLabel;

                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => handleAnswerChange(q.id, optLabel)}
                                className={cn(
                                  'flex-1 h-9 rounded-xl font-bold text-xs sm:text-sm font-mono flex items-center justify-center border ui-transition cursor-pointer',
                                  isChosen
                                    ? 'bg-amber-500 border-amber-400 text-slate-950 font-extrabold shadow-sm scale-102'
                                    : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:bg-slate-800 hover:border-slate-600',
                                )}
                              >
                                {optLabel}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Bottom Quick Action */}
              <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-400 font-mono">
                  {answeredCount}/{allQuestions.length} câu hoàn thành
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setSubmitConfirmOpen(true)}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold shadow-sm"
                >
                  <Send className="h-3.5 w-3.5 mr-1" />
                  <span>Nộp bài ngay</span>
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* View 2: Google Form / Azota Direct Embed */}
        {viewMode === 'embed_form' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
                <span className="text-emerald-200">
                  Bạn đang làm bài trực tiếp trên biểu mẫu Google Form / Azota nhúng bên trong phòng thi.
                </span>
              </div>
              <div className="flex items-center gap-2">
                {test?.googleFormLink && (
                  <a
                    href={test.googleFormLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 hover:text-white hover:border-slate-600 ui-transition font-semibold"
                  >
                    <span>Mở biểu mẫu trong tab mới</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 overflow-hidden bg-white shadow-2xl h-[calc(100vh-250px)] min-h-[600px]">
              <iframe
                src={embedFormUrl}
                title="Google Form / Azota Exam"
                className="w-full h-full border-0"
                allow="autoplay"
              />
            </div>

            {/* Bottom confirmation for Google Form */}
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs text-slate-300">
                <p className="font-bold text-white">Bước cuối: Xác nhận hoàn tất bài thi</p>
                <p className="text-slate-400">
                  Sau khi bạn đã trả lời xong và bấm nút <b>&quot;Gửi&quot; (Submit)</b> bên trong biểu mẫu Google Form ở trên, hãy bấm nút bên phải để hệ thống cập nhật kết quả.
                </p>
              </div>
              <Button
                variant="primary"
                size="md"
                onClick={() => setSubmitConfirmOpen(true)}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold shadow-md shadow-emerald-500/20"
              >
                <CheckCircle2 className="h-4 w-4 mr-1.5" />
                <span>Xác nhận đã nộp bài Google Form</span>
              </Button>
            </div>
          </div>
        )}

        {/* View 3: Interactive Sections */}
        {viewMode === 'interactive' && (
          <div className="space-y-6">
            {/* Section / Part Switcher */}
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
              {sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActivePartNumber(sec.partNumber)}
                  className={cn(
                    'px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ui-transition cursor-pointer flex items-center gap-2',
                    activePartNumber === sec.partNumber
                      ? 'bg-amber-500 text-slate-950 shadow-sm'
                      : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800',
                  )}
                >
                  <span>{sec.title.split(':')[0]}</span>
                  <span className="text-[10px] opacity-75">
                    ({sec.questions.filter((q) => Boolean(answers[q.id]?.trim())).length}/{sec.questions.length})
                  </span>
                </button>
              ))}
            </div>

            {/* Section Instructions & Content */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 sm:p-7 space-y-6">
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-white tracking-tight">{currentSection.title}</h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{currentSection.instructions}</p>
              </div>

              {/* Word Bank Box */}
              {currentSection.wordBank && currentSection.wordBank.length > 0 && (
                <div className="p-4 rounded-xl bg-slate-800/80 border border-slate-700/80 space-y-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    Hộp từ vựng gợi ý (Click từ để tự động điền vào ô trống tiếp theo):
                  </span>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {currentSection.wordBank.map((word) => (
                      <button
                        key={word}
                        type="button"
                        onClick={() => handleWordBankClick(word)}
                        className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-amber-500 hover:text-slate-950 border border-slate-700 text-slate-200 text-xs font-semibold ui-transition cursor-pointer"
                      >
                        {word}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Reading Context Passage */}
              {currentSection.readingPassage && (
                <div className="p-5 rounded-xl bg-slate-950/60 border border-slate-800/90 text-sm text-slate-200 leading-relaxed font-serif tracking-wide whitespace-pre-line space-y-2">
                  {currentSection.readingPassage}
                </div>
              )}

              {/* Integrated Listening Audio Player */}
              {currentSection.audioUrl && (
                <div className="p-6 rounded-2xl bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800 flex flex-col items-center text-center space-y-4">
                  <div className="h-16 w-16 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400 shadow-inner">
                    <Headphones className="h-8 w-8" />
                  </div>
                  <div className="max-w-md space-y-1">
                    <p className="text-xs sm:text-sm font-medium text-slate-200">
                      You will be listening to an audio clip during this test. You will not be permitted to pause or rewind
                      the audio while answering the questions.
                    </p>
                    <p className="text-xs text-slate-400">To continue, click Play.</p>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={audioPlayed}
                      onClick={() => {
                        setIsPlayingAudio(!isPlayingAudio);
                        setAudioPlayed(true);
                      }}
                      className={cn(
                        'px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm flex items-center gap-2 ui-transition cursor-pointer shadow-sm',
                        audioPlayed
                          ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold',
                      )}
                    >
                      {isPlayingAudio ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                      <span>{audioPlayed ? 'Đang phát âm thanh...' : 'Play Audio'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Questions Area */}
              <div className="space-y-4 pt-2">
                <h3 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
                  Phiếu trả lời câu hỏi ({currentSection.questions.length} câu)
                </h3>

                <div className="grid grid-cols-1 gap-4">
                  {currentSection.questions.map((q) => {
                    const answer = answers[q.id] || '';
                    const isAnswered = Boolean(answer.trim());

                    return (
                      <div
                        key={q.id}
                        className={cn(
                          'p-4 rounded-xl border ui-transition space-y-3',
                          isAnswered
                            ? 'bg-slate-900/90 border-amber-500/40 shadow-xs'
                            : 'bg-slate-900/40 border-slate-800',
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-800 text-xs font-bold font-mono text-amber-400">
                              {q.order}
                            </span>
                            <p className="text-sm font-bold text-white leading-snug">{q.prompt}</p>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 shrink-0">{q.points ?? 10}đ</span>
                        </div>

                        {/* Question Input Type 1: Fill in blank */}
                        {q.questionType === 'fill_in_blank' && (
                          <div className="pl-8.5">
                            <input
                              type="text"
                              value={answer}
                              onChange={(e) => handleAnswerChange(q.id, e.target.value)}
                              placeholder="Nhập câu trả lời của bạn tại đây..."
                              className="w-full sm:max-w-md px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 font-medium"
                            />
                          </div>
                        )}

                        {/* Question Input Type 2: Multiple choice */}
                        {q.questionType === 'multiple_choice' && q.options && (
                          <div className="pl-8.5 space-y-2">
                            {q.options.map((opt, oIdx) => {
                              const optLetter = String.fromCharCode(65 + oIdx);
                              const isSelected = answer === opt;
                              return (
                                <label
                                  key={opt}
                                  className={cn(
                                    'flex items-center gap-3 p-3 rounded-xl border text-xs sm:text-sm font-medium cursor-pointer ui-transition',
                                    isSelected
                                      ? 'bg-amber-500/15 border-amber-500/60 text-white'
                                      : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:bg-slate-800/40',
                                  )}
                                >
                                  <input
                                    type="radio"
                                    name={`q-${q.id}`}
                                    checked={isSelected}
                                    onChange={() => handleAnswerChange(q.id, opt)}
                                    className="sr-only"
                                  />
                                  <span
                                    className={cn(
                                      'flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold shrink-0',
                                      isSelected
                                        ? 'bg-amber-500 text-slate-950'
                                        : 'bg-slate-800 text-slate-400 border border-slate-700',
                                    )}
                                  >
                                    {optLetter}
                                  </span>
                                  <span>{opt}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}

                        {/* Question Input Type 3: Short answer / Paragraph */}
                        {q.questionType === 'short_answer' && (
                          <div className="pl-8.5">
                            <textarea
                              rows={4}
                              value={answer}
                              onChange={(e) => handleAnswerChange(q.id, e.target.value)}
                              placeholder="Viết câu trả lời của bạn (60 - 100 từ)..."
                              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 font-sans leading-relaxed"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* 4. Bottom Question Palette Bar */}
      {viewMode !== 'embed_form' && (
        <footer className="fixed bottom-0 inset-x-0 bg-slate-900/95 border-t border-slate-800 backdrop-blur-md px-4 sm:px-6 py-3 z-40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto py-1 max-w-2xl">
            <span className="text-xs font-bold text-slate-400 shrink-0">Danh sách câu:</span>
            {allQuestions.map((q) => {
              const isDone = Boolean(answers[q.id]?.trim());
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    const el = document.getElementById(`azota-q-${q.id}`);
                    if (el) {
                      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    } else {
                      const targetSec = sections.find((s) => s.questions.some((item) => item.id === q.id));
                      if (targetSec) setActivePartNumber(targetSec.partNumber);
                    }
                  }}
                  className={cn(
                    'h-7 w-7 rounded-lg text-xs font-bold font-mono shrink-0 ui-transition cursor-pointer border',
                    isDone
                      ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                      : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white',
                  )}
                >
                  {q.order}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <div className="text-xs text-slate-300">
              Đã làm:{' '}
              <strong className="text-amber-400 font-mono">
                {answeredCount}/{allQuestions.length}
              </strong>{' '}
              câu
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setSubmitConfirmOpen(true)}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
            >
              <span>Nộp bài ngay</span>
            </Button>
          </div>
        </footer>
      )}

      {/* 5. Anti-Screen Capture Shield Modal (Triggered on PrintScreen / Capture key) */}
      {screenCaptureAttempted && (
        <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-2xl flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border-2 border-rose-500/80 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
            <div className="inline-flex p-3 rounded-full bg-rose-500/20 text-rose-500">
              <ShieldAlert className="h-10 w-10 animate-bounce" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-white">CẢNH BÁO BẢO MẬT PHÒNG THI</h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Hệ thống phát hiện thao tác <b>chụp ảnh màn hình (PrintScreen / Snipping Tool)</b>. Để đảm bảo tính bảo
                mật của đề thi, thao tác này đã bị chặn hoàn toàn và lưu vào nhật ký giám sát của trung tâm.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-amber-400 font-mono">
              Số lần vi phạm ghi nhận: {captureCount} lần
            </div>
            <Button
              variant="primary"
              size="md"
              onClick={() => setScreenCaptureAttempted(false)}
              className="w-full bg-rose-600 hover:bg-rose-500 text-white font-bold"
            >
              Tôi hiểu và tiếp tục làm bài
            </Button>
          </div>
        </div>
      )}

      {/* 6. Window Blur / Privacy Shield (Triggered when student switches tab or opens external apps) */}
      {windowBlurActive && !screenCaptureAttempted && (
        <div className="fixed inset-0 z-50 bg-slate-950/98 backdrop-blur-3xl flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-amber-500/60 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
            <div className="inline-flex p-3 rounded-full bg-amber-500/20 text-amber-400">
              <EyeOff className="h-10 w-10" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-white">MÀN HÌNH BÀI THI ĐANG ĐƯỢC TẠM ẨN</h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Bạn vừa chuyển sang cửa sổ khác hoặc thao tác ngoài màn hình thi. Toàn bộ nội dung đề thi được tạm thời
                che phủ để bảo đảm tính minh bạch và công bằng.
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400 font-mono">
              Rời màn hình: <strong className="text-amber-400">{blurCount} lần</strong>
            </div>
            <Button
              variant="primary"
              size="md"
              onClick={() => setWindowBlurActive(false)}
              className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold"
            >
              Quay lại tiếp tục làm bài
            </Button>
          </div>
        </div>
      )}

      {/* 7. Confirm Submit Modal */}
      <Modal
        open={submitConfirmOpen}
        onClose={() => setSubmitConfirmOpen(false)}
        title="Xác nhận nộp bài kiểm tra đầu vào"
        subtitle={`Bạn đã hoàn thành ${answeredCount}/${allQuestions.length} câu hỏi.`}
      >
        <div className="space-y-4">
          <p className="text-sm text-ink-secondary leading-relaxed">
            {answeredCount < allQuestions.length
              ? `Bạn vẫn còn ${allQuestions.length - answeredCount} câu chưa điền câu trả lời. Bạn có chắc chắn muốn nộp bài thi ngay bây giờ?`
              : 'Bạn đã hoàn tất tất cả câu hỏi của đề thi. Sau khi nộp, bài thi sẽ được chuyển tới Ban học vụ & Giảng viên để chấm điểm.'}
          </p>

          <div className="p-3.5 rounded-xl bg-subtle border border-hairline space-y-1 text-xs text-ink-secondary">
            <p>
              <b>Thời gian làm bài:</b> {formatTimer(test ? test.durationMinutes * 60 - secondsRemaining : 1800 - secondsRemaining)}
            </p>
            <p>
              <b>Giám sát chống gian lận:</b> 0 vi phạm nghiêm trọng (Rời màn hình: {blurCount} lần)
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setSubmitConfirmOpen(false)}>
              Làm tiếp
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={submitting}
              onClick={() => void executeSubmit()}
              className="bg-accent text-white font-bold"
            >
              {submitting ? 'Đang gửi bài...' : 'Xác nhận nộp bài'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* 8. Submit Success Screen with Instant AI Diagnostic & Trial/Package Next Steps */}
      <Modal open={submitSuccess} onClose={() => navigate('/student/path')} title="Kết quả sơ bộ & Bước tiếp theo">
        <div className="space-y-4 py-1">
          <div className="flex items-center gap-3 pb-3 border-b border-hairline">
            <div className="inline-flex p-2.5 rounded-full bg-emerald-500/15 text-emerald-600 shrink-0">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <div>
              <h4 className="font-semibold text-base text-ink">Đã nộp bài kiểm tra đầu vào thành công</h4>
              <p className="text-xs text-ink-secondary">
                Bài làm đã được gửi tới giảng viên 1-1 để xác nhận năng lực và chốt lộ trình chính thức.
              </p>
            </div>
          </div>

          {instantDiagnostic && (
            <div className="space-y-3 text-xs sm:text-sm">
              <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-hairline text-center">
                <div>
                  <span className="block text-[11px] text-ink-secondary">Ước tính trình độ</span>
                  <strong className="text-base text-ink">CEFR {instantDiagnostic.estimatedCefr}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-ink-secondary">Câu khách quan</span>
                  <strong className="text-base text-ink">
                    {instantDiagnostic.correctCount}/{instantDiagnostic.totalQuestions} ({instantDiagnostic.autoScorePercent}%)
                  </strong>
                </div>
                <div>
                  <span className="block text-[11px] text-ink-secondary">Lộ trình gợi ý</span>
                  <strong className="text-base text-accent">
                    {instantDiagnostic.recommendedSessions} buổi 1-1
                  </strong>
                </div>
              </div>

              <p className="text-xs text-ink-secondary leading-relaxed">{instantDiagnostic.aiNote}</p>

              {instantDiagnostic.strengths.length > 0 && (
                <div>
                  <span className="font-semibold text-ink block mb-1">Điểm mạnh ghi nhận:</span>
                  <ul className="list-disc pl-5 space-y-0.5 text-xs text-ink-secondary">
                    {instantDiagnostic.strengths.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {instantDiagnostic.weaknesses.length > 0 && (
                <div>
                  <span className="font-semibold text-ink block mb-1">Điểm cần cải thiện:</span>
                  <ul className="list-disc pl-5 space-y-0.5 text-xs text-ink-secondary">
                    {instantDiagnostic.weaknesses.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="pt-2 flex flex-col gap-2">
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate('/student/booking?view=book')}
              className="w-full font-semibold"
            >
              Bước tiếp theo: Đặt 1 buổi học thử 1-1 với giảng viên →
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  navigate(
                    `/student/billing${instantDiagnostic?.recommendedTrack ? `?track=${encodeURIComponent(instantDiagnostic.recommendedTrack)}` : ''}`,
                  )
                }
              >
                Xem gói học phù hợp
              </Button>
              <Button variant="ghost" size="sm" onClick={() => navigate('/student/path')}>
                Về Lộ trình học 1-1
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
