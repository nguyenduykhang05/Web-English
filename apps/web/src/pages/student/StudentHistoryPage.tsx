import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  CheckCircle2,
  Eye,
  Flame,
  History,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  fetchGrammarHistory,
  type GrammarHistoryResponseDto,
} from '@/lib/grammarApi';
import { WorkspaceEmpty, WorkspaceHeading, WorkspaceMetric } from '@/components/ui/Workspace';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { cn } from '@/lib/utils';

type HistoryFilter = 'all' | 'practice' | 'skip_exam' | 'abandoned';
type HistorySort = 'newest' | 'oldest' | 'highest' | 'lowest';

export default function StudentHistoryPage({
  embedded = false,
}: { embedded?: boolean } = {}) {
  const [data, setData] = useState<GrammarHistoryResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [minScore, setMinScore] = useState('');
  const [maxScore, setMaxScore] = useState('');
  const [sortBy, setSortBy] = useState<HistorySort>('newest');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchGrammarHistory();
    setLoading(false);
    if (!res.ok) {
      setError(res.message || 'Không tải được lịch sử luyện tập');
      return;
    }
    setError('');
    setData(res.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const clearFilters = () => {
    setFromDate('');
    setToDate('');
    setMinScore('');
    setMaxScore('');
    setSortBy('newest');
    setFilter('all');
    setQuery('');
  };

  const hasActiveFilters =
    Boolean(fromDate || toDate || minScore || maxScore || query.trim()) ||
    filter !== 'all' ||
    sortBy !== 'newest';

  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    const q = query.trim().toLowerCase();
    const min = minScore !== '' ? Number(minScore) : null;
    const max = maxScore !== '' ? Number(maxScore) : null;
    const fromMs = fromDate ? Date.parse(`${fromDate}T00:00:00`) : null;
    const toMs = toDate ? Date.parse(`${toDate}T23:59:59`) : null;

    const list = items.filter((item) => {
      if (filter === 'practice' && item.kind !== 'practice') return false;
      if (filter === 'skip_exam' && item.kind !== 'skip_exam') return false;
      if (filter === 'abandoned' && item.status !== 'abandoned') return false;
      if (min !== null && Number.isFinite(min) && item.scorePercent < min) return false;
      if (max !== null && Number.isFinite(max) && item.scorePercent > max) return false;
      const createdMs = Date.parse(item.createdAt);
      if (fromMs !== null && Number.isFinite(fromMs) && createdMs < fromMs) return false;
      if (toMs !== null && Number.isFinite(toMs) && createdMs > toMs) return false;
      if (q && !item.title.toLowerCase().includes(q) && !item.tierLabel.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') return a.createdAt.localeCompare(b.createdAt);
      if (sortBy === 'highest') return b.scorePercent - a.scorePercent;
      if (sortBy === 'lowest') return a.scorePercent - b.scorePercent;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [data, fromDate, toDate, minScore, maxScore, filter, query, sortBy]);

  return (
    <div className="workspace-stack">
      {!embedded && (
        <WorkspaceHeading
          title="Lịch sử luyện tập"
          description="Xem và phân tích các lượt luyện tập trước đây để theo dõi tiến trình học của bạn theo thời gian."
          action={
            <Link to="/student/vocab?tab=grammar" className="booking-inline-link">
              Mở ôn tập ngữ pháp →
            </Link>
          }
        />
      )}

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      {loading && !data ? (
        <LoadingSkeleton rows={4} />
      ) : (
        data && (
          <>
            {/* Filter surface mirroring clean structured filter bar */}
            <section className="scp-filter-box" aria-label="Bộ lọc lịch sử luyện tập">
              <div className="scp-filter-grid">
                <label className="scp-field">
                  <span className="scp-field-label">Từ ngày</span>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="scp-input"
                  />
                </label>
                <label className="scp-field">
                  <span className="scp-field-label">Đến ngày</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="scp-input"
                  />
                </label>
                <label className="scp-field">
                  <span className="scp-field-label">Điểm tối thiểu</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={minScore}
                    onChange={(e) => setMinScore(e.target.value)}
                    placeholder="0"
                    className="scp-input"
                  />
                </label>
                <label className="scp-field">
                  <span className="scp-field-label">Điểm tối đa</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={maxScore}
                    onChange={(e) => setMaxScore(e.target.value)}
                    placeholder="100"
                    className="scp-input"
                  />
                </label>
              </div>

              <div className="scp-filter-actions-row">
                <div className="scp-filter-controls">
                  <label className="scp-field w-44">
                    <span className="scp-field-label">Sắp xếp theo</span>
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as HistorySort)}
                      className="scp-select"
                    >
                      <option value="newest">Mới nhất trước</option>
                      <option value="oldest">Cũ nhất trước</option>
                      <option value="highest">Điểm cao nhất</option>
                      <option value="lowest">Điểm thấp nhất</option>
                    </select>
                  </label>

                  <label className="scp-field w-44">
                    <span className="scp-field-label">Loại bài</span>
                    <select
                      value={filter}
                      onChange={(e) => setFilter(e.target.value as HistoryFilter)}
                      className="scp-select"
                    >
                      <option value="all">Tất cả lượt làm</option>
                      <option value="practice">Ngữ pháp</option>
                      <option value="skip_exam">Thi vượt cấp</option>
                      <option value="abandoned">Ngắt giữa chừng</option>
                    </select>
                  </label>

                  <label className="scp-field flex-1 min-w-[180px]">
                    <span className="scp-field-label">Tìm bài luyện tập</span>
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Nhập tên bài hoặc cấp độ…"
                      className="scp-input"
                    />
                  </label>
                </div>

                {hasActiveFilters && (
                  <Button variant="secondary" size="sm" onClick={clearFilters}>
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>Xóa bộ lọc</span>
                  </Button>
                )}
              </div>
            </section>

            {/* Summary metrics + Linear session list inside a unified panel */}
            <div className="scp-panel">
              <div className="scp-section">
                <div className="workspace-metrics desk-facts" aria-label="Thống kê lịch sử làm bài">
                  <WorkspaceMetric
                    label="Tổng lượt luyện tập"
                    value={data.summary.totalAttempts}
                    icon={History}
                  />
                  <WorkspaceMetric
                    label="Điểm trung bình"
                    value={`${data.summary.avgScorePercent}%`}
                    icon={Sparkles}
                  />
                  <WorkspaceMetric
                    label="Lượt đạt chuẩn"
                    value={data.summary.passedCount}
                    icon={Award}
                  />
                  <WorkspaceMetric
                    label="Chuỗi ngày học"
                    value={`${data.summary.currentStreakDays} ngày`}
                    icon={Flame}
                  />
                </div>
              </div>

              {!filteredItems.length ? (
                <div className="scp-section">
                  <WorkspaceEmpty
                    title="Chưa có lịch sử phù hợp"
                    to="/student/vocab?tab=grammar"
                    action="Bắt đầu luyện ngữ pháp"
                  >
                    Khi bạn hoàn thành hoặc tạm thoát một lượt luyện tập, kết quả chi tiết từng câu
                    sẽ được lưu tại đây.
                  </WorkspaceEmpty>
                </div>
              ) : (
                <div className="scp-list-rows">
                  {filteredItems.map((item) => {
                    const isOpen = expandedId === item.id;
                    return (
                      <div key={item.id} className="scp-list-row flex-col items-stretch">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="text-sm font-semibold text-ink">
                                {item.title}
                              </strong>
                              <Badge tone="neutral">{item.tierLabel}</Badge>
                              {item.status === 'abandoned' && (
                                <Badge tone="alert">
                                  {item.abandonReason === 'strict_mistake'
                                    ? 'Sai ở chế độ Khó'
                                    : 'Bị ngắt giữa chừng'}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-ink-secondary">
                              {item.correctCount}/{item.totalCount} câu đúng · +{item.xpEarned} XP ·{' '}
                              {new Date(item.createdAt).toLocaleString('vi-VN')}
                            </p>
                          </div>

                          <div className="flex items-center gap-4">
                            <div className="text-right">
                              <div
                                className={cn(
                                  'scp-score-num',
                                  item.passed ? 'is-pass' : 'is-low',
                                )}
                              >
                                {item.scorePercent}%
                              </div>
                              <div className="text-[11px] text-ink-muted">Điểm tổng thể</div>
                            </div>

                            <Button
                              variant={isOpen ? 'secondary' : 'primary'}
                              size="sm"
                              onClick={() => setExpandedId(isOpen ? null : item.id)}
                            >
                              <Eye size={14} aria-hidden="true" />
                              <span>{isOpen ? 'Thu gọn' : 'Xem kết quả'}</span>
                            </Button>
                          </div>
                        </div>

                        {isOpen && (
                          <div className="pt-3 mt-1 border-t border-hairline space-y-2">
                            {item.details.length === 0 ? (
                              <p className="text-xs text-ink-muted">
                                Lượt này thoát trước khi hoàn thành đủ câu nên chưa lưu bảng đáp án đầy đủ.
                              </p>
                            ) : (
                              item.details.map((d, idx) => (
                                <div
                                  key={`${item.id}-${d.questionId}-${idx}`}
                                  className="p-2.5 rounded-lg border border-hairline bg-subtle text-xs space-y-1"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <strong className="text-ink">
                                      Câu {idx + 1}: {d.prompt}
                                    </strong>
                                    {d.isCorrect ? (
                                      <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                                    ) : (
                                      <XCircle size={14} className="text-red-500 shrink-0" />
                                    )}
                                  </div>
                                  <p>
                                    Bạn chọn:{' '}
                                    <strong
                                      lang="en"
                                      className={d.isCorrect ? 'text-emerald-700' : 'text-red-600'}
                                    >
                                      {d.userAnswer || '(Trống)'}
                                    </strong>
                                    {!d.isCorrect && (
                                      <>
                                        {' '}
                                        · Đáp án đúng:{' '}
                                        <strong lang="en" className="text-emerald-700">
                                          {d.correctAnswer}
                                        </strong>
                                      </>
                                    )}
                                  </p>
                                  {d.explanationVi && (
                                    <p className="text-ink-secondary">{d.explanationVi}</p>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )
      )}
    </div>
  );
}
