import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureAdminSession, ensureSessionAccessToken, getStoredAuthUser, setAccessToken, setStoredAuthUser } from './apiClient';

function storage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); } };
}

afterEach(() => vi.unstubAllGlobals());

describe('Authentication never switches users through demo credentials', () => {
  it('returns unauthenticated after refresh failure without trying a demo login', async () => {
    vi.stubGlobal('window', { localStorage: storage(), sessionStorage: storage() });
    const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }));
    vi.stubGlobal('fetch', fetch);
    expect(await ensureAdminSession()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/auth/refresh');
  });

  it('keeps the student identity when an admin session is requested', async () => {
    vi.stubGlobal('window', { localStorage: storage(), sessionStorage: storage() });
    setAccessToken('student-token');
    setStoredAuthUser({ id: 'student-id', role: 'student' });
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: {
      accessToken: 'refreshed-student', user: { id: 'student-id', role: 'student' },
    } }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    expect(await ensureSessionAccessToken('admin')).toBeNull();
    expect(getStoredAuthUser()?.id).toBe('student-id');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.some(([url]) => String(url).includes('/login'))).toBe(false);
  });
});
