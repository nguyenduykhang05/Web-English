import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  BookmarkPlus,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  GitBranch,
  Headphones,
  HelpCircle,
  Mic,
  MicOff,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import {
  apiJson,
  getAccessToken,
  type ApiIpaSymbolDto,
  type ApiMediaSegmentDto,
  type ApiMediaStudyGuideDto,
  type ApiPracticeAttemptDto,
  type ApiPracticeMediaLessonDto,
  type ApiWordDiffDto,
  type ApiWordLookupDto,
} from '@/lib/apiClient';
import {
  maskSentenceForDictation,
  playAccentAudio,
  speakWithTts,
  splitHighlightedWord,
} from '@/lib/practiceHelpers';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { PracticeHeading } from '@/components/ui/LearningActivities';
import { WorkspaceHeading } from '@/components/ui/Workspace';
import { EmptyState, ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { SentencePlayer } from '@/components/ui/SentencePlayer';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Panel } from '@/components/ui/Panel';

type LabTab = 'media' | 'ipa';
type MediaMode = 'listen' | 'dictation' | 'shadowing' | 'guide';
type IpaSubTab = 'chart' | 'quiz';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function buildClientStudyGuide(
  lessonTitle: string,
  segments: ApiMediaSegmentDto[],
): ApiMediaStudyGuideDto {
  const keyPhrases = segments
    .map((s) => s.keyPhrase)
    .filter((k): k is string => Boolean(k))
    .slice(0, 6);
  const firstSeg = segments[0];
  const secondSeg = segments[1] ?? firstSeg;
  return {
    summaryVi: `Bài luyện "${lessonTitle}" gồm ${segments.length} câu thoại thực tế giúp bạn luyện nghe nối âm, nói đuổi (Shadowing) và áp dụng trực tiếp khi học 1-1.`,
    patterns: [
      {
        formula: keyPhrases[0] ?? 'Mẫu câu mở đầu tự nhiên',
        meaningVi: firstSeg?.textVi ?? 'Cấu trúc giao tiếp tự nhiên trong bài',
        exampleEn: firstSeg?.textEn ?? 'Let us practice this sentence together.',
      },
      {
        formula: keyPhrases[1] ?? 'Phản hồi tiếp nối trong hội thoại',
        meaningVi: secondSeg?.textVi ?? 'Cách nối ý tự nhiên theo ngữ cảnh',
        exampleEn: secondSeg?.textEn ?? 'Could you clarify that point?',
      },
    ],
    usefulPhrases:
      keyPhrases.length > 0
        ? keyPhrases
        : segments.slice(0, 4).map((s) => s.textEn.split(/\s+/).slice(0, 4).join(' ')),
    mindmapBranches: [
      {
        label: 'Mở đầu & Ngữ cảnh',
        items: segments.slice(0, 2).map((s) => s.textEn),
      },
      {
        label: 'Ý chính & Luyện phản xạ',
        items:
          segments.length > 2
            ? segments.slice(2, 4).map((s) => s.textEn)
            : ['Nghe lại tốc độ 0.75x → 1.0x', 'Đọc đuổi theo nhịp điệu'],
      },
    ],
    quizItems: segments.slice(0, 2).map((s, idx) => {
      const distractors = segments
        .filter((o) => o.index !== s.index)
        .slice(0, 2)
        .map((o) => o.textVi);
      const opts = [s.textVi, ...distractors, 'Lời chào kết thúc cuộc họp'].slice(0, 4);
      const shift = idx % opts.length;
      return {
        id: `q-client-${idx}`,
        question: `Nghĩa chính xác nhất của câu "${s.textEn}" là gì?`,
        options: [...opts.slice(shift), ...opts.slice(0, shift)],
        answer: s.textVi,
      };
    }),
    speakingPromptVi: `Tóm tắt lại tình huống "${lessonTitle}" bằng 2–3 câu tiếng Anh và dùng lại cụm khóa trọng tâm khi vào lớp 1-1.`,
  };
}

export interface AudioLabPageProps {
  initialTab?: LabTab;
  initialMediaMode?: MediaMode;
  initialLessonId?: string;
  embedded?: boolean;
}

export default function AudioLabPage({
  initialTab,
  initialMediaMode,
  initialLessonId,
  embedded = false,
}: AudioLabPageProps = {}) {
  const { pushToast, lang } = useUIStore();
  const [searchParams] = useSearchParams();

  const [labTab, setLabTab] = useState<LabTab>(
    () => initialTab ?? (searchParams.get('tab') === 'ipa' ? 'ipa' : 'media'),
  );
  const [lessons, setLessons] = useState<ApiPracticeMediaLessonDto[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [cefrFilter, setCefrFilter] = useState<string>('ALL');
  const [selectedLessonId, setSelectedLessonId] = useState<string>(initialLessonId ?? '');
  const [segIdx, setSegIdx] = useState(0);
  const [mediaMode, setMediaMode] = useState<MediaMode>(() => {
    if (initialMediaMode) return initialMediaMode;
    const modeParam = searchParams.get('mode');
    if (modeParam === 'shadowing' || modeParam === 'guide' || modeParam === 'dictation')
      return modeParam;
    return 'listen';
  });
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [listenOnly, setListenOnly] = useState(false);
  const [showTranslation, setShowTranslation] = useState(true);
  const [loopSegment, setLoopSegment] = useState(false);
  const [playerSourcePref, setPlayerSourcePref] = useState<'mp4' | 'youtube'>('mp4');
  const [mp4Failed, setMp4Failed] = useState(false);

  // Dictation state
  const [typedDictation, setTypedDictation] = useState('');
  const [revealedWordIndices, setRevealedWordIndices] = useState<number[]>([]);
  const [showStarLengths, setShowStarLengths] = useState(false);
  const [dictationResult, setDictationResult] = useState<{
    accuracyPct: number;
    completenessPct: number;
    autoScore: number;
    wordDiffs: ApiWordDiffDto[];
  } | null>(null);

  // Shadowing state
  const [shadowStep, setShadowStep] = useState<1 | 2 | 3 | 4>(1);
  const [hideTextForShadow, setHideTextForShadow] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const [spokenTranscript, setSpokenTranscript] = useState('');
  const [shadowResult, setShadowResult] = useState<{
    accuracyPct: number;
    completenessPct: number;
    fluencyPct?: number;
    autoScore: number;
    wordDiffs: ApiWordDiffDto[];
    proposedStatus: 'proposed' | 'approved' | 'needs_retry';
  } | null>(null);
  const [recentAttempts, setRecentAttempts] = useState<ApiPracticeAttemptDto[]>([]);

  // Rich Word Lookup Popover state
  const [selectedWordToken, setSelectedWordToken] = useState<string | null>(null);
  const [wordLookup, setWordLookup] = useState<ApiWordLookupDto | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  // Study Guide Quiz state
  const [guideQuizAnswers, setGuideQuizAnswers] = useState<Record<string, string>>({});

  // Import YouTube Modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [ytUrl, setYtUrl] = useState('');
  const [ytTitle, setYtTitle] = useState('');
  const [ytCefr, setYtCefr] = useState<'A1' | 'A2' | 'B1' | 'B2' | 'C1'>('B1');
  const [ytTranscript, setYtTranscript] = useState('');
  const [importingYt, setImportingYt] = useState(false);

  // IPA state
  const [ipaSymbols, setIpaSymbols] = useState<ApiIpaSymbolDto[]>([]);
  const [ipaSubTab, setIpaSubTab] = useState<IpaSubTab>('chart');
  const [activeIpaNumber, setActiveIpaNumber] = useState<number>(0);

  // IPA Quiz state
  const [ipaQuizIdx, setIpaQuizIdx] = useState(0);
  const [ipaQuizSelected, setIpaQuizSelected] = useState<string | null>(null);
  const [ipaQuizScore, setIpaQuizScore] = useState(0);
  const [ipaQuizDone, setIpaQuizDone] = useState(false);

  const [playingAll, setPlayingAll] = useState(false);

  const playerPanelRef = useRef<HTMLDivElement | null>(null);
  const playingAllRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const recStartRef = useRef<number>(0);

  const stopAllSpeech = useCallback(() => {
    playingAllRef.current = false;
    setPlayingAll(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAllSpeech();
    };
  }, [stopAllSpeech]);

  const loadLabData = useCallback(async () => {
    const [mediaRes, ipaRes] = await Promise.all([
      apiJson<ApiPracticeMediaLessonDto[]>('/api/v1/practice/media'),
      apiJson<ApiIpaSymbolDto[]>('/api/v1/practice/ipa'),
    ]);
    setLoaded(true);
    setLoadError(!mediaRes.ok ? mediaRes.message : !ipaRes.ok ? ipaRes.message : '');
    if (mediaRes.ok) {
      setLessons(mediaRes.data);
      setSelectedLessonId((prev) =>
        mediaRes.data.some((l) => l.id === prev) ? prev : (mediaRes.data[0]?.id ?? ''),
      );
    }
    if (ipaRes.ok) {
      setIpaSymbols(ipaRes.data);
      setActiveIpaNumber((prev) =>
        ipaRes.data.some((s) => s.number === prev) ? prev : (ipaRes.data[0]?.number ?? 0),
      );
    }
    if (getAccessToken()) {
      const attRes = await apiJson<ApiPracticeAttemptDto[]>('/api/v1/practice/attempts');
      if (attRes.ok) {
        setRecentAttempts(attRes.data.slice(0, 6));
      }
    }
  }, []);

  useEffect(() => {
    void loadLabData();
  }, [loadLabData]);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    const modeParam = searchParams.get('mode');
    const importParam = searchParams.get('import');
    const lessonParam = searchParams.get('lesson') ?? initialLessonId;

    if (initialTab) {
      setLabTab(initialTab);
      if (initialMediaMode) {
        setMediaMode(initialMediaMode);
      } else if (modeParam === 'shadowing' || modeParam === 'guide' || modeParam === 'dictation') {
        setMediaMode(modeParam);
      }
    } else if (tabParam === 'ipa') {
      setLabTab('ipa');
    } else {
      setLabTab('media');
      if (modeParam === 'shadowing' || modeParam === 'guide' || modeParam === 'dictation') {
        setMediaMode(modeParam);
      }
    }

    if (lessonParam) {
      const matched = lessons.find((l) => l.id === lessonParam || l.slug === lessonParam);
      if (matched) {
        setSelectedLessonId(matched.id);
        setSegIdx(0);
      }
    }

    if (importParam === '1') {
      setLabTab('media');
      setImportModalOpen(true);
    }
  }, [searchParams, lessons, initialTab, initialMediaMode, initialLessonId]);

  const queryTerm = (searchParams.get('q') ?? '').trim().toLowerCase();

  const filteredLessons = useMemo(() => {
    const byLevel =
      cefrFilter === 'ALL' ? lessons : lessons.filter((l) => l.cefrLevel === cefrFilter);
    if (!queryTerm) return byLevel;
    const matched = byLevel.filter(
      (l) =>
        l.title.toLowerCase().includes(queryTerm) ||
        l.titleVi.toLowerCase().includes(queryTerm) ||
        l.topic.toLowerCase().includes(queryTerm),
    );
    return matched.length > 0 ? matched : byLevel;
  }, [cefrFilter, lessons, queryTerm]);

  const activeLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) ?? lessons[0],
    [lessons, selectedLessonId],
  );

  const activeSegment = activeLesson?.segments[segIdx] ?? activeLesson?.segments[0];

  useEffect(() => {
    setTypedDictation('');
    setRevealedWordIndices([]);
    setDictationResult(null);
    setShadowResult(null);
    setSpokenTranscript('');
    setSelectedWordToken(null);
    setWordLookup(null);
    setGuideQuizAnswers({});
    if (
      activeLesson?.mediaType === 'youtube' ||
      (!activeLesson?.mediaUrl && activeLesson?.youtubeId)
    ) {
      setPlayerSourcePref('youtube');
    } else {
      setPlayerSourcePref('mp4');
    }
  }, [selectedLessonId, segIdx, activeLesson]);

  // Loop segment playback when enabled
  useEffect(() => {
    if (!loopSegment || labTab !== 'media' || !activeSegment) return;
    const timer = setInterval(() => {
      speakWithTts(activeSegment.textEn, playbackRate);
    }, 6500);
    return () => clearInterval(timer);
  }, [loopSegment, labTab, activeSegment, playbackRate]);

  // Recording timer
  useEffect(() => {
    if (!isRecording) return;
    const t = setInterval(() => {
      setRecordedSeconds(Math.max(0, Math.round((Date.now() - recStartRef.current) / 100) / 10));
    }, 200);
    return () => clearInterval(t);
  }, [isRecording]);

  const handlePlayCurrentSegment = () => {
    if (!activeSegment) return;
    if (videoRef.current && playerSourcePref === 'mp4' && activeLesson?.mediaUrl && !listenOnly) {
      videoRef.current.currentTime = activeSegment.startSec;
      videoRef.current.playbackRate = playbackRate;
      void videoRef.current.play().catch(() => {
        speakWithTts(activeSegment.textEn, playbackRate);
      });
      return;
    }
    speakWithTts(activeSegment.textEn, playbackRate);
  };

  const handlePlayFullLesson = (lesson = activeLesson, startIndex = 0) => {
    if (!lesson || lesson.segments.length === 0) return;
    if (playingAllRef.current) {
      stopAllSpeech();
      return;
    }
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      !('SpeechSynthesisUtterance' in window)
    ) {
      pushToast({
        tone: 'danger',
        title: lang === 'vi' ? 'Trình duyệt không hỗ trợ đọc giọng nói' : 'Speech synthesis unavailable',
      });
      return;
    }
    window.speechSynthesis.cancel();
    playingAllRef.current = true;
    setPlayingAll(true);

    const speakAt = (idx: number) => {
      if (!playingAllRef.current || idx >= lesson.segments.length) {
        playingAllRef.current = false;
        setPlayingAll(false);
        return;
      }
      const seg = lesson.segments[idx];
      setSegIdx(idx);
      const utter = new SpeechSynthesisUtterance(seg.textEn);
      utter.lang = 'en-US';
      utter.rate = playbackRate;
      utter.onend = () => {
        if (!playingAllRef.current) return;
        speakAt(idx + 1);
      };
      utter.onerror = () => {
        playingAllRef.current = false;
        setPlayingAll(false);
      };
      window.speechSynthesis.speak(utter);
    };

    speakAt(startIndex);
  };

  const handleCheckDictation = async () => {
    if (!activeLesson || !activeSegment || !typedDictation.trim()) return;
    if (!getAccessToken()) {
      pushToast({ tone: 'danger', title: 'Vui lòng đăng nhập lại để gửi bài.' });
      return;
    }
    const res = await apiJson<{
      accuracyPct: number;
      completenessPct: number;
      autoScore: number;
      wordDiffs: ApiWordDiffDto[];
    }>('/api/v1/practice/dictation', {
      method: 'POST',
      body: JSON.stringify({
        lessonId: activeLesson.id,
        segmentIndex: activeSegment.index,
        typedText: typedDictation.trim(),
      }),
    });
    if (res.ok) setDictationResult(res.data);
    else
      pushToast({
        tone: 'danger',
        title: 'Chưa chấm được bài nghe chép',
        description: res.message,
      });
  };

  const handleStartRecording = async () => {
    if (!activeSegment) return;
    setShadowStep(4);
    setShadowResult(null);
    setSpokenTranscript('');
    recStartRef.current = Date.now();
    setRecordedSeconds(0);
    setIsRecording(false);

    if (typeof window !== 'undefined') {
      const win = window as unknown as {
        SpeechRecognition?: new () => BrowserSpeechRecognition;
        webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
      };
      const SpeechRecCtor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
      if (SpeechRecCtor) {
        try {
          const rec = new SpeechRecCtor();
          rec.lang = 'en-US';
          rec.interimResults = false;
          rec.maxAlternatives = 1;
          rec.onresult = (evt) => {
            const first = evt.results[0]?.[0]?.transcript;
            if (first) setSpokenTranscript(first);
          };
          rec.onerror = () => {
            // Silently ignore if mic permission or offline speech service unavailable
          };
          rec.start();
          recognitionRef.current = rec;
        } catch {
          // Ignore SpeechRecognition startup error
        }
      }

      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const recorder = new MediaRecorder(stream);
          recorder.onstop = () => {
            stream.getTracks().forEach((tr) => tr.stop());
          };
          recorder.start();
          recStartRef.current = Date.now();
          setIsRecording(true);
          mediaRecorderRef.current = recorder;
        } catch {
          setIsRecording(false);
          setRecordedSeconds(0);
          pushToast({
            tone: 'danger',
            title: 'Chưa ghi âm được. Vui lòng kiểm tra quyền micro.',
            description: 'Bạn vẫn có thể nhập bản chép lời để luyện đối chiếu văn bản.',
          });
        }
      }
    }
  };

  const handleStopRecording = () => {
    setIsRecording(false);
    const elapsed = Math.max(0, Math.round((Date.now() - recStartRef.current) / 100) / 10);
    setRecordedSeconds(elapsed);

    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // Ignore
    }

    if (!spokenTranscript.trim() && activeSegment) {
      pushToast({
        tone: 'neutral',
        title: 'Chưa nhận được lời nói từ trình duyệt',
        description:
          'Bạn có thể ghi lại hoặc nhập đúng bản chép lời của mình. Hệ thống không tự điền đáp án thay bạn.',
      });
    }
  };

  const handleSubmitShadowing = async () => {
    if (!activeLesson || !activeSegment || !spokenTranscript.trim()) return;
    if (!getAccessToken()) {
      pushToast({ tone: 'danger', title: 'Vui lòng đăng nhập lại để gửi bài.' });
      return;
    }
    const res = await apiJson<{
      accuracyPct: number;
      completenessPct: number;
      fluencyPct?: number;
      autoScore: number;
      wordDiffs: ApiWordDiffDto[];
      proposedStatus: 'proposed' | 'approved' | 'needs_retry';
    }>('/api/v1/practice/shadowing', {
      method: 'POST',
      body: JSON.stringify({
        lessonId: activeLesson.id,
        segmentIndex: activeSegment.index,
        spokenTranscript: spokenTranscript.trim(),
        durationSec: recordedSeconds >= 0.3 && recordedSeconds <= 120 ? recordedSeconds : undefined,
      }),
    });
    if (res.ok) {
      setShadowResult(res.data);
      pushToast({
        tone: 'success',
        title: 'Đã gửi bản chép lời cho giáo viên xem lại.',
        description: 'Điểm đối chiếu văn bản không thay thế đánh giá năng lực nói và phát âm.',
      });
      await loadLabData();
    } else {
      pushToast({ tone: 'danger', title: 'Chưa gửi được bài luyện', description: res.message });
    }
  };

  const handleInspectWordToken = async (rawTok: string) => {
    const clean = rawTok.replace(/[^a-zA-Z'-]/g, '').trim();
    if (!clean) return;
    setSelectedWordToken(clean);
    setLookupLoading(true);
    const encoded = encodeURIComponent(clean.toLowerCase());
    setWordLookup({
      term: clean,
      ipa: '',
      partOfSpeech: 'word',
      meaningVi: '',
      definitionEn: 'Đang tra cứu từ điển & phiên âm IPA...',
      cambridgeUrl: `https://dictionary.cambridge.org/dictionary/english/${encoded}`,
      oxfordUrl: `https://www.oxfordlearnersdictionaries.com/definition/english/${encoded}`,
    });

    const res = await apiJson<ApiWordLookupDto>(`/api/v1/practice/lookup?word=${encoded}`);
    setLookupLoading(false);
    if (res.ok) {
      setWordLookup(res.data);
    } else {
      setWordLookup({
        term: clean,
        ipa: '',
        partOfSpeech: 'word',
        meaningVi: '',
        definitionEn: `Từ vựng "${clean}" trong ngữ cảnh bài học.`,
        cambridgeUrl: `https://dictionary.cambridge.org/dictionary/english/${encoded}`,
        oxfordUrl: `https://www.oxfordlearnersdictionaries.com/definition/english/${encoded}`,
      });
    }
  };

  const handleSaveWordFromLookup = async () => {
    if (!wordLookup) return;
    const clean = wordLookup.term;
    if (getAccessToken()) {
      const res = await apiJson('/api/v1/practice/cards', {
        method: 'POST',
        body: JSON.stringify({
          term: clean,
          ipa: wordLookup.ipa || undefined,
          partOfSpeech: wordLookup.partOfSpeech || undefined,
          meaningVi:
            wordLookup.meaningVi ||
            wordLookup.definitionEn ||
            `Từ vựng trích từ bài "${activeLesson?.title ?? 'Audio Lab'}"`,
          definitionEn: wordLookup.definitionEn,
          exampleEn: wordLookup.exampleEn || activeSegment?.textEn,
          contextNote: `Lưu từ phụ đề Audio Lab (${activeLesson?.cefrLevel ?? 'B1'})`,
        }),
      });
      if (res.ok) {
        pushToast({
          tone: 'success',
          title: `Đã lưu "${clean}" vào bộ Flashcard SRS cá nhân`,
        });
      }
    } else {
      pushToast({
        tone: 'success',
        title: `Đã đánh dấu "${clean}" (Đăng nhập để lưu vào Flashcard SRS)`,
      });
    }
    setSelectedWordToken(null);
  };

  const handleImportYoutube = async (e: FormEvent) => {
    e.preventDefault();
    if (!ytUrl.trim() || !ytTitle.trim() || !ytTranscript.trim()) return;
    if (!getAccessToken()) {
      pushToast({ tone: 'danger', title: 'Vui lòng đăng nhập lại để lưu bài luyện.' });
      return;
    }
    setImportingYt(true);
    try {
      const res = await apiJson<ApiPracticeMediaLessonDto>('/api/v1/practice/media/import', {
        method: 'POST',
        body: JSON.stringify({
          youtubeUrl: ytUrl.trim(),
          title: ytTitle.trim(),
          cefrLevel: ytCefr,
          transcriptText: ytTranscript.trim(),
        }),
      });
      if (res.ok) {
        setLessons((prev) => [res.data, ...prev]);
        setSelectedLessonId(res.data.id);
        setSegIdx(0);
        setImportModalOpen(false);
        setYtUrl('');
        setYtTitle('');
        setYtTranscript('');
        pushToast({ tone: 'success', title: 'Đã lưu video và bản chép lời bạn cung cấp.' });
      } else {
        pushToast({ tone: 'danger', title: 'Không thể nhập YouTube', description: res.message });
      }
    } finally {
      setImportingYt(false);
    }
  };

  // Masked words for Dictation hints
  const maskedWords = useMemo(
    () =>
      activeSegment ? maskSentenceForDictation(activeSegment.textEn, revealedWordIndices) : [],
    [activeSegment, revealedWordIndices],
  );

  // Active IPA symbol & groupings
  const activeIpa = useMemo(
    () => ipaSymbols.find((s) => s.number === activeIpaNumber) ?? ipaSymbols[0],
    [ipaSymbols, activeIpaNumber],
  );
  const monophthongs = useMemo(
    () => ipaSymbols.filter((s) => s.category === 'monophthong'),
    [ipaSymbols],
  );
  const diphthongs = useMemo(
    () => ipaSymbols.filter((s) => s.category === 'diphthong'),
    [ipaSymbols],
  );
  const consonants = useMemo(
    () => ipaSymbols.filter((s) => s.category === 'consonant'),
    [ipaSymbols],
  );

  // Build deterministic IPA Quiz questions from loaded IPA chart
  const ipaQuizItems = useMemo(() => {
    const pool = ipaSymbols.slice(0, Math.min(8, ipaSymbols.length));
    return pool.map((sym, idx) => {
      const ex = sym.examples[0] ?? {
        word: 'speak',
        highlightPart: 'ea',
        ipa: '/spiːk/',
        meaningVi: 'nói',
      };
      const distractors = ipaSymbols
        .filter((other) => other.symbol !== sym.symbol)
        .slice(0, 3)
        .map((other) => `/${other.symbol}/`);
      const correct = `/${sym.symbol}/`;
      const options = [correct, ...distractors];
      const shift = idx % options.length;
      return {
        symbol: sym,
        example: ex,
        correct,
        options: [...options.slice(shift), ...options.slice(0, shift)],
      };
    });
  }, [ipaSymbols]);

  const currentIpaQuiz = ipaQuizItems[ipaQuizIdx];

  const renderVideoPlayer = () => {
    if (!activeLesson || listenOnly || (!activeLesson.mediaUrl && !activeLesson.youtubeId)) {
      return null;
    }
    const useYoutube =
      Boolean(activeLesson.youtubeId) && (playerSourcePref === 'youtube' || mp4Failed);
    return (
      <div className="space-y-2">
        {activeLesson.mediaUrl && activeLesson.youtubeId && !mp4Failed && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-ink-muted">Nguồn phát video:</span>
            <button
              type="button"
              onClick={() => {
                setMp4Failed(false);
                setPlayerSourcePref('mp4');
              }}
              className={cn(
                'px-2 py-0.5 rounded border font-mono cursor-pointer',
                playerSourcePref === 'mp4'
                  ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                  : 'bg-subtle text-ink-secondary border-hairline',
              )}
            >
              MP4 Trực tiếp
            </button>
            <button
              type="button"
              onClick={() => setPlayerSourcePref('youtube')}
              className={cn(
                'px-2 py-0.5 rounded border font-mono cursor-pointer',
                playerSourcePref === 'youtube'
                  ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                  : 'bg-subtle text-ink-secondary border-hairline',
              )}
            >
              YouTube Embed
            </button>
          </div>
        )}

        {useYoutube && activeLesson.youtubeId ? (
          <div className="aspect-video w-full max-h-[290px] rounded-[var(--radius-md)] overflow-hidden border border-hairline bg-black">
            <iframe
              title={activeLesson.title}
              src={`https://www.youtube-nocookie.com/embed/${activeLesson.youtubeId}?rel=0`}
              className="w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        ) : activeLesson.mediaUrl && !mp4Failed ? (
          <div className="rounded-[var(--radius-md)] overflow-hidden border border-hairline bg-subtle">
            <video
              ref={videoRef}
              src={activeLesson.mediaUrl}
              controls
              preload="metadata"
              onError={() => setMp4Failed(true)}
              className="w-full max-h-[240px] bg-ink/5"
            />
          </div>
        ) : activeLesson.mediaUrl && mp4Failed ? (
          <div className="px-4 py-3 rounded-[var(--radius-md)] border border-hairline bg-subtle text-xs text-ink-secondary flex flex-wrap items-center justify-between gap-2">
            <span>
              {lang === 'vi'
                ? 'Video gốc đang tạm không tải được — em bấm nút "Phát cả bài" hoặc "Nghe câu" bên dưới để luyện nghe giọng đọc mẫu nhé.'
                : 'Source video is currently unavailable — use "Play full lesson" or "Play sentence" below to practice.'}
            </span>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-6 school-practice">
      {labTab === 'media' && !embedded && <PracticeHeading activity="listen" />}
      {labTab === 'ipa' && !embedded && <WorkspaceHeading title="Luyện phát âm IPA" description="Nghe, nhận biết và thực hành các âm tiếng Anh qua từ và câu ví dụ." visual="study" />}
      {loadError ? (
        <ErrorNotice message={loadError} onRetry={() => void loadLabData()} />
      ) : !loaded ? (
        <LoadingSkeleton rows={2} />
      ) : labTab === 'media' && !lessons.length ? (
        <EmptyState
          title="Chưa có bài luyện nghe và nói"
          hint="Bài luyện tập sẽ xuất hiện khi giáo viên hoặc trung tâm cập nhật tài liệu."
        />
      ) : labTab === 'ipa' && !ipaSymbols.length ? (
        <EmptyState
          title="Chưa có tài liệu phát âm"
          hint="Bảng âm và ví dụ sẽ xuất hiện khi tài liệu được cập nhật."
        />
      ) : null}
      {/* TAB 1: DICTATION, SHADOWING & STUDY GUIDE */}
      {labTab === 'media' && activeLesson && activeSegment && (
        <div className="space-y-5">
          {/* Interactive player and segment practice */}
          <div ref={playerPanelRef} className="space-y-5 scroll-mt-4">
            <Panel className="space-y-4">
              <div className="study-title-row">
                <h2 className="text-lg font-bold text-ink">
                  {lang === 'vi' ? activeLesson.titleVi : activeLesson.title}
                </h2>
                <label className="study-select">
                  {lang === 'vi' ? 'Cách luyện' : 'Practice mode'}
                  <select
                    value={mediaMode}
                    disabled={isRecording}
                    onChange={(event) => {
                      setLoopSegment(false);
                      stopAllSpeech();
                      setMediaMode(event.target.value as MediaMode);
                    }}
                  >
                    <option value="listen">
                      {lang === 'vi' ? 'Nghe từng câu' : 'Listen sentence by sentence'}
                    </option>
                    <option value="dictation">
                      {lang === 'vi' ? 'Nghe và viết' : 'Listen and write'}
                    </option>
                    <option value="shadowing">
                      {lang === 'vi' ? 'Nghe và nói theo' : 'Listen and repeat'}
                    </option>
                    <option value="guide">
                      {lang === 'vi' ? 'Bài tập cho bài nghe' : 'Lesson exercises'}
                    </option>
                  </select>
                </label>
              </div>
              {mediaMode === 'listen' ? (
                <>
                  {renderVideoPlayer()}

                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-[var(--radius-md)] bg-subtle border border-hairline">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant={playingAll ? 'secondary' : 'primary'}
                        size="sm"
                        onClick={() => handlePlayFullLesson(activeLesson, 0)}
                      >
                        {playingAll ? (
                          <Square className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        )}
                        <span>
                          {playingAll
                            ? lang === 'vi'
                              ? 'Dừng phát cả bài'
                              : 'Stop lesson'
                            : lang === 'vi'
                              ? 'Phát cả bài'
                              : 'Play full lesson'}
                        </span>
                      </Button>

                      <div className="inline-flex items-center gap-1 bg-surface border border-hairline rounded-[var(--radius-sm)] px-2 py-1 text-xs font-mono">
                        {[0.75, 1.0, 1.25].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setPlaybackRate(r)}
                            className={cn(
                              'px-1.5 py-0.5 rounded cursor-pointer',
                              playbackRate === r
                                ? 'bg-accent text-white font-bold'
                                : 'text-ink-secondary hover:text-ink',
                            )}
                          >
                            {r}×
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowTranslation((s) => !s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] text-xs border border-hairline bg-surface text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        {showTranslation ? (
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {showTranslation
                            ? lang === 'vi'
                              ? 'Ẩn bản dịch'
                              : 'Hide translation'
                            : lang === 'vi'
                              ? 'Hiện bản dịch'
                              : 'Show translation'}
                        </span>
                      </button>

                      {(activeLesson.mediaUrl || activeLesson.youtubeId) && (
                        <button
                          type="button"
                          onClick={() => setListenOnly((v) => !v)}
                          className={cn(
                            'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] text-xs border cursor-pointer',
                            listenOnly
                              ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                              : 'bg-surface text-ink-secondary border-hairline',
                          )}
                        >
                          <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{listenOnly ? 'Đang ẩn video' : 'Chỉ nghe'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-xs text-ink-muted">
                      <span aria-live="polite" className="tabular-nums font-medium">
                        {lang === 'vi' ? 'Câu' : 'Sentence'} {segIdx + 1} /{' '}
                        {activeLesson.segments.length}
                      </span>
                      {activeLesson.sourceUrl && (
                        <a
                          href={activeLesson.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-accent hover:underline"
                        >
                          <span>{activeLesson.sourceName}</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </div>

                  <SentencePlayer
                    key={activeLesson.id + '-' + segIdx}
                    segment={activeSegment}
                    source={activeLesson.mediaUrl}
                    rate={playbackRate}
                  />

                  <div className="sentence-navigation">
                    <Button
                      variant="secondary"
                      disabled={segIdx === 0}
                      onClick={() => {
                        stopAllSpeech();
                        setSegIdx(segIdx - 1);
                      }}
                    >
                      {lang === 'vi' ? 'Câu trước' : 'Previous'}
                    </Button>
                    {activeLesson.segments.length > 1 && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          stopAllSpeech();
                          setSegIdx((segIdx + 1) % activeLesson.segments.length);
                        }}
                      >
                        {segIdx + 1 === activeLesson.segments.length
                          ? lang === 'vi'
                            ? 'Nghe lại từ đầu'
                            : 'Start again'
                          : lang === 'vi'
                            ? 'Câu tiếp theo'
                            : 'Next sentence'}
                      </Button>
                    )}
                  </div>

                  {/* Full Interactive Transcript */}
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                        {lang === 'vi'
                          ? `Toàn bộ nội dung bài (${activeLesson.segments.length} câu)`
                          : `Full lesson transcript (${activeLesson.segments.length})`}
                      </h3>
                      <span className="text-[11px] text-ink-muted">
                        {lang === 'vi' ? 'Bấm vào từng câu để nghe ngay' : 'Click any line to listen'}
                      </span>
                    </div>
                    <div className="rounded-[var(--radius-md)] border border-hairline bg-surface divide-y divide-[var(--border-hairline)]">
                      {activeLesson.segments.map((seg, idx) => {
                        const isActiveSeg = idx === segIdx;
                        return (
                          <button
                            key={`${activeLesson.id}-seg-${seg.index}`}
                            type="button"
                            onClick={() => {
                              stopAllSpeech();
                              setSegIdx(idx);
                              speakWithTts(seg.textEn, playbackRate);
                            }}
                            className={cn(
                              'w-full flex items-start gap-3 px-3.5 py-2.5 text-left ui-transition cursor-pointer',
                              isActiveSeg ? 'bg-accent-soft/45' : 'hover:bg-subtle/60',
                            )}
                          >
                            <span
                              className={cn(
                                'mt-0.5 text-xs font-mono font-bold tabular-nums shrink-0',
                                isActiveSeg ? 'text-accent' : 'text-ink-muted',
                              )}
                            >
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="flex-1 min-w-0 space-y-0.5">
                              <p lang="en" className="text-sm font-medium text-ink leading-snug">
                                {seg.speaker && (
                                  <span className="font-semibold text-accent mr-1.5">
                                    {seg.speaker}:
                                  </span>
                                )}
                                {seg.textEn}
                              </p>
                              {showTranslation && seg.textVi && (
                                <p lang="vi" className="text-xs text-ink-secondary leading-snug">
                                  {seg.textVi}
                                </p>
                              )}
                            </div>
                            <Volume2
                              className={cn(
                                'h-4 w-4 shrink-0 mt-1',
                                isActiveSeg ? 'text-accent' : 'text-ink-muted',
                              )}
                              aria-hidden="true"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {activeLesson.sourceUrl && (
                    <a
                      href={activeLesson.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="study-text-action"
                    >
                      {activeLesson.sourceName}
                      <ExternalLink aria-hidden="true" />
                    </a>
                  )}
                  {/* Dual Video Player: VOA Public Domain MP4 or YouTube Embed */}
                  {renderVideoPlayer()}

                  {/* Playback Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[var(--radius-md)] bg-subtle border border-hairline">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="primary" size="sm" onClick={handlePlayCurrentSegment}>
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                        <span>Nghe câu {segIdx + 1}</span>
                      </Button>

                      <div className="inline-flex items-center gap-1 bg-surface border border-hairline rounded-[var(--radius-sm)] px-2 py-1 text-xs font-mono">
                        {[0.5, 0.75, 1.0, 1.25].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setPlaybackRate(r)}
                            className={cn(
                              'px-1.5 py-0.5 rounded cursor-pointer',
                              playbackRate === r
                                ? 'bg-accent text-white font-bold'
                                : 'text-ink-secondary hover:text-ink',
                            )}
                          >
                            {r}×
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => setLoopSegment((l) => !l)}
                        className={cn(
                          'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] text-xs border cursor-pointer',
                          loopSegment
                            ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                            : 'bg-surface text-ink-secondary border-hairline',
                        )}
                      >
                        <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Lặp câu</span>
                      </button>

                      {(activeLesson.mediaUrl || activeLesson.youtubeId) && (
                        <button
                          type="button"
                          onClick={() => setListenOnly((v) => !v)}
                          className={cn(
                            'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] text-xs border cursor-pointer',
                            listenOnly
                              ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                              : 'bg-surface text-ink-secondary border-hairline',
                          )}
                        >
                          <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{listenOnly ? 'Đang ẩn video (Chỉ nghe)' : 'Chỉ nghe'}</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowTranslation((s) => !s)}
                      className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      {showTranslation ? (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{showTranslation ? 'Ẩn bản dịch' : 'Hiện bản dịch'}</span>
                    </button>
                  </div>

                  {/* Sentence Selector Pills */}
                  {mediaMode !== 'guide' && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeLesson.segments.map((seg, idx) => (
                        <button
                          key={seg.index}
                          type="button"
                          onClick={() => setSegIdx(idx)}
                          className={cn(
                            'px-2.5 py-1 rounded-[var(--radius-sm)] font-mono text-xs border cursor-pointer',
                            idx === segIdx
                              ? 'bg-ink text-surface border-ink font-bold'
                              : 'bg-surface text-ink-secondary border-hairline hover:border-ink-muted',
                          )}
                        >
                          Câu {idx + 1}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* MODE 1: DICTATION WORKBENCH */}
                  {mediaMode === 'dictation' && (
                    <div className="space-y-4 pt-2">
                      <div className="p-4 rounded-[var(--radius-md)] bg-subtle/60 border border-hairline space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-ink">
                            {activeSegment.speaker ? `${activeSegment.speaker}: ` : ''}Bấm vào ô từ
                            bị bí để mở gợi ý 1 từ:
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setShowStarLengths((v) => !v)}
                              className="text-accent hover:underline cursor-pointer font-mono"
                            >
                              {showStarLengths ? 'Hiện chữ cái đầu' : 'Độ dài (****)'}
                            </button>
                            {activeSegment.keyPhrase && (
                              <Badge tone="neutral" className="font-mono">
                                Cụm khóa: {activeSegment.keyPhrase}
                              </Badge>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {maskedWords.map((mask, wIdx) => {
                            const revealed = revealedWordIndices.includes(wIdx);
                            const rawWord = activeSegment.textEn.split(/\s+/)[wIdx] ?? '';
                            const starMask = '*'.repeat(
                              Math.max(2, rawWord.replace(/[^a-zA-Z0-9']/g, '').length),
                            );
                            return (
                              <button
                                key={`${segIdx}-mask-${wIdx}`}
                                type="button"
                                onClick={() =>
                                  setRevealedWordIndices((prev) =>
                                    prev.includes(wIdx) ? prev : [...prev, wIdx],
                                  )
                                }
                                className={cn(
                                  'px-2 py-1 rounded-[var(--radius-sm)] font-mono text-xs border cursor-pointer',
                                  revealed
                                    ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                                    : 'bg-surface text-ink-secondary border-hairline hover:border-accent',
                                )}
                              >
                                {revealed ? mask : showStarLengths ? starMask : mask}
                              </button>
                            );
                          })}
                        </div>

                        {showTranslation && (
                          <p className="text-xs text-ink-secondary pt-1">
                            Nghĩa câu: <em>{activeSegment.textVi}</em>
                          </p>
                        )}
                      </div>

                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={typedDictation}
                          onChange={(e) => setTypedDictation(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && e.shiftKey) {
                              e.preventDefault();
                              void handleCheckDictation();
                            }
                          }}
                          placeholder="Gõ chính xác câu tiếng Anh bạn vừa nghe được... (Shift+Enter để kiểm tra)"
                          className="w-full px-3.5 py-2.5 rounded-[var(--radius-md)] border border-hairline bg-surface font-mono text-sm text-ink"
                        />
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={!typedDictation.trim()}
                            onClick={() => void handleCheckDictation()}
                          >
                            Kiểm tra chính tả
                          </Button>
                        </div>
                      </div>

                      {dictationResult && (
                        <div className="p-4 rounded-[var(--radius-md)] bg-surface border border-hairline space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold text-ink">
                              Kết quả đối chiếu từng từ
                            </span>
                            <div className="flex items-center gap-2 font-mono text-xs">
                              <Badge
                                tone={dictationResult.accuracyPct >= 80 ? 'completed' : 'proposed'}
                              >
                                Chính xác: {dictationResult.accuracyPct}%
                              </Badge>
                              <Badge tone="neutral">Điểm: {dictationResult.autoScore}/100</Badge>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {dictationResult.wordDiffs.map((wd, idx) => (
                              <div
                                key={`${wd.expected}-${idx}`}
                                className={cn(
                                  'px-2.5 py-1 rounded-[var(--radius-sm)] text-xs font-mono border',
                                  wd.status === 'exact'
                                    ? 'bg-[var(--status-completed-bg)] text-[var(--status-completed-text)] border-emerald-300'
                                    : wd.status === 'wrong'
                                      ? 'bg-[var(--status-alert-bg)] text-[var(--status-alert-text)] border-red-300'
                                      : 'bg-[var(--status-proposed-bg)] text-[var(--status-proposed-text)] border-dashed border-amber-400',
                                )}
                              >
                                {wd.status === 'wrong' && wd.actual && (
                                  <span className="line-through mr-1 opacity-75">{wd.actual}</span>
                                )}
                                <span className="font-bold">{wd.expected}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* MODE 2: SHADOWING WORKBENCH + RICH WORD LOOKUP POPUP */}
                  {mediaMode === 'shadowing' && (
                    <div className="space-y-4 pt-2">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          { step: 1 as const, label: '1. Nghe mẫu' },
                          { step: 2 as const, label: '2. Đọc đè có chữ' },
                          { step: 3 as const, label: '3. Shadow ẩn chữ' },
                          { step: 4 as const, label: '4. Ghi âm & Nộp' },
                        ].map((s) => (
                          <button
                            key={s.step}
                            type="button"
                            onClick={() => {
                              setShadowStep(s.step);
                              setHideTextForShadow(s.step === 3);
                            }}
                            className={cn(
                              'px-3 py-2 rounded-[var(--radius-sm)] text-xs font-medium border cursor-pointer ui-transition',
                              shadowStep === s.step
                                ? 'bg-accent text-white border-accent font-semibold'
                                : 'bg-subtle text-ink-secondary border-hairline',
                            )}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>

                      {/* Click-to-Lookup Interactive Subtitle Box */}
                      <div className="p-4 rounded-[var(--radius-md)] bg-subtle/60 border border-hairline space-y-3">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-ink">
                            {activeSegment.speaker ? `${activeSegment.speaker}: ` : ''}Bấm vào từ
                            bất kỳ để tra IPA (US/UK), Cambridge/Oxford &amp; lưu Flashcard:
                          </span>
                          <button
                            type="button"
                            onClick={() => setHideTextForShadow((h) => !h)}
                            className="text-accent hover:underline cursor-pointer"
                          >
                            {hideTextForShadow ? 'Hiện chữ' : 'Ẩn chữ để Shadow'}
                          </button>
                        </div>

                        {hideTextForShadow ? (
                          <p className="text-sm font-mono text-ink-muted italic py-2">
                            [Đang ẩn chữ — Nghe giọng mẫu và nói đuổi ngay lập tức theo nhịp điệu]
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5 leading-relaxed">
                            {activeSegment.textEn.split(/\s+/).map((tok, tIdx) => (
                              <button
                                key={`${segIdx}-tok-${tIdx}`}
                                type="button"
                                onClick={() => void handleInspectWordToken(tok)}
                                className={cn(
                                  'px-1.5 py-0.5 rounded border text-sm font-medium cursor-pointer ui-transition',
                                  selectedWordToken?.toLowerCase() ===
                                    tok.replace(/[^a-zA-Z'-]/g, '').toLowerCase()
                                    ? 'bg-accent-soft text-accent border-accent font-bold'
                                    : 'bg-surface border-hairline text-ink hover:border-accent hover:text-accent',
                                )}
                              >
                                {tok}
                              </button>
                            ))}
                          </div>
                        )}

                        {showTranslation && (
                          <p className="text-xs text-ink-secondary">
                            Dịch nghĩa: {activeSegment.textVi}
                          </p>
                        )}

                        {/* Rich Word Lookup Popup (US/UK audio + IPA + Cambridge/Oxford links + Save SRS) */}
                        {selectedWordToken && wordLookup && (
                          <div className="p-4 rounded-[var(--radius-md)] bg-surface border border-accent-border space-y-3">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-lg font-extrabold text-ink">
                                    {wordLookup.term}
                                  </span>
                                  {wordLookup.ipa && (
                                    <span className="font-mono text-xs text-accent">
                                      {wordLookup.ipa}
                                    </span>
                                  )}
                                  <Badge tone="neutral" className="font-mono">
                                    {wordLookup.partOfSpeech}
                                  </Badge>
                                </div>
                                {wordLookup.meaningVi && (
                                  <p className="text-xs font-semibold text-ink">
                                    {wordLookup.meaningVi}
                                  </p>
                                )}
                                <p className="text-xs text-ink-secondary">
                                  {lookupLoading
                                    ? 'Đang tra cứu từ điển...'
                                    : wordLookup.definitionEn}
                                </p>
                                {wordLookup.exampleEn && (
                                  <p className="text-xs italic text-ink-muted">
                                    “{wordLookup.exampleEn}”
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                    playAccentAudio(wordLookup.term, 'en-US', wordLookup.audioUsUrl)
                                  }
                                >
                                  <Volume2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                                  <span>US</span>
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                    playAccentAudio(wordLookup.term, 'en-GB', wordLookup.audioUkUrl)
                                  }
                                >
                                  <Volume2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                                  <span>UK</span>
                                </Button>
                                <Button
                                  variant="accent"
                                  size="sm"
                                  onClick={() => void handleSaveWordFromLookup()}
                                >
                                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>
                                    {lang === 'vi' ? 'Lưu từ để ôn' : 'Save word to review'}
                                  </span>
                                </Button>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-hairline flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex items-center gap-3">
                                <a
                                  href={wordLookup.cambridgeUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-accent hover:underline"
                                >
                                  <span>Cambridge Dictionary</span>
                                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                </a>
                                <a
                                  href={wordLookup.oxfordUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-accent hover:underline"
                                >
                                  <span>Oxford Learner&apos;s</span>
                                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                </a>
                              </div>
                              <button
                                type="button"
                                onClick={() => setSelectedWordToken(null)}
                                className="text-ink-muted hover:text-ink cursor-pointer"
                              >
                                Đóng tra từ
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Recording & Transcript Submission */}
                      <div className="p-4 rounded-[var(--radius-md)] bg-surface border border-hairline space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            {!isRecording ? (
                              <Button
                                variant="accent"
                                size="sm"
                                onClick={() => void handleStartRecording()}
                              >
                                <Mic className="h-4 w-4" aria-hidden="true" />
                                <span>{lang === 'vi' ? 'Ghi âm giọng em' : 'Record my voice'}</span>
                              </Button>
                            ) : (
                              <Button variant="danger" size="sm" onClick={handleStopRecording}>
                                <MicOff className="h-4 w-4" aria-hidden="true" />
                                <span>Dừng ghi âm ({recordedSeconds}s)</span>
                              </Button>
                            )}
                          </div>
                          <span className="font-mono text-xs text-ink-muted">
                            Hỗ trợ Speech-to-Text + Chỉnh sửa thủ công
                          </span>
                        </div>

                        <textarea
                          rows={2}
                          value={spokenTranscript}
                          onChange={(e) => setSpokenTranscript(e.target.value)}
                          placeholder="Nội dung nhận diện giọng nói hoặc bản chép lời do bạn nhập. Điểm đối chiếu chỉ đánh giá văn bản, không chấm phát âm."
                          className="w-full px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-subtle/40 font-mono text-xs text-ink"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Badge tone="proposed">Tham khảo</Badge>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={!spokenTranscript.trim()}
                            onClick={() => void handleSubmitShadowing()}
                          >
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Đối chiếu &amp; Gửi giáo viên</span>
                          </Button>
                        </div>
                      </div>

                      {shadowResult && (
                        <div className="p-4 rounded-[var(--radius-md)] bg-[var(--status-proposed-bg)]/45 border border-dashed border-[var(--status-proposed-border)] space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-ink">
                                Điểm đối chiếu văn bản: {shadowResult.autoScore}/100
                              </span>
                              <Badge tone="proposed">Tham khảo</Badge>
                            </div>
                            <div className="flex flex-wrap gap-2 font-mono text-xs">
                              <Badge tone="neutral">Chính xác: {shadowResult.accuracyPct}%</Badge>
                              <Badge tone="neutral">Đầy đủ: {shadowResult.completenessPct}%</Badge>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {shadowResult.wordDiffs.map((wd, idx) => (
                              <span
                                key={`${wd.expected}-sh-${idx}`}
                                className={cn(
                                  'px-2 py-0.5 rounded font-mono text-xs border',
                                  wd.status === 'exact'
                                    ? 'bg-[var(--status-completed-bg)] text-[var(--status-completed-text)] border-emerald-300'
                                    : wd.status === 'wrong'
                                      ? 'bg-[var(--status-alert-bg)] text-[var(--status-alert-text)] border-red-300'
                                      : 'bg-surface text-ink-muted line-through border-hairline',
                                )}
                              >
                                {wd.expected}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* MODE 3: BÀI TẬP, MINDMAP & HƯỚNG DẪN HỌC (Corodomo-Style Pastel Cards) */}
                  {mediaMode === 'guide' &&
                    (() => {
                      const activeStudyGuide =
                        activeLesson.studyGuide ??
                        buildClientStudyGuide(activeLesson.titleVi, activeLesson.segments);
                      const scrollToGuideSection = (id: string) => {
                        if (typeof document === 'undefined') return;
                        document
                          .getElementById(id)
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      };
                      return (
                        <div className="space-y-5 pt-2">
                          {/* Corodomo 4 Pastel Summary Cards (clickable jump shortcuts) */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <button
                              type="button"
                              onClick={() => scrollToGuideSection('guide-prep')}
                              className="text-left p-3.5 rounded-2xl bg-surface border border-hairline hover:border-emerald-300 space-y-2 cursor-pointer ui-transition"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300 flex items-center justify-center">
                                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                  ÔN TẬP
                                </span>
                              </div>
                              <p className="text-xs font-bold text-ink">Chuẩn bị 1-1</p>
                              <p className="text-[11px] text-ink-muted">
                                Chuẩn bị câu trả lời cho buổi học với giáo viên.
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => scrollToGuideSection('guide-quiz')}
                              className="text-left p-3.5 rounded-2xl bg-surface border border-hairline hover:border-violet-300 space-y-2 cursor-pointer ui-transition"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="h-9 w-9 rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-300 flex items-center justify-center">
                                  <HelpCircle className="h-4 w-4" aria-hidden="true" />
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 text-[10px] font-bold">
                                  ĐÃ CÓ
                                </span>
                              </div>
                              <p className="text-xs font-bold text-ink">Quiz nhanh</p>
                              <p className="text-[11px] text-ink-muted">
                                {activeStudyGuide.quizItems.length} câu trắc nghiệm hiểu bài.
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => scrollToGuideSection('guide-mindmap')}
                              className="text-left p-3.5 rounded-2xl bg-surface border border-hairline hover:border-sky-300 space-y-2 cursor-pointer ui-transition"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="h-9 w-9 rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300 flex items-center justify-center">
                                  <GitBranch className="h-4 w-4" aria-hidden="true" />
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[10px] font-bold">
                                  ĐÃ CÓ
                                </span>
                              </div>
                              <p className="text-xs font-bold text-ink">Mindmap</p>
                              <p className="text-[11px] text-ink-muted">
                                {activeStudyGuide.mindmapBranches.length} nhánh tóm tắt ý chính.
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => scrollToGuideSection('guide-patterns')}
                              className="text-left p-3.5 rounded-2xl bg-surface border border-hairline hover:border-amber-300 space-y-2 cursor-pointer ui-transition"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="h-9 w-9 rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300 flex items-center justify-center">
                                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-bold">
                                  MẪU CÂU
                                </span>
                              </div>
                              <p className="text-xs font-bold text-ink">Mẫu câu giao tiếp</p>
                              <p className="text-[11px] text-ink-muted">
                                {activeStudyGuide.patterns.length} cấu trúc câu dễ áp dụng.
                              </p>
                            </button>
                          </div>

                          <div
                            id="guide-prep"
                            className="p-4 rounded-2xl bg-[var(--status-proposed-bg)]/50 border border-dashed border-[var(--status-proposed-border)] space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                                <BookOpen className="h-4 w-4 text-accent" aria-hidden="true" />
                                <span>Tóm tắt nội dung &amp; Chuẩn bị trước buổi 1-1</span>
                              </span>
                              <Badge tone="proposed">Tham khảo</Badge>
                            </div>
                            <p className="text-xs text-ink-secondary leading-relaxed">
                              {activeStudyGuide.summaryVi}
                            </p>
                            <p className="text-xs text-ink font-medium">
                              Đề bài nói 1 phút với giáo viên: {activeStudyGuide.speakingPromptVi}
                            </p>
                          </div>

                          {/* Mindmap Visual Branches */}
                          <div id="guide-mindmap" className="space-y-2.5">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
                              <GitBranch className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                              <span>Sơ đồ tư duy ý chính (Mindmap)</span>
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                              {activeStudyGuide.mindmapBranches.map((branch, bIdx) => (
                                <div
                                  key={`${branch.label}-${bIdx}`}
                                  className="p-3.5 rounded-[var(--radius-md)] bg-subtle/60 border border-hairline space-y-2"
                                >
                                  <p className="text-xs font-bold text-accent">
                                    {bIdx + 1}. {branch.label}
                                  </p>
                                  <ul className="space-y-1.5 text-xs text-ink-secondary">
                                    {branch.items.map((it) => (
                                      <li
                                        key={it}
                                        className="px-2 py-1 rounded bg-surface border border-hairline leading-snug"
                                      >
                                        {it}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Sentence Patterns & Useful Phrases */}
                          <div
                            id="guide-patterns"
                            className="grid grid-cols-1 md:grid-cols-2 gap-4"
                          >
                            <div className="space-y-2">
                              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                                Mẫu câu trọng tâm (Sentence Patterns)
                              </h3>
                              <div className="space-y-2">
                                {activeStudyGuide.patterns.map((pat) => (
                                  <div
                                    key={pat.formula}
                                    className="p-3 rounded-[var(--radius-md)] bg-subtle/50 border border-hairline text-xs space-y-1"
                                  >
                                    <p className="font-mono font-bold text-accent">{pat.formula}</p>
                                    <p className="text-ink-secondary">{pat.meaningVi}</p>
                                    <div className="flex items-center justify-between gap-2 pt-1">
                                      <span className="italic text-ink">“{pat.exampleEn}”</span>
                                      <button
                                        type="button"
                                        onClick={() => speakWithTts(pat.exampleEn, 0.9)}
                                        className="p-1 rounded bg-surface border border-hairline text-accent cursor-pointer shrink-0"
                                      >
                                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="space-y-2">
                              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                                Cụm từ hữu ích (Bấm để nghe)
                              </h3>
                              <div className="flex flex-wrap gap-2">
                                {activeStudyGuide.usefulPhrases.map((phrase) => (
                                  <button
                                    key={phrase}
                                    type="button"
                                    onClick={() =>
                                      void handleInspectWordToken(phrase.split(' ')[0])
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface border border-hairline text-xs font-medium text-ink hover:border-accent cursor-pointer"
                                  >
                                    <Volume2
                                      className="h-3 w-3 text-accent"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        speakWithTts(phrase, 0.9);
                                      }}
                                      aria-hidden="true"
                                    />
                                    <span>{phrase}</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>

                          {/* Video Comprehension Quiz */}
                          {activeStudyGuide.quizItems.length > 0 && (
                            <div
                              id="guide-quiz"
                              className="space-y-3 pt-2 border-t border-hairline"
                            >
                              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
                                <HelpCircle
                                  className="h-3.5 w-3.5 text-accent"
                                  aria-hidden="true"
                                />
                                <span>
                                  Quiz hiểu nhanh nội dung bài ({activeStudyGuide.quizItems.length}{' '}
                                  câu)
                                </span>
                              </h3>
                              <div className="space-y-3">
                                {activeStudyGuide.quizItems.map((q) => {
                                  const picked = guideQuizAnswers[q.id];
                                  return (
                                    <div
                                      key={q.id}
                                      className="p-3.5 rounded-[var(--radius-md)] bg-subtle/40 border border-hairline space-y-2 text-xs"
                                    >
                                      <p className="font-bold text-ink">{q.question}</p>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {q.options.map((opt) => {
                                          const isPicked = picked === opt;
                                          const isRight = opt === q.answer;
                                          return (
                                            <button
                                              key={opt}
                                              type="button"
                                              disabled={Boolean(picked)}
                                              onClick={() =>
                                                setGuideQuizAnswers((prev) => ({
                                                  ...prev,
                                                  [q.id]: opt,
                                                }))
                                              }
                                              className={cn(
                                                'text-left p-2.5 rounded-[var(--radius-sm)] border cursor-pointer',
                                                !picked
                                                  ? 'bg-surface border-hairline hover:border-accent'
                                                  : isRight
                                                    ? 'bg-[var(--status-completed-bg)] text-[var(--status-completed-text)] border-emerald-400 font-semibold'
                                                    : isPicked
                                                      ? 'bg-[var(--status-alert-bg)] text-[var(--status-alert-text)] border-red-400'
                                                      : 'bg-surface border-hairline opacity-60',
                                              )}
                                            >
                                              {opt}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                </>
              )}
            </Panel>
          </div>
          <aside
            className="listening-library space-y-4 p-4 rounded-[var(--radius-md)] border border-hairline bg-surface"
            aria-label={lang === 'vi' ? 'Chọn bài nghe' : 'Choose a listening lesson'}
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink">
                  Kho bài thực hành ({filteredLessons.length})
                </h2>
                <div className="flex flex-wrap gap-1">
                  {['ALL', 'A1', 'A2', 'B1', 'B2', 'C1'].map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setCefrFilter(lvl)}
                      className={cn(
                        'px-2.5 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer',
                        cefrFilter === lvl
                          ? 'bg-accent text-white border-accent'
                          : 'bg-subtle text-ink-muted border-hairline',
                      )}
                    >
                      {lvl === 'ALL' ? 'Tất cả' : lvl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="listening-library-list divide-y divide-[var(--border-hairline)] border-t border-b border-hairline">
              {filteredLessons.map((lesson) => {
                const active = lesson.id === activeLesson.id;
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      stopAllSpeech();
                      setSelectedLessonId(lesson.id);
                      setSegIdx(0);
                      setMp4Failed(false);
                      if (typeof window !== 'undefined') {
                        window.requestAnimationFrame(() => {
                          playerPanelRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start',
                          });
                        });
                        if ((!lesson.youtubeId && !lesson.mediaUrl) || lesson.id === activeLesson.id) {
                          if (lesson.segments[0]) {
                            speakWithTts(lesson.segments[0].textEn, playbackRate);
                          }
                        }
                      }
                    }}
                    className={cn(
                      'w-full flex items-center justify-between gap-3 py-3 px-2.5 text-left ui-transition cursor-pointer',
                      active ? 'bg-accent-soft/45' : 'hover:bg-subtle/60',
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={cn(
                          'h-8 w-8 rounded-full flex items-center justify-center shrink-0 border',
                          active
                            ? 'bg-accent text-white border-accent'
                            : 'bg-subtle text-ink-muted border-hairline',
                        )}
                      >
                        {active ? (
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-ink leading-snug truncate">
                          {lesson.titleVi}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                          <span>Trình độ {lesson.cefrLevel}</span>
                          <span>·</span>
                          <span className="tabular-nums">{lesson.segments.length} câu</span>
                          <span>·</span>
                          <span className="truncate">{lesson.sourceName}</span>
                          {lesson.youtubeId && <Badge tone="confirmed">YouTube</Badge>}
                        </div>
                      </div>
                    </div>
                    <span
                      className={cn(
                        'text-xs font-semibold shrink-0',
                        active ? 'text-accent' : 'text-ink-secondary',
                      )}
                    >
                      {active ? 'Đang mở · Nghe lại' : 'Mở bài'}
                    </span>
                  </button>
                );
              })}
            </div>

            {recentAttempts.length > 0 && (
              <div className="pt-3 border-t border-hairline space-y-2">
                <p className="text-xs font-bold text-ink">Lịch sử nộp gần đây</p>
                {recentAttempts.map((att) => (
                  <div
                    key={att.id}
                    className="p-2.5 rounded-[var(--radius-sm)] bg-subtle border border-hairline text-[11px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono font-bold uppercase text-ink">
                        {att.mode} · Câu {att.segmentIndex + 1}
                      </span>
                      <span className="font-mono text-accent font-bold">
                        {att.verifiedScore ?? att.autoScore}/100
                      </span>
                    </div>
                    {att.proposedStatus === 'proposed' ? (
                      <Badge tone="proposed">Tham khảo</Badge>
                    ) : (
                      <Badge tone={att.proposedStatus === 'approved' ? 'completed' : 'alert'}>
                        {att.proposedStatus === 'approved' ? 'GV đã duyệt' : 'Cần luyện lại'}
                      </Badge>
                    )}
                    {att.teacherFeedback && (
                      <p className="text-ink-secondary">{att.teacherFeedback}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </aside>

          <Link className="study-text-action" to="/student/lab?tab=ipa">
            {lang === 'vi' ? 'Tập phát âm' : 'Practise pronunciation'}
          </Link>
        </div>
      )}

      {/* TAB 2: 44-SOUND IPA CHART & QUIZ */}
      {labTab === 'ipa' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {embedded ? (
                <h2 className="text-xl font-bold text-ink">Bảng 44 âm IPA chuẩn bản ngữ</h2>
              ) : (
                <h2 className="text-xl font-bold text-ink">Bảng 44 âm IPA chuẩn bản ngữ</h2>
              )}
            </div>
            <div className="inline-flex p-1 rounded-full bg-subtle border border-hairline gap-1">
              <button
                type="button"
                onClick={() => setIpaSubTab('chart')}
                className={cn(
                  'px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ui-transition',
                  ipaSubTab === 'chart'
                    ? 'bg-accent text-white shadow-xs'
                    : 'text-ink-muted hover:text-ink',
                )}
              >
                Bảng 44 âm
              </button>
              <button
                type="button"
                onClick={() => setIpaSubTab('quiz')}
                className={cn(
                  'px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ui-transition',
                  ipaSubTab === 'quiz'
                    ? 'bg-accent text-white shadow-xs'
                    : 'text-ink-muted hover:text-ink',
                )}
              >
                Luyện IPA Quiz
              </button>
            </div>
          </div>

          {ipaSubTab === 'chart' && activeIpa && (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)] gap-5 items-start">
              <Panel className="space-y-5">
                {[
                  { title: `Nguyên âm đơn (${monophthongs.length})`, items: monophthongs },
                  { title: `Nguyên âm đôi (${diphthongs.length})`, items: diphthongs },
                  { title: `Phụ âm (${consonants.length})`, items: consonants },
                ].map((group) => (
                  <div key={group.title} className="space-y-2.5">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                      {group.title}
                    </h2>
                    <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                      {group.items.map((sym) => {
                        const isSelected = sym.number === activeIpa.number;
                        const sampleWord = sym.examples[0]?.word ?? sym.sampleSentence.targetWord;
                        return (
                          <button
                            key={sym.symbol}
                            type="button"
                            onClick={() => {
                              setActiveIpaNumber(sym.number);
                              speakWithTts(sampleWord, 0.9);
                            }}
                            className={cn(
                              'p-2.5 rounded-[var(--radius-md)] border text-center cursor-pointer ui-transition',
                              isSelected
                                ? 'bg-accent text-white border-accent'
                                : 'bg-subtle/60 text-ink border-hairline hover:border-accent/60',
                            )}
                          >
                            <p className="font-mono text-base font-bold">/{sym.symbol}/</p>
                            <p
                              className={cn(
                                'text-[11px] truncate mt-0.5',
                                isSelected ? 'text-white/90' : 'text-ink-muted',
                              )}
                            >
                              {sampleWord}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </Panel>

              <Panel className="space-y-4 sticky top-20">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-3xl font-extrabold text-accent">
                        /{activeIpa.symbol}/
                      </span>
                      <Badge tone="neutral" className="font-mono">
                        {activeIpa.voicing}
                      </Badge>
                    </div>
                    <h3 className="text-base font-bold text-ink mt-1">{activeIpa.nameVi}</h3>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      speakWithTts(
                        activeIpa.examples[0]?.word ?? activeIpa.sampleSentence.targetWord,
                        0.85,
                      )
                    }
                  >
                    <Volume2 className="h-4 w-4 text-accent" aria-hidden="true" />
                    <span>Nghe âm</span>
                  </Button>
                </div>

                <div className="p-3 rounded-[var(--radius-md)] bg-subtle space-y-1.5 text-xs">
                  <p className="font-bold text-ink">Mẹo đặt khẩu hình:</p>
                  <p className="text-ink-secondary">{activeIpa.articulationTipVi}</p>
                </div>

                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-proposed-bg)]/55 border border-dashed border-[var(--status-proposed-border)] space-y-1 text-xs">
                  <p className="font-bold text-[var(--status-proposed-text)]">
                    Lỗi người Việt hay gặp:
                  </p>
                  <p className="text-ink-secondary">{activeIpa.vietnamesePitfallVi}</p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-ink">Cách viết thường gặp:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeIpa.spellingPatterns.map((sp) => (
                      <Badge key={sp} tone="neutral" className="font-mono">
                        {sp}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-bold text-ink">Từ ví dụ (tô đậm vị trí phát âm):</p>
                  <div className="space-y-1.5">
                    {activeIpa.examples.map((ex) => {
                      const parts = splitHighlightedWord(ex.word, ex.highlightPart);
                      return (
                        <div
                          key={ex.word}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-sm)] bg-subtle border border-hairline text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-ink">
                              {parts.prefix}
                              <span className="text-accent underline decoration-2">
                                {parts.match}
                              </span>
                              {parts.suffix}
                            </span>
                            <span className="font-mono text-ink-muted">{ex.ipa}</span>
                            <span className="text-ink-secondary">— {ex.meaningVi}</span>
                          </div>
                          <button
                            type="button"
                            aria-label={`Nghe từ ${ex.word}`}
                            onClick={() => speakWithTts(ex.word, 0.9)}
                            className="p-1.5 rounded bg-surface border border-hairline text-accent cursor-pointer"
                          >
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-hairline space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-ink">Câu ví dụ:</span>
                    <button
                      type="button"
                      onClick={() => speakWithTts(activeIpa.sampleSentence.textEn, 0.9)}
                      className="text-accent hover:underline cursor-pointer"
                    >
                      Nghe cả câu
                    </button>
                  </div>
                  <p className="font-medium text-ink">{activeIpa.sampleSentence.textEn}</p>
                  <p className="text-ink-secondary">{activeIpa.sampleSentence.textVi}</p>
                </div>
              </Panel>
            </div>
          )}

          {ipaSubTab === 'quiz' && (
            <Panel className="max-w-2xl mx-auto space-y-4">
              {ipaQuizDone || !currentIpaQuiz ? (
                <div className="py-6 text-center space-y-3">
                  <CheckCircle2
                    className="h-8 w-8 text-[var(--status-completed-text)] mx-auto"
                    aria-hidden="true"
                  />
                  <h2 className="text-lg font-bold text-ink">
                    Hoàn thành IPA Quiz: {ipaQuizScore}/{ipaQuizItems.length} câu đúng!
                  </h2>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setIpaQuizIdx(0);
                      setIpaQuizSelected(null);
                      setIpaQuizScore(0);
                      setIpaQuizDone(false);
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Luyện lại</span>
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs font-mono text-ink-muted">
                    <span>
                      Câu {ipaQuizIdx + 1}/{ipaQuizItems.length}
                    </span>
                    <span>Đúng: {ipaQuizScore}</span>
                  </div>

                  <div className="p-5 rounded-[var(--radius-lg)] bg-subtle border border-hairline text-center space-y-3">
                    <p className="text-xs text-ink-secondary">
                      Phần được tô đậm trong từ dưới đây phát âm là ký hiệu IPA nào?
                    </p>
                    {(() => {
                      const p = splitHighlightedWord(
                        currentIpaQuiz.example.word,
                        currentIpaQuiz.example.highlightPart,
                      );
                      return (
                        <p className="text-3xl font-extrabold text-ink">
                          {p.prefix}
                          <span className="text-accent underline decoration-2">{p.match}</span>
                          {p.suffix}
                        </p>
                      );
                    })()}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => speakWithTts(currentIpaQuiz.example.word, 0.85)}
                    >
                      <Volume2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      <span>Nghe phát âm từ này</span>
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {currentIpaQuiz.options.map((opt) => {
                      const isPicked = ipaQuizSelected === opt;
                      const isRight = opt === currentIpaQuiz.correct;
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={ipaQuizSelected !== null}
                          onClick={() => {
                            setIpaQuizSelected(opt);
                            if (opt === currentIpaQuiz.correct) setIpaQuizScore((s) => s + 1);
                          }}
                          className={cn(
                            'p-4 rounded-[var(--radius-md)] border font-mono text-lg font-bold cursor-pointer ui-transition',
                            ipaQuizSelected === null
                              ? 'bg-surface border-hairline hover:border-accent'
                              : isRight
                                ? 'bg-[var(--status-completed-bg)] text-[var(--status-completed-text)] border-emerald-400'
                                : isPicked
                                  ? 'bg-[var(--status-alert-bg)] text-[var(--status-alert-text)] border-red-400'
                                  : 'bg-surface border-hairline opacity-60',
                          )}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>

                  {ipaQuizSelected !== null && (
                    <div className="flex justify-end">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          if (ipaQuizIdx + 1 >= ipaQuizItems.length) {
                            setIpaQuizDone(true);
                          } else {
                            setIpaQuizIdx((i) => i + 1);
                            setIpaQuizSelected(null);
                          }
                        }}
                      >
                        {ipaQuizIdx + 1 >= ipaQuizItems.length ? 'Xem kết quả' : 'Câu tiếp theo →'}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </Panel>
          )}
        </div>
      )}

      {/* Import YouTube Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Nhập video YouTube thành bài luyện cá nhân"
        subtitle="Dán link YouTube và bản chép lời thực tế để luyện nghe chép và đọc theo."
      >
        <form onSubmit={(e) => void handleImportYoutube(e)} className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-ink">Link video YouTube *</label>
            <input
              type="text"
              required
              value={ytUrl}
              onChange={(e) => setYtUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=IpIhzFh0yw8"
              className="mt-1 w-full px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface font-mono text-xs text-ink"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-2">
            <div>
              <label className="text-xs font-semibold text-ink">Tiêu đề bài luyện *</label>
              <input
                type="text"
                required
                value={ytTitle}
                onChange={(e) => setYtTitle(e.target.value)}
                placeholder="Daily Routine Shadowing"
                className="mt-1 w-full px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface text-xs text-ink"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink">CEFR</label>
              <select
                value={ytCefr}
                onChange={(e) => setYtCefr(e.target.value as 'A1' | 'A2' | 'B1' | 'B2' | 'C1')}
                className="mt-1 w-full px-2.5 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface font-mono text-xs text-ink"
              >
                {(['A1', 'A2', 'B1', 'B2', 'C1'] as const).map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-ink">
              Bản chép lời thực tế của video (mỗi câu một dòng; bắt buộc)
            </label>
            <textarea
              rows={4}
              required
              value={ytTranscript}
              onChange={(e) => setYtTranscript(e.target.value)}
              placeholder={
                'First, I wake up at 7 AM.\nThen I review my English flashcards for ten minutes.'
              }
              className="mt-1 w-full px-3 py-2 rounded-[var(--radius-sm)] border border-hairline bg-surface font-mono text-xs text-ink"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setImportModalOpen(false)}
            >
              Huỷ
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={importingYt}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{importingYt ? 'Đang tạo...' : 'Tạo bài luyện'}</span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
