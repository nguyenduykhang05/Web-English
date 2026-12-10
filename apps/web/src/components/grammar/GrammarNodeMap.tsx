import { CheckCircle2, Crown, Lock, Play, Star } from 'lucide-react';
import type { GrammarLevelSummaryDto, GrammarNodeSummaryDto } from '@/lib/grammarApi';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/utils';

interface GrammarNodeMapProps {
  levelData: GrammarLevelSummaryDto;
  onSelectNode: (node: GrammarNodeSummaryDto) => void;
}

const STEP_OFFSETS = ['offset-center', 'offset-left', 'offset-center', 'offset-right', 'offset-center', 'offset-left'] as const;

export function GrammarNodeMap({ levelData, onSelectNode }: GrammarNodeMapProps) {
  return (
    <section className="grammar-map-stage" aria-label={`Bản đồ nút cấp độ ${levelData.level}`}>
      <div className="grammar-map-track">
        {levelData.nodes.map((node, index) => {
          const offsetClass = STEP_OFFSETS[index % STEP_OFFSETS.length];
          const isLocked = node.status === 'locked';
          const isCompleted = node.status === 'completed' || node.status === 'mastered';

          return (
            <div key={node.slug} className="contents">
              <div className={cn('grammar-node-step', offsetClass)}>
                <button
                  type="button"
                  onClick={() => onSelectNode(node)}
                  aria-label={`${node.titleVi} - ${
                    isLocked ? 'Đang khóa' : `${node.starsEarned}/3 sao`
                  }`}
                  className={cn('grammar-node-orb', `status-${node.status}`)}
                >
                  {isLocked ? (
                    <Lock size={22} />
                  ) : node.status === 'mastered' ? (
                    <Crown size={24} />
                  ) : node.status === 'completed' ? (
                    <CheckCircle2 size={24} />
                  ) : (
                    <Play size={22} />
                  )}
                  <span className="text-[11px] font-extrabold leading-none">
                    #{node.order}
                  </span>
                </button>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectNode(node)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectNode(node);
                    }
                  }}
                  className={cn(
                    'grammar-node-card',
                    node.isCurrentRecommended && 'is-recommended',
                    isLocked && 'is-locked',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-accent">
                      {node.shortTag}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {node.isCurrentRecommended && (
                        <Badge tone="confirmed">Nút tiếp theo</Badge>
                      )}
                      {node.status === 'mastered' && (
                        <Badge tone="completed">Thành thạo</Badge>
                      )}
                      <span
                        className="grammar-stars-row"
                        aria-label={`${node.starsEarned} trên 3 sao`}
                      >
                        {[1, 2, 3].map((star) => (
                          <Star
                            key={star}
                            size={14}
                            className={
                              star <= node.starsEarned
                                ? 'grammar-star-filled'
                                : 'grammar-star-empty'
                            }
                          />
                        ))}
                      </span>
                    </div>
                  </div>

                  <h3 className="text-sm sm:text-base font-extrabold text-ink">
                    {node.titleVi}
                  </h3>
                  <p className="text-xs text-ink-secondary mt-0.5 line-clamp-2">
                    {isLocked && node.lockReason ? node.lockReason : node.summaryVi}
                  </p>
                </div>
              </div>

              {index < levelData.nodes.length - 1 && (
                <div
                  aria-hidden="true"
                  className={cn('grammar-connector', isCompleted && 'is-done')}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
