import { useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  Check,
  ExternalLink,
  FileImage,
  Mic,
  MicOff,
  Search,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { apiJson } from '@/lib/apiClient';
import {
  lookupGrammarWord,
  saveWordToSrs,
  type DictionaryLookupDto,
} from '@/lib/grammarApi';
import { playPronunciation } from '@/lib/practiceHelpers';
import { WorkspaceHeading } from '@/components/ui/Workspace';
import { Panel } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Badge, ProposedAIBadge } from '@/components/ui/Badge';
import { ErrorNotice } from '@/components/ui/States';
import { cn } from '@/lib/utils';

type ActiveTool = 'speaking' | 'w2' | 'w1' | 'lookup' | null;

interface AiSpeakingAssessmentDto {
  id: string;
  status: 'proposed';
  summary: string;
  result?: {
    suggestedBand?: number;
    fluency?: number;
    pronunciation?: number;
    lexicalResource?: number;
    grammarAccuracy?: number;
    drillSuggestions?: string[];
  };
}

interface AiWritingAssessmentDto {
  id: string;
  status: 'proposed';
  summary: string;
  result?: {
    suggestedBand?: number;
    criteria?: {
      taskResponse?: number;
      coherenceCohesion?: number;
      lexicalResource?: number;
      grammaticalRangeAccuracy?: number;
    };
    corrections?: { issue: string; suggestion: string }[];
    teacherActionHint?: string;
  };
}

export default function StudentToolsPage({
  embedded = false,
}: { embedded?: boolean } = {}) {
  const [activeTool, setActiveTool] = useState<ActiveTool>('lookup');

  // Writing Task 2 / Task 1 state
  const [promptText, setPromptText] = useState('');
  const [essayText, setEssayText] = useState('');
  const [targetBand, setTargetBand] = useState('6.5');
  const [chartName, setChartName] = useState('');
  const [chartPreviewUrl, setChartPreviewUrl] = useState('');
  const [writingLoading, setWritingLoading] = useState(false);
  const [writingError, setWritingError] = useState('');
  const [needsConsent, setNeedsConsent] = useState(false);
  const [consentSaving, setConsentSaving] = useState(false);
  const [writingResult, setWritingResult] = useState<AiWritingAssessmentDto | null>(null);

  // Speaking AI assessment state
  const [speakingPrompt, setSpeakingPrompt] = useState(
    'Describe a place you enjoy visiting to relax and explain why you like going there.',
  );
  const [speakingTranscript, setSpeakingTranscript] = useState('');
  const [speakingRecording, setSpeakingRecording] = useState(false);
  const [speakingLoading, setSpeakingLoading] = useState(false);
  const [speakingError, setSpeakingError] = useState('');
  const [speakingResult, setSpeakingResult] = useState<AiSpeakingAssessmentDto | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // Dictionary Lookup state
  const [queryWord, setQueryWord] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupEntry, setLookupEntry] = useState<DictionaryLookupDto | null>(null);
  const [srsSaved, setSrsSaved] = useState(false);
  const [srsSaving, setSrsSaving] = useState(false);

  const selectTool = (tool: Exclude<ActiveTool, null>) => {
    setActiveTool(tool);
    setWritingError('');
    setSpeakingError('');
    setNeedsConsent(false);
    setWritingResult(null);
    setSpeakingResult(null);
  };

  const toggleSpeakingMic = () => {
    if (speakingRecording && recognitionRef.current) {
      recognitionRef.current.stop();
      setSpeakingRecording(false);
      return;
    }
    type SpeechRecCtor = new () => {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    };
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecCtor;
      webkitSpeechRecognition?: SpeechRecCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setSpeakingError(
        'Trình duyệt hiện tại chưa hỗ trợ nhận diện giọng nói trực tiếp. Bạn có thể gõ hoặc dán đoạn câu trả lời tiếng Anh vào ô bên dưới để AI chấm điểm.',
      );
      return;
    }
    setSpeakingError('');
    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i += 1) {
        const piece = event.results[i]?.[0]?.transcript;
        if (piece) parts.push(piece.trim());
      }
      if (parts.length > 0) {
        setSpeakingTranscript((prev) => `${prev ? `${prev} ` : ''}${parts.join(' ')}`.trim());
      }
    };
    rec.onerror = () => {
      setSpeakingRecording(false);
    };
    rec.onend = () => {
      setSpeakingRecording(false);
    };
    recognitionRef.current = rec;
    setSpeakingRecording(true);
    rec.start();
  };

  const runSpeakingAssessment = async () => {
    setSpeakingLoading(true);
    setSpeakingError('');
    setNeedsConsent(false);
    setSpeakingResult(null);
    const res = await apiJson<AiSpeakingAssessmentDto>('/api/v1/ai/speaking-assessment', {
      method: 'POST',
      body: JSON.stringify({
        promptText: speakingPrompt.trim(),
        transcriptText: speakingTranscript.trim(),
        targetBand: targetBand.trim() || undefined,
      }),
    });
    setSpeakingLoading(false);
    if (!res.ok) {
      if (res.status === 403) setNeedsConsent(true);
      setSpeakingError(res.message || 'Không thể chấm Speaking lúc này');
      return;
    }
    setSpeakingResult(res.data);
  };

  const runWritingAssessment = async (mode: 'w1' | 'w2') => {
    setWritingLoading(true);
    setWritingError('');
    setNeedsConsent(false);
    setWritingResult(null);

    const prefixedPrompt =
      mode === 'w1'
        ? `[IELTS Writing Task 1${chartName ? ` · Biểu đồ: ${chartName}` : ''}] ${promptText.trim()}`
        : promptText.trim();

    const res = await apiJson<AiWritingAssessmentDto>('/api/v1/ai/writing-assessment', {
      method: 'POST',
      body: JSON.stringify({
        promptText: prefixedPrompt,
        essayText: essayText.trim(),
        targetBand: targetBand.trim() || undefined,
      }),
    });

    setWritingLoading(false);
    if (!res.ok) {
      if (res.status === 403) {
        setNeedsConsent(true);
      }
      setWritingError(res.message || 'Không thể chấm bài lúc này');
      return;
    }
    setWritingResult(res.data);
  };

  const handleEnableAiConsent = async () => {
    setConsentSaving(true);
    const res = await apiJson('/api/v1/students/me', {
      method: 'PATCH',
      body: JSON.stringify({
        consents: {
          dataPrivacyAccepted: true,
          aiProcessingAccepted: true,
        },
      }),
    });
    setConsentSaving(false);
    if (!res.ok) {
      setWritingError(res.message || 'Không cập nhật được đồng thuận AI');
      return;
    }
    setNeedsConsent(false);
    setWritingError('');
    if (activeTool === 'w1' || activeTool === 'w2') {
      await runWritingAssessment(activeTool);
    } else if (activeTool === 'speaking') {
      await runSpeakingAssessment();
    }
  };

  const handleLookupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const word = queryWord.trim();
    if (!word) return;
    setLookupLoading(true);
    setLookupError('');
    setLookupEntry(null);
    setSrsSaved(false);
    const res = await lookupGrammarWord(word);
    setLookupLoading(false);
    if (!res.ok) {
      setLookupError(res.message || 'Không tìm thấy từ này');
      return;
    }
    setLookupEntry(res.data);
  };

  const handleSaveToSrs = async () => {
    if (!lookupEntry || srsSaving || srsSaved) return;
    setSrsSaving(true);
    const res = await saveWordToSrs({
      term: lookupEntry.term,
      meaningVi:
        lookupEntry.meaningVi ||
        lookupEntry.definitionEn ||
        'Từ tra cứu từ công cụ học tập',
      ipa: lookupEntry.ipa || undefined,
      partOfSpeech: lookupEntry.partOfSpeech || undefined,
      definitionEn: lookupEntry.definitionEn || undefined,
      exampleEn: lookupEntry.exampleEn || undefined,
      contextNote: 'Lưu từ Công cụ tra cứu từ vựng',
    });
    setSrsSaving(false);
    if (res.ok) {
      setSrsSaved(true);
    }
  };

  const criteriaItems = writingResult?.result?.criteria
    ? [
        { label: 'Task Response', value: writingResult.result.criteria.taskResponse },
        { label: 'Coherence & Cohesion', value: writingResult.result.criteria.coherenceCohesion },
        { label: 'Lexical Resource', value: writingResult.result.criteria.lexicalResource },
        {
          label: 'Grammatical Range & Accuracy',
          value: writingResult.result.criteria.grammaticalRangeAccuracy,
        },
      ]
    : [];

  return (
    <div className="workspace-stack">
      {!embedded && (
        <WorkspaceHeading
          title="Công cụ hỗ trợ luyện thi"
          description="Gọn nhẹ, mỗi công cụ làm một việc — chấm bài đề xuất bởi AI để giáo viên 1-1 kiểm tra lại và tra từ lưu thẳng sang Ôn tập SRS."
        />
      )}

      <div className="grid gap-3">
        {[
          {
            id: 'speaking' as const,
            badge: 'SP',
            title: 'Luyện Nói & Chấm Speaking bằng AI',
            desc: 'Thu âm câu trả lời bằng micro (hoặc nhập bản ghi lời nói) để AI đánh giá trôi chảy, phát âm, từ vựng và gợi ý bài luyện.',
            tag: 'AI đề xuất · Chờ giáo viên duyệt',
          },
          {
            id: 'w2' as const,
            badge: 'W2',
            title: 'Chấm IELTS Writing Task 2',
            desc: 'Dán đề và bài viết để nhận band gợi ý theo 4 tiêu chí, lỗi cần sửa và nhận xét cho buổi 1-1.',
            tag: 'AI đề xuất · Chờ giáo viên duyệt',
          },
          {
            id: 'w1' as const,
            badge: 'W1',
            title: 'Chấm IELTS Writing Task 1',
            desc: 'Dán đề, đính kèm ảnh biểu đồ và bài mô tả số liệu để đối chiếu mạch lạc và ngữ pháp.',
            tag: 'AI đề xuất · Chờ giáo viên duyệt',
          },
          {
            id: 'lookup' as const,
            badge: 'Aa',
            title: 'Tra cứu từ vựng & Lưu SRS',
            desc: 'Gõ một từ để xem phiên âm IPA, từ loại, ví dụ, nghe phát âm và lưu ngay vào bộ thẻ Ôn tập.',
            tag: 'Không giới hạn',
          },
        ].map((tool) => {
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => selectTool(tool.id)}
              className={cn(
                'w-full text-left p-4 rounded-2xl border transition flex items-center justify-between gap-4 cursor-pointer',
                active
                  ? 'border-accent bg-accent-soft'
                  : 'border-hairline bg-surface hover:border-strong',
              )}
            >
              <div className="flex items-center gap-4 min-w-0">
                <span
                  className={cn(
                    'inline-flex h-11 w-11 items-center justify-center rounded-xl text-sm font-extrabold shrink-0',
                    active ? 'bg-accent text-white' : 'bg-subtle text-ink',
                  )}
                >
                  {tool.badge}
                </span>
                <div className="min-w-0">
                  <strong className="block text-sm sm:text-base font-extrabold text-ink">
                    {tool.title}
                  </strong>
                  <p className="text-xs text-ink-secondary mt-0.5">{tool.desc}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden sm:inline text-xs font-semibold text-ink-secondary">
                  {tool.tag}
                </span>
                <ArrowRight size={16} className="text-accent" />
              </div>
            </button>
          );
        })}
      </div>

      {activeTool === 'speaking' && (
        <Panel className="workspace-panel space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-ink">Luyện Nói &amp; Chấm Speaking bằng AI</h2>
              <p className="text-xs text-ink-secondary mt-0.5">
                Bấm nút Micro để nói tiếng Anh trực tiếp hoặc nhập câu trả lời, sau đó nhận đánh giá chi tiết 4 tiêu chí.
              </p>
            </div>
            <ProposedAIBadge />
          </div>

          {speakingError && <ErrorNotice message={speakingError} />}
          {needsConsent && (
            <div className="p-3.5 rounded-xl border border-amber-500/35 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-ink">
                Tài khoản cần bật đồng thuận xử lý AI để chấm bài nói tự động.
              </span>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={consentSaving}
                onClick={() => void handleEnableAiConsent()}
              >
                {consentSaving ? 'Đang kích hoạt...' : 'Đồng ý & Chấm ngay'}
              </Button>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-ink mb-1" htmlFor="sp-prompt">
                Chủ đề / Câu hỏi luyện nói
              </label>
              <input
                id="sp-prompt"
                type="text"
                value={speakingPrompt}
                onChange={(e) => setSpeakingPrompt(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-hairline bg-subtle text-sm text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-xs font-semibold text-ink" htmlFor="sp-transcript">
                  Nội dung câu trả lời tiếng Anh của bạn
                </label>
                <Button
                  type="button"
                  variant={speakingRecording ? 'danger' : 'secondary'}
                  size="sm"
                  onClick={toggleSpeakingMic}
                >
                  {speakingRecording ? <MicOff size={14} /> : <Mic size={14} />}
                  <span>{speakingRecording ? 'Dừng thu âm' : 'Nói qua Micro'}</span>
                </Button>
              </div>
              <textarea
                id="sp-transcript"
                rows={5}
                value={speakingTranscript}
                onChange={(e) => setSpeakingTranscript(e.target.value)}
                placeholder="Bấm 'Nói qua Micro' hoặc gõ câu trả lời tiếng Anh (tối thiểu 10 ký tự)..."
                lang="en"
                className="w-full px-3.5 py-2.5 rounded-xl border border-hairline bg-subtle text-sm text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-ink-secondary">
                <span>Band mục tiêu:</span>
                <input
                  type="text"
                  value={targetBand}
                  onChange={(e) => setTargetBand(e.target.value)}
                  className="w-20 px-2.5 py-1 rounded-lg border border-hairline bg-subtle text-xs text-ink"
                />
              </div>
              <Button
                type="button"
                variant="primary"
                disabled={
                  speakingLoading ||
                  speakingPrompt.trim().length < 5 ||
                  speakingTranscript.trim().length < 10
                }
                onClick={() => void runSpeakingAssessment()}
              >
                <Sparkles size={15} />
                <span>{speakingLoading ? 'Đang chấm Speaking...' : 'Chấm bài nói bằng AI'}</span>
              </Button>
            </div>
          </div>

          {speakingResult && (
            <div className="p-4 rounded-2xl border border-accent-border bg-accent-soft space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm font-extrabold text-ink">
                  Đề xuất đánh giá Speaking
                </strong>
                {typeof speakingResult.result?.suggestedBand === 'number' && (
                  <Badge tone="proposed">
                    Band ước tính {speakingResult.result.suggestedBand}
                  </Badge>
                )}
              </div>
              <p className="text-sm text-ink-secondary">{speakingResult.summary}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  { label: 'Độ trôi chảy (Fluency)', value: speakingResult.result?.fluency },
                  { label: 'Phát âm (Pronunciation)', value: speakingResult.result?.pronunciation },
                  { label: 'Từ vựng (Lexical)', value: speakingResult.result?.lexicalResource },
                  { label: 'Ngữ pháp (Grammar)', value: speakingResult.result?.grammarAccuracy },
                ].map((c) => (
                  <div
                    key={c.label}
                    className="p-2.5 rounded-xl bg-surface border border-hairline flex items-center justify-between text-xs"
                  >
                    <span className="text-ink-secondary">{c.label}</span>
                    <strong className="text-ink font-extrabold">{c.value ?? '—'}</strong>
                  </div>
                ))}
              </div>
              {speakingResult.result?.drillSuggestions &&
                speakingResult.result.drillSuggestions.length > 0 && (
                  <div className="space-y-1 text-xs">
                    <strong className="text-ink">Bài luyện gợi ý trước buổi 1-1 tới:</strong>
                    <ul className="list-disc pl-5 text-ink-secondary space-y-0.5">
                      {speakingResult.result.drillSuggestions.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          )}
        </Panel>
      )}

      {(activeTool === 'w1' || activeTool === 'w2') && (
        <Panel className="workspace-panel space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-ink">
                {activeTool === 'w2' ? 'IELTS Writing Task 2' : 'IELTS Writing Task 1'}
              </h2>
              <p className="text-xs text-ink-secondary">
                Kết quả ở trạng thái đề xuất để bạn trao đổi và xác nhận cùng giáo viên 1-1.
              </p>
            </div>
            <ProposedAIBadge />
          </div>

          {writingError && <ErrorNotice message={writingError} />}

          {needsConsent && (
            <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50/70 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-ink">
                Bạn cần bật đồng thuận xử lý AI trước khi dùng công cụ chấm bài tự động.
              </span>
              <Button
                size="sm"
                disabled={consentSaving}
                onClick={() => void handleEnableAiConsent()}
              >
                {consentSaving ? 'Đang kích hoạt...' : 'Bật đồng thuận xử lý AI'}
              </Button>
            </div>
          )}

          <div className="grid gap-3">
            <label className="grid gap-1.5 text-xs font-semibold text-ink">
              <span>Đề bài ({activeTool === 'w2' ? 'Task 2' : 'Task 1'})</span>
              <textarea
                rows={2}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Dán đề bài tiếng Anh (tối thiểu 5 ký tự)..."
                className="w-full rounded-xl border border-hairline bg-subtle p-3 text-sm text-ink focus:outline-none focus:border-accent"
              />
            </label>

            {activeTool === 'w1' && (
              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-hairline bg-subtle text-xs font-semibold text-ink cursor-pointer">
                  <FileImage size={15} className="text-accent" />
                  <span>{chartName || 'Đính kèm ảnh biểu đồ (tùy chọn)'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setChartName(file.name);
                      setChartPreviewUrl(URL.createObjectURL(file));
                    }}
                  />
                </label>
                {chartPreviewUrl && (
                  <img
                    src={chartPreviewUrl}
                    alt="Biểu đồ Task 1 đã chọn"
                    className="max-h-56 rounded-xl border border-hairline object-contain bg-surface"
                  />
                )}
              </div>
            )}

            <label className="grid gap-1.5 text-xs font-semibold text-ink">
              <span>Bài viết của bạn</span>
              <textarea
                rows={7}
                value={essayText}
                onChange={(e) => setEssayText(e.target.value)}
                placeholder="Nhập hoặc dán bài viết tiếng Anh của bạn (tối thiểu 15 ký tự)..."
                className="w-full rounded-xl border border-hairline bg-subtle p-3 text-sm text-ink focus:outline-none focus:border-accent"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink-secondary">
                <span>Band mục tiêu:</span>
                <input
                  type="text"
                  value={targetBand}
                  onChange={(e) => setTargetBand(e.target.value)}
                  className="w-20 px-2.5 py-1.5 rounded-lg border border-hairline bg-subtle text-sm font-bold text-ink"
                />
              </label>

              <Button
                disabled={
                  writingLoading ||
                  promptText.trim().length < 5 ||
                  essayText.trim().length < 15
                }
                onClick={() => void runWritingAssessment(activeTool)}
              >
                <Sparkles size={15} />
                {writingLoading ? 'Đang phân tích...' : 'Phân tích bài viết'}
              </Button>
            </div>
          </div>

          {writingResult && (
            <div className="p-4 rounded-2xl border border-accent-border bg-accent-soft space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm font-extrabold text-ink">
                  Đề xuất đánh giá Writing
                </strong>
                {typeof writingResult.result?.suggestedBand === 'number' && (
                  <Badge tone="proposed">
                    Band ước tính {writingResult.result.suggestedBand}
                  </Badge>
                )}
              </div>
              <p className="text-sm text-ink-secondary">{writingResult.summary}</p>
              {criteriaItems.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {criteriaItems.map((item) => (
                    <div
                      key={item.label}
                      className="p-2.5 rounded-xl bg-surface border border-hairline flex items-center justify-between text-xs"
                    >
                      <span className="text-ink-secondary">{item.label}</span>
                      <strong className="text-ink font-extrabold">{item.value ?? '—'}</strong>
                    </div>
                  ))}
                </div>
              )}
              {writingResult.result?.corrections && writingResult.result.corrections.length > 0 && (
                <div className="space-y-1.5 text-xs">
                  <strong className="text-ink">Điểm cần cải thiện:</strong>
                  {writingResult.result.corrections.map((c, idx) => (
                    <div key={idx} className="p-2.5 rounded-xl bg-surface border border-hairline">
                      <div className="font-semibold text-ink">{c.issue}</div>
                      <div className="text-ink-secondary">{c.suggestion}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Panel>
      )}

      {activeTool === 'lookup' && (
        <Panel className="workspace-panel space-y-4">
          <h2 className="text-base font-extrabold text-ink">Tra cứu từ vựng nhanh</h2>

          <form onSubmit={(e) => void handleLookupSubmit(e)} className="flex gap-2">
            <input
              type="text"
              value={queryWord}
              onChange={(e) => setQueryWord(e.target.value)}
              placeholder="Nhập từ tiếng Anh (ví dụ: resilient, articulate, nevertheless)..."
              aria-label="Từ cần tra"
              lang="en"
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-hairline bg-subtle text-sm text-ink focus:outline-none focus:border-accent"
            />
            <Button type="submit" disabled={lookupLoading || !queryWord.trim()}>
              <Search size={15} />
              {lookupLoading ? 'Đang tra...' : 'Tra từ'}
            </Button>
          </form>

          {lookupError && <ErrorNotice message={lookupError} />}

          {lookupEntry && (
            <div className="p-4 rounded-2xl border border-hairline bg-subtle space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 lang="en" className="text-xl font-extrabold text-ink">
                    {lookupEntry.term}
                  </h3>
                  {lookupEntry.ipa && (
                    <span className="font-mono text-sm text-ink-muted">{lookupEntry.ipa}</span>
                  )}
                  {lookupEntry.partOfSpeech && (
                    <Badge tone="neutral">{lookupEntry.partOfSpeech}</Badge>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      playPronunciation(
                        lookupEntry.term,
                        lookupEntry.audioUsUrl || lookupEntry.audioUkUrl,
                      )
                    }
                  >
                    <Volume2 size={14} />
                    Phát âm
                  </Button>
                  <Button
                    size="sm"
                    disabled={srsSaving || srsSaved}
                    onClick={() => void handleSaveToSrs()}
                  >
                    {srsSaved ? (
                      <>
                        <Check size={14} />
                        Đã lưu Ôn tập
                      </>
                    ) : (
                      <>
                        <BookmarkPlus size={14} />
                        Lưu thẻ SRS
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {lookupEntry.meaningVi && (
                <p className="text-sm font-bold text-ink">Nghĩa: {lookupEntry.meaningVi}</p>
              )}
              {lookupEntry.definitionEn && (
                <p lang="en" className="text-sm text-ink-secondary">
                  {lookupEntry.definitionEn}
                </p>
              )}
              {lookupEntry.exampleEn && (
                <p lang="en" className="text-xs italic text-ink-secondary">
                  “{lookupEntry.exampleEn}”
                </p>
              )}

              <div className="flex flex-wrap gap-4 pt-1 text-xs">
                <a
                  href={lookupEntry.cambridgeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                >
                  Cambridge Dictionary <ExternalLink size={12} />
                </a>
                <a
                  href={lookupEntry.oxfordUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                >
                  Oxford Learner’s <ExternalLink size={12} />
                </a>
              </div>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
