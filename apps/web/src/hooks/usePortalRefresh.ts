import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { ensureSessionAccessToken } from '@/lib/apiClient';

const PORTAL_EVENTS = [
  'classroom:session:updated',
  'notification:new',
  'teachers:availability-updated',
  'placement:graded',
];

/** Keep each role's own API view current after the same lifecycle events. */
export function usePortalRefresh(load: () => Promise<void>) {
  useEffect(() => {
    let active = true;
    let socket: Socket | undefined;
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (!active || document.hidden) return;
      clearTimeout(scheduled);
      scheduled = setTimeout(() => {
        if (active) void load();
      }, 150);
    };
    void load();
    void ensureSessionAccessToken().then((token) => {
      if (!active || !token) return;
      socket = io('/', { auth: { token } });
      PORTAL_EVENTS.forEach((event) => socket?.on(event, refresh));
      socket.on('connect', refresh);
    });
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, 60_000);
    return () => {
      active = false;
      clearTimeout(scheduled);
      window.clearInterval(interval);
      socket?.disconnect();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);
}
