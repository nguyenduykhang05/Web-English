import { useState } from 'react';
import { BookmarkPlus, Check, ExternalLink, Volume2, X } from 'lucide-react';
import type { CefrLevel } from '@webenglish/shared';
import {
  lookupGrammarWord,
  saveWordToSrs,
  type DictionaryLookupDto,
} from '@/lib/grammarApi';
import { playPronunciation } from '@/lib/practiceHelpers';

interface InlineWordLookupProps {
  text: string;
  cefrLevel?: CefrLevel;
  contextTitle?: string;
}

export function InlineWordLookup({ text, cefrLevel, contextTitle }: InlineWordLookupProps) {
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [entry, setEntry] = useState<DictionaryLookupDto | null>(null);
  const [error, setError] = useState('');
  const [savedWord, setSavedWord] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleLookup = async (rawToken: string) => {
    const clean = rawToken.replace(/^[^a-zA-Z]+|[^a-zA-Z'-]+$/g, '').trim();
    if (!clean || /^_+$/.test(clean)) return;
    setSelectedWord(clean);
    setLoading(true);
    setError('');
    setEntry(null);
    setSavedWord(false);

    const res = await lookupGrammarWord(clean);
    setLoading(false);
    if (!res.ok) {
      setError(res.message || 'Không tra được từ này');
      return;
    }
    setEntry(res.data);
  };

  const handleSaveCard = async () => {
    if (!entry || saving || savedWord) return;
    setSaving(true);
    const meaning = entry.meaningVi || entry.definitionEn || `Từ gặp trong ${contextTitle ?? 'ngữ pháp'}`;
    const res = await saveWordToSrs({
      term: entry.term,
      meaningVi: meaning,
      ipa: entry.ipa || undefined,
      partOfSpeech: entry.partOfSpeech || undefined,
      definitionEn: entry.definitionEn || undefined,
      exampleEn: entry.exampleEn || text,
      contextNote: contextTitle ? `Tra từ trong bài: ${contextTitle}` : undefined,
      cefrLevel,
    });
    setSaving(false);
    if (res.ok) setSavedWord(true);
  };

  const parts = text.split(/(\s+)/);

  return (
    <div className="space-y-2">
      <p lang="en" className="px-3.5 py-2.5 rounded-xl bg-subtle border border-hairline text-sm font-medium text-ink leading-relaxed">
        {parts.map((part, idx) => {
          if (/^\s+$/.test(part)) return part;
          const clean = part.replace(/^[^a-zA-Z]+|[^a-zA-Z'-]+$/g, '');
          if (!clean || /^_+$/.test(part)) {
            return <span key={idx}>{part}</span>;
          }
          return (
            <button
              key={`${idx}-${part}`}
              type="button"
              onClick={() => void handleLookup(part)}
              title="Bấm để tra từ nhanh"
              className="inline rounded px-0.5 underline decoration-dotted decoration-accent/50 underline-offset-4 hover:bg-accent-soft hover:text-accent cursor-pointer transition"
            >
              {part}
            </button>
          );
        })}
      </p>

      {selectedWord && (
        <div
          role="region"
          aria-label={`Tra từ ${selectedWord}`}
          className="p-3 rounded-xl border border-accent-border bg-surface shadow-sm text-xs space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <strong lang="en" className="text-sm font-bold text-ink">
                {entry?.term ?? selectedWord}
              </strong>
              {entry?.ipa && <span className="font-mono text-ink-muted">{entry.ipa}</span>}
              {entry?.partOfSpeech && (
                <span className="px-1.5 py-0.5 rounded bg-subtle text-[10px] font-semibold text-ink-secondary">
                  {entry.partOfSpeech}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {entry && (
                <button
                  type="button"
                  onClick={() => playPronunciation(entry.term, entry.audioUsUrl || entry.audioUkUrl)}
                  aria-label="Nghe phát âm"
                  className="p-1 rounded-lg hover:bg-subtle text-accent cursor-pointer"
                >
                  <Volume2 size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedWord(null)}
                aria-label="Đóng tra từ"
                className="p-1 rounded-lg hover:bg-subtle text-ink-muted cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {loading && <p className="text-ink-muted">Đang tra từ điển...</p>}
          {error && <p className="text-red-600">{error}</p>}
          {entry && (
            <div className="space-y-1.5">
              {entry.meaningVi && (
                <p className="font-semibold text-ink">{entry.meaningVi}</p>
              )}
              {entry.definitionEn && (
                <p lang="en" className="text-ink-secondary">
                  {entry.definitionEn}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <a
                  href={entry.cambridgeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline"
                >
                  Cambridge <ExternalLink size={11} />
                </a>
                <button
                  type="button"
                  disabled={saving || savedWord}
                  onClick={() => void handleSaveCard()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-hairline bg-subtle hover:border-accent text-[11px] font-bold text-ink cursor-pointer disabled:opacity-60"
                >
                  {savedWord ? (
                    <>
                      <Check size={12} className="text-emerald-600" />
                      Đã lưu SRS
                    </>
                  ) : (
                    <>
                      <BookmarkPlus size={12} />
                      Lưu thẻ SRS
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
