import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Check, LockKeyhole, Star, Trophy, Volume2, Square } from 'lucide-react';
import { cn } from '@/lib/utils';

export function ReadAloudButton({ contentId, compact = false }: { contentId: string; compact?: boolean }) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const refresh = () => setVoices(synth.getVoices());
    refresh();
    synth.addEventListener('voiceschanged', refresh);
    return () => {
      synth.removeEventListener('voiceschanged', refresh);
      synth.cancel();
    };
  }, []);
  const vietnamese = voices.find((voice) => /^vi(?:-|$)/i.test(voice.lang));
  if (!vietnamese) return null;
  const read = () => {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (speaking) { setSpeaking(false); return; }
    const root = document.getElementById(contentId);
    if (!root) return;
    // Respect lang="en" / lang="en-US" on vocabulary and lesson sentences.
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        return node.textContent?.trim() && parent && !parent.closest('[aria-hidden="true"], [hidden], script, style') && parent.getClientRects().length
          ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const segments: { text: string; lang: string }[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const lang = node.parentElement?.closest('[lang]')?.getAttribute('lang') || 'vi-VN';
      const previous = segments[segments.length - 1];
      if (previous?.lang === lang) previous.text += ` ${node.textContent?.trim()}`;
      else segments.push({ text: node.textContent?.trim() || '', lang });
    }
    if (!segments.length) return;
    setSpeaking(true);
    segments.forEach((segment, index) => {
      const utterance = new SpeechSynthesisUtterance(segment.text);
      const english = segment.lang.startsWith('en');
      utterance.lang = english ? 'en-US' : 'vi-VN';
      utterance.voice = english ? voices.find((voice) => voice.lang === 'en-US') || null : vietnamese;
      utterance.rate = 0.85;
      utterance.onerror = () => setSpeaking(false);
      if (index === segments.length - 1) utterance.onend = () => setSpeaking(false);
      synth.speak(utterance);
    });
  };
  return (
    <button
      type="button"
      aria-label={speaking ? 'Dừng đọc màn hình' : 'Nghe đọc màn hình'}
      aria-pressed={speaking}
      onClick={read}
      className={cn(
        'inline-flex items-center justify-center rounded-full border-[3px] border-[#2A62E0] font-extrabold transition cursor-pointer shrink-0',
        speaking ? 'bg-[#2A62E0] text-white' : 'bg-white text-[#2A62E0]',
        compact ? 'h-12 w-12 p-0' : 'h-12 px-4 gap-2 text-base',
      )}
    >
      {speaking ? <Square className="h-6 w-6" aria-hidden="true" /> : <Volume2 className="h-6 w-6" aria-hidden="true" />}
      {!compact && <span>{speaking ? 'Dừng đọc' : 'Nghe đọc'}</span>}
    </button>
  );
}

export function ProgressBar({ value, max = 100, label }: { value: number; max?: number; label: string }) {
  const total = Math.max(1, max);
  const current = Math.min(total, Math.max(0, value));
  return <div className="learning-progress"><span>{label}</span><progress aria-label={label} value={current} max={total} /></div>;
}

export function StarTile({ state = 'empty', label }: { state?: 'full' | 'empty' | 'upcoming'; label: string }) {
  return <span className={cn('star-tile', `star-${state}`)}><Star aria-hidden="true" /><span>{label}</span></span>;
}

interface ChoiceTileProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  unavailable?: boolean;
  children: ReactNode;
}
export function TimeTile({ selected, unavailable, children, className, ...props }: ChoiceTileProps) {
  return <button {...props} type="button" disabled={unavailable || props.disabled} aria-pressed={selected} className={cn('choice-tile', selected && 'choice-selected', unavailable && 'choice-unavailable', className)}>{children}{unavailable && <span className="sr-only"> — Hết chỗ</span>}</button>;
}
export function DayTile(props: ChoiceTileProps) { return <TimeTile {...props} className={cn('day-tile', props.className)} />; }

export function LessonTile({ state, title, children }: { state: 'completed' | 'current' | 'locked' | 'reward'; title: string; children?: ReactNode }) {
  const Icon = state === 'completed' ? Check : state === 'locked' ? LockKeyhole : state === 'reward' ? Trophy : Star;
  const status = { completed: 'Đã xong', current: 'Đang học', locked: 'Sắp mở', reward: 'Phần thưởng' }[state];
  return <article className={cn('lesson-tile', `lesson-${state}`)}><span className="lesson-icon"><Icon aria-hidden="true" /></span><h3>{title}</h3><p>{status}</p>{children}</article>;
}
