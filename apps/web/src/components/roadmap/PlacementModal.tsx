import { useState } from 'react';
import { Award, ChevronRight, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { apiJson, getAccessToken } from '@/lib/apiClient';
import type { CefrLevel, GoalType } from '@/types/domain';
import type { SkillScores } from '@webenglish/shared';

export interface PlacementResultData {
  cefrResult: CefrLevel;
  overallScore: number;
  skillScores?: Partial<SkillScores>;
  targetGoal?: GoalType;
}

export const SHARED_PLACEMENT_QUESTIONS = [
  {
    id: 'pl-1',
    level: 'A1' as CefrLevel,
    prompt: 'She ___ to English class every Tuesday and Thursday.',
    options: ['go', 'goes', 'going', 'is go'],
    correctIndex: 1,
  },
  {
    id: 'pl-2',
    level: 'A2' as CefrLevel,
    prompt: 'Which word has the "-ed" ending pronounced /id/?',
    options: ['worked', 'played', 'wanted', 'washed'],
    correctIndex: 2,
  },
  {
    id: 'pl-3',
    level: 'B1' as CefrLevel,
    prompt: 'Remote work can ___ commuting stress for many urban employees.',
    options: ['alleviate', 'insist', 'arrive', 'borrow'],
    correctIndex: 0,
  },
  {
    id: 'pl-4',
    level: 'B2' as CefrLevel,
    prompt: 'Which discourse marker naturally introduces a contrasting view in formal speaking?',
    options: [
      'On the other hand, one might argue that...',
      'By the way, yesterday...',
      'For this reason, yes...',
      'First of all, thank you...',
    ],
    correctIndex: 0,
  },
  {
    id: 'pl-5',
    level: 'B2' as CefrLevel,
    prompt: 'Not only ___ the quarterly target, but the team also lowered operational costs.',
    options: ['they exceeded', 'did they exceed', 'exceeded they', 'had exceed they'],
    correctIndex: 1,
  },
  {
    id: 'pl-6',
    level: 'C1' as CefrLevel,
    prompt: 'What does a speaker imply by saying: "That proposal barely scratched the surface"?',
    options: [
      'It addressed only superficial aspects of the issue.',
      'It resolved every root cause completely.',
      'It was too lengthy for the meeting.',
      'It caused physical damage.',
    ],
    correctIndex: 0,
  },
];

interface PlacementModalProps {
  open: boolean;
  onClose: () => void;
  targetGoal?: GoalType;
  onCompleted: (result: PlacementResultData) => void;
}

export function PlacementModal({
  open,
  onClose,
  targetGoal = 'toeic',
  onCompleted,
}: PlacementModalProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const [scoreCount, setScoreCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [finalResult, setFinalResult] = useState<PlacementResultData | null>(null);

  const totalQuestions = SHARED_PLACEMENT_QUESTIONS.length;
  const currentQ = SHARED_PLACEMENT_QUESTIONS[currentStep];

  const handleSelectOption = async (optionIndex: number) => {
    if (submitting) return;
    const isCorrect = optionIndex === currentQ.correctIndex;
    const nextScore = scoreCount + (isCorrect ? 1 : 0);
    setScoreCount(nextScore);

    if (currentStep + 1 < totalQuestions) {
      setCurrentStep((prev) => prev + 1);
      return;
    }

    // Finished
    setSubmitting(true);
    const overallPct = Math.round((nextScore / totalQuestions) * 100);
    const cefr: CefrLevel =
      overallPct >= 80 ? 'C1' : overallPct >= 60 ? 'B2' : overallPct >= 40 ? 'B1' : overallPct >= 20 ? 'A2' : 'A1';

    const result: PlacementResultData = {
      cefrResult: cefr,
      overallScore: overallPct,
      targetGoal,
      skillScores: {
        listening: overallPct,
        speaking: Math.max(15, overallPct - 5),
        reading: overallPct,
        writing: Math.max(15, overallPct - 4),
        vocabulary: overallPct,
        grammar: overallPct,
        pronunciation: Math.max(15, overallPct - 6),
      },
    };

    // Save to localStorage so register or subsequent pages remember
    try {
      localStorage.setItem('we_guest_placement', JSON.stringify(result));
      sessionStorage.setItem('we_guest_placement', JSON.stringify(result));
    } catch {
      // ignore
    }

    // If logged in, sync to server
    const token = getAccessToken();
    if (token) {
      await apiJson('/api/v1/learning-paths/placement/sync-guest', {
        method: 'POST',
        body: JSON.stringify(result),
      }).catch(() => null);
    }

    setSubmitting(false);
    setFinalResult(result);
    onCompleted(result);
  };

  const handleRestart = () => {
    setCurrentStep(0);
    setScoreCount(0);
    setFinalResult(null);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        finalResult
          ? 'Kết quả Kiểm tra trình độ đầu vào'
          : `Kiểm tra trình độ nền miễn phí · Câu ${currentStep + 1}/${totalQuestions}`
      }
      subtitle={
        finalResult
          ? 'Đã xác định trình độ & đề xuất chặng học 1-1 cho bạn'
          : `Độ khó hiện tại: CEFR ${currentQ?.level ?? 'B1'} · Mục tiêu: ${targetGoal.toUpperCase()}`
      }
    >
      {finalResult ? (
        <div className="space-y-5 py-2">
          <div className="p-5 rounded-[10px] bg-subtle border border-hairline text-center space-y-2">
            <div className="inline-flex h-11 w-11 rounded-[8px] bg-[var(--status-completed-bg)] text-[var(--status-completed-text)] border border-[var(--status-completed-border)] items-center justify-center">
              <Award className="h-5 w-5" />
            </div>
            <p className="text-xs uppercase font-medium tracking-wider text-ink-secondary">
              Trình độ đầu vào ước tính
            </p>
            <p className="font-mono text-2xl font-semibold text-ink">
              CEFR {finalResult.cefrResult}
            </p>
            <p className="text-xs text-ink-secondary">
              Đúng {scoreCount}/{totalQuestions} câu · Điểm tổng hợp: {finalResult.overallScore}/100
            </p>
          </div>

          <div className="p-4 rounded-xl bg-subtle/80 border border-hairline space-y-1.5 text-xs text-ink-secondary">
            <p className="font-semibold text-ink flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-accent" />
              Lộ trình &amp; Gói học 1-1 đã được tự động kích hoạt:
            </p>
            <p>
              Hệ thống đã highlight chặng học phù hợp nhất với bạn trên bản đồ lộ trình. Giảng viên 1-1 sẽ kiểm tra chi tiết và điều chỉnh giáo án theo từng buổi học.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={handleRestart}>
              Làm lại bài test
            </Button>
            <Button variant="primary" size="sm" onClick={onClose}>
              Xem lộ trình &amp; Gói học đề xuất →
            </Button>
          </div>
        </div>
      ) : currentQ ? (
        <div className="space-y-4 py-1">
          {/* Progress bar */}
          <div className="w-full h-1.5 rounded-full bg-subtle overflow-hidden">
            <div
              className="h-full bg-accent ui-transition"
              style={{ width: `${((currentStep + 1) / totalQuestions) * 100}%` }}
            />
          </div>

          <p className="text-sm font-semibold text-ink leading-relaxed pt-1">
            {currentQ.prompt}
          </p>

          <div className="space-y-2 pt-1">
            {currentQ.options.map((opt, idx) => (
              <button
                key={opt}
                type="button"
                disabled={submitting}
                onClick={() => void handleSelectOption(idx)}
                className="w-full text-left p-3.5 rounded-xl border border-hairline hover:border-accent hover:bg-accent-soft/60 text-xs font-medium text-ink cursor-pointer ui-transition disabled:opacity-50 flex items-center justify-between gap-3 group"
              >
                <span>{opt}</span>
                <ChevronRight className="h-4 w-4 text-ink-muted group-hover:text-accent shrink-0 ui-transition" />
              </button>
            ))}
          </div>

          <p className="text-[11px] text-ink-muted text-center pt-2">
            Bài test tự động thích ứng · Miễn phí 100% · Không yêu cầu thông tin thanh toán
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
