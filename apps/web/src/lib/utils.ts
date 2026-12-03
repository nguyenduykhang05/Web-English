import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { LedgerEntry, SkillKey } from '@/types/domain';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatVND(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Single source of truth: derive remaining session balance directly from sessionLedger.
 */
export function computeLedgerBalance(entries: LedgerEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.delta, 0);
}

export function getInitials(name: string, fallback = 'WE'): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  return parts.slice(-2).map((p) => p[0]?.toUpperCase() ?? '').join('') || fallback;
}

export function formatLocalDateTime(
  iso: string,
  timeZone = 'Asia/Ho_Chi_Minh',
  displayLocale?: string,
): { dateLabel: string; timeLabel: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { dateLabel: iso.slice(0, 10), timeLabel: iso.slice(11, 16) };
  }
  try {
    const dateLabel = new Intl.DateTimeFormat(displayLocale ?? 'en-CA', {
      timeZone,
      weekday: displayLocale ? 'long' : undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
    const timeLabel = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
    return { dateLabel, timeLabel };
  } catch {
    return { dateLabel: iso.slice(0, 10), timeLabel: iso.slice(11, 16) };
  }
}

export const SKILL_LABELS: Record<SkillKey, { vi: string; en: string }> = {
  listening: { vi: 'Nghe (Listening)', en: 'Listening' },
  speaking: { vi: 'Nói (Speaking)', en: 'Speaking' },
  reading: { vi: 'Đọc (Reading)', en: 'Reading' },
  writing: { vi: 'Viết (Writing)', en: 'Writing' },
  vocabulary: { vi: 'Từ vựng', en: 'Vocabulary' },
  grammar: { vi: 'Ngữ pháp', en: 'Grammar' },
  pronunciation: { vi: 'Phát âm', en: 'Pronunciation' },
};
