import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Volume2 } from 'lucide-react';

export function LessonBoard({
  words,
  onRead,
}: {
  words: { id: string; term: string; correction: string }[];
  onRead: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState('');
  const word = words[Math.min(index, Math.max(0, words.length - 1))];

  useEffect(
    () => () => {
      window.speechSynthesis?.cancel();
    },
    [],
  );

  const listen = () => {
    if (!word || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(word.term);
    speech.lang = 'en-US';
    speech.rate = 0.85;
    window.speechSynthesis.speak(speech);
  };

  if (!word) {
    return null;
  }

  return (
    <section className="cr-lesson-card" aria-label="Bài học từ vựng">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono text-[var(--text-muted)]">
          Từ {Math.min(index + 1, words.length)} / {words.length}
        </span>
        <button type="button" className="cr-lesson-nav" onClick={listen}>
          <Volume2 className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
          <span>Nghe phát âm</span>
        </button>
      </div>

      <div>
        <h3 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight break-words">
          {word.term}
        </h3>
        <p className="text-xs text-[var(--accent-text)] mt-0.5 leading-relaxed">
          {word.correction}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-[var(--border)]">
        <button
          type="button"
          className="cr-lesson-nav"
          disabled={index === 0}
          onClick={() => {
            setIndex(index - 1);
            setMessage('');
          }}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Từ trước</span>
        </button>
        <button
          type="button"
          className="cr-lesson-nav cr-lesson-nav--primary"
          onClick={() => {
            onRead();
            setMessage('Đã luyện từ này trong buổi học.');
          }}
        >
          <span>Đã luyện từ này</span>
        </button>
        <button
          type="button"
          className="cr-lesson-nav"
          disabled={index >= words.length - 1}
          onClick={() => {
            setIndex(index + 1);
            setMessage('');
          }}
        >
          <span>Tiếp</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {message && (
        <p role="status" className="text-[11px] text-[var(--success)] font-medium">
          {message}
        </p>
      )}
    </section>
  );
}
