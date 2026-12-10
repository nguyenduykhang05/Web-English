import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Mail } from 'lucide-react';
import { apiJson, getAccessToken } from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/Button';
import { ErrorNotice, LoadingSkeleton } from '@/components/ui/States';
import { WorkspaceEmpty, WorkspaceHeading } from '@/components/ui/Workspace';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  referenceType?: string;
  referenceId?: string;
  readAt?: string;
  emailSent?: boolean;
}

function notificationTarget(type?: string): string {
  const lower = (type ?? '').toLowerCase();
  if (/payment|invoice|enrollment/.test(lower)) return '/student/billing';
  if (/session|booking|lesson/.test(lower)) return '/student/booking';
  if (/report|review/.test(lower)) return '/student/progress';
  if (/assessment|placement|level/.test(lower)) return '/student/path?tab=assessment';
  return '/student/path';
}

export default function StudentNotificationsPage() {
  const { pushToast } = useUIStore();
  const hasToken = Boolean(getAccessToken());

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(hasToken);
  const [error, setError] = useState('');
  const [busyAll, setBusyAll] = useState(false);

  const load = useCallback(async () => {
    if (!getAccessToken()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const res = await apiJson<{
      unreadCount: number;
      items: (Omit<NotificationItem, 'id'> & { id?: string; _id?: string })[];
    }>('/api/v1/notifications?limit=50');
    setLoading(false);
    if (!res.ok) {
      setError(res.message || 'Chưa tải được thông báo.');
      return;
    }
    setError('');
    setUnreadCount(res.data.unreadCount);
    setItems(
      res.data.items.map((item) => ({
        ...item,
        id: item.id ?? item._id ?? '',
      })),
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    if (!id) return;
    setItems((prev) =>
      prev.map((item) =>
        item.id === id && !item.readAt ? { ...item, readAt: new Date().toISOString() } : item,
      ),
    );
    setUnreadCount((c) => Math.max(0, c - 1));
    await apiJson(`/api/v1/notifications/${id}/read`, { method: 'POST' });
  };

  const markAllRead = async () => {
    setBusyAll(true);
    const res = await apiJson('/api/v1/notifications/read-all', { method: 'POST' });
    setBusyAll(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Chưa đánh dấu được thông báo' });
      return;
    }
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((item) => ({ ...item, readAt: item.readAt ?? nowIso })));
    setUnreadCount(0);
  };

  const visibleItems = useMemo(
    () => (filter === 'unread' ? items.filter((item) => !item.readAt) : items),
    [items, filter],
  );

  return (
    <div className="workspace-stack">
      <WorkspaceHeading
        title="Thông báo"
        description="Nhắc lịch học, nhận xét sau từng buổi 1-1 và cập nhật lộ trình hoặc học phí."
        action={
          unreadCount > 0 && (
            <Button variant="secondary" size="sm" disabled={busyAll} onClick={() => void markAllRead()}>
              <CheckCheck size={14} aria-hidden="true" />
              <span>Đánh dấu tất cả đã đọc ({unreadCount})</span>
            </Button>
          )
        }
      />

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      <div className="ws-subtabs" role="tablist" aria-label="Lọc thông báo">
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          onClick={() => setFilter('all')}
        >
          Tất cả ({items.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'unread'}
          onClick={() => setFilter('unread')}
        >
          Chưa đọc ({unreadCount})
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : visibleItems.length === 0 ? (
        <WorkspaceEmpty
          title={filter === 'unread' ? 'Không còn thông báo chưa đọc' : 'Chưa có thông báo mới'}
          icon={Bell}
        >
          Nhắc lịch học và kết quả nhận xét sau từng buổi 1-1 sẽ hiển thị tại đây.
        </WorkspaceEmpty>
      ) : (
        <div className="scp-panel">
          <div className="scp-list-rows">
            {visibleItems.map((item) => {
              const unread = !item.readAt;
              return (
                <div key={item.id} className="scp-list-row">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {unread && (
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ background: 'var(--primary)' }}
                          aria-label="Chưa đọc"
                        />
                      )}
                      <strong className="text-sm font-semibold text-ink">{item.title}</strong>
                      {item.emailSent && (
                        <span
                          className="inline-flex items-center gap-1 text-xs text-ink-muted"
                          title="Đã gửi bản sao qua Email"
                        >
                          <Mail size={12} aria-hidden="true" />
                          Đã gửi Email
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-secondary">{item.body}</p>
                  </div>

                  <Link
                    to={notificationTarget(item.referenceType || item.type)}
                    className="booking-inline-link"
                    onClick={() => {
                      if (unread) void markRead(item.id);
                    }}
                  >
                    Xem chi tiết →
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
