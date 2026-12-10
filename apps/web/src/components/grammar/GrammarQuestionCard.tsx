import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { CefrLevel, GrammarAnswerItem } from '@webenglish/shared';
import type { GrammarSanitizedQuestionDto } from '@/lib/grammarApi';
import { QUESTION_TYPE_LABELS, toggleWordOrderToken } from '@/lib/grammarHelpers';
import { InlineWordLookup } from './InlineWordLookup';
import { cn } from '@/lib/utils';

interface GrammarQuestionCardProps {
  index: number;
  question: GrammarSanitizedQuestionDto;
  answer: GrammarAnswerItem | undefined;
  onChange: (next: GrammarAnswerItem) => void;
  onSelectChoice?: (selectedIndex: number) => void;
  onSubmitTextEnter?: () => void;
  enableWordLookup?: boolean;
  cefrLevel?: CefrLevel;
  contextTitle?: string;
  disabled?: boolean;
}

export function GrammarQuestionCard({
  index,
  question,
  answer,
  onChange,
  onSelectChoice,
  onSubmitTextEnter,
  enableWordLookup = false,
  cefrLevel,
  contextTitle,
  disabled = false,
}: GrammarQuestionCardProps) {
  const [selectedTokenIndices, setSelectedTokenIndices] = useState<number[]>([]);

  useEffect(() => {
    setSelectedTokenIndices([]);
  }, [question.id]);

  const tokens = question.tokens ?? [];

  const handleToggleToken = (tokenIndex: number) => {
    if (disabled) return;
    const { nextIndices, sentence } = toggleWordOrderToken(
      selectedTokenIndices,
      tokenIndex,
      tokens,
    );
    setSelectedTokenIndices(nextIndices);
    onChange({
      questionId: question.id,
      textAnswer: sentence,
    });
  };

  const handleResetTokens = () => {
    if (disabled) return;
    setSelectedTokenIndices([]);
    onChange({
      questionId: question.id,
      textAnswer: '',
    });
  };

  return (
    <article
      id={`grammar-q-${question.id}`}
      className="p-4 rounded-2xl border border-hairline bg-surface space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center h-6 min-w-6 px-2 rounded-full bg-accent-soft text-accent text-xs font-extrabold">
            {index + 1}
          </span>
          <span className="text-xs font-semibold text-ink-secondary">
            {QUESTION_TYPE_LABELS[question.type]}
          </span>
        </div>
        {question.nodeTitleVi && (
          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-subtle text-ink-secondary">
            {question.nodeTitleVi}
          </span>
        )}
      </div>

      <p className="text-sm font-semibold text-ink">{question.prompt}</p>

      {question.sentence &&
        (enableWordLookup ? (
          <InlineWordLookup
            text={question.sentence}
            cefrLevel={cefrLevel}
            contextTitle={contextTitle}
          />
        ) : (
          <p
            lang="en"
            className="px-3.5 py-2.5 rounded-xl bg-subtle border border-hairline text-sm font-medium text-ink"
          >
            {question.sentence}
          </p>
        ))}

      {(question.type === 'mcq' || question.type === 'error_correction') && question.options && (
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={`Câu ${index + 1}`}>
          {question.options.map((option, optIdx) => {
            const selected = answer?.selectedIndex === optIdx;
            return (
              <button
                key={`${question.id}-opt-${optIdx}`}
                type="button"
                disabled={disabled}
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  onChange({
                    questionId: question.id,
                    selectedIndex: optIdx,
                  });
                  onSelectChoice?.(optIdx);
                }}
                className={cn(
                  'flex items-start gap-3 w-full text-left px-3.5 py-2.5 rounded-xl border text-sm transition cursor-pointer',
                  selected
                    ? 'border-accent bg-accent-soft text-ink font-semibold'
                    : 'border-hairline bg-surface hover:bg-subtle text-ink-secondary',
                  disabled && 'opacity-70 cursor-not-allowed',
                )}
              >
                <span
                  className={cn(
                    'inline-flex items-center justify-center w-6 h-6 rounded-full border text-xs font-bold shrink-0',
                    selected
                      ? 'border-accent bg-accent text-white'
                      : 'border-strong text-ink-secondary',
                  )}
                >
                  {String.fromCharCode(65 + optIdx)}
                </span>
                <span lang="en" className="pt-0.5">
                  {option}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {question.type === 'fill_blank' && (
        <div className="space-y-1.5">
          <input
            type="text"
            disabled={disabled}
            value={answer?.textAnswer ?? ''}
            onChange={(e) =>
              onChange({
                questionId: question.id,
                textAnswer: e.target.value,
              })
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter' && onSubmitTextEnter) {
                e.preventDefault();
                onSubmitTextEnter();
              }
            }}
            placeholder="Nhập đáp án tiếng Anh..."
            aria-label={`Đáp án câu ${index + 1}`}
            lang="en"
            className="w-full px-3.5 py-2.5 rounded-xl border border-hairline bg-subtle text-sm font-medium text-ink focus:outline-none focus:border-accent"
          />
        </div>
      )}

      {question.type === 'word_order' && (
        <div className="space-y-2.5">
          <div className="grammar-word-tray" aria-label="Câu bạn đang ghép">
            {selectedTokenIndices.length === 0 ? (
              <span className="text-xs text-ink-muted">
                Nhấn từng mảnh từ bên dưới theo đúng thứ tự để ghép câu...
              </span>
            ) : (
              selectedTokenIndices.map((tokenIdx, orderIdx) => (
                <button
                  key={`${question.id}-selected-${tokenIdx}-${orderIdx}`}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleToggleToken(tokenIdx)}
                  lang="en"
                  className="grammar-word-chip is-selected"
                >
                  {tokens[tokenIdx]}
                </button>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tokens.map((token, tokenIdx) => {
              const isUsed = selectedTokenIndices.includes(tokenIdx);
              return (
                <button
                  key={`${question.id}-bank-${tokenIdx}`}
                  type="button"
                  disabled={disabled || isUsed}
                  onClick={() => handleToggleToken(tokenIdx)}
                  lang="en"
                  className={cn('grammar-word-chip', isUsed && 'is-used')}
                >
                  {token}
                </button>
              );
            })}
            {selectedTokenIndices.length > 0 && !disabled && (
              <button
                type="button"
                onClick={handleResetTokens}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <RotateCcw size={13} />
                Xếp lại
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
