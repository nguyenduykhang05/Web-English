import { describe, expect, it } from 'vitest';
import { sessionOccursOnDate } from './sessionPresentation';

describe('Calendar session overlap', () => {
  it('shows a class crossing local midnight on both calendar days', () => {
    const session = { startAt: '2026-12-10T16:30:00Z', endAt: '2026-12-10T17:30:00Z' };
    expect(sessionOccursOnDate(session, '2026-12-10', 'Asia/Ho_Chi_Minh')).toBe(true);
    expect(sessionOccursOnDate(session, '2026-12-11', 'Asia/Ho_Chi_Minh')).toBe(true);
    expect(sessionOccursOnDate(session, '2026-12-12', 'Asia/Ho_Chi_Minh')).toBe(false);
  });

  it('excludes the following day when a class ends exactly at midnight', () => {
    const session = { startAt: '2026-12-10T16:00:00Z', endAt: '2026-12-10T17:00:00Z' };
    expect(sessionOccursOnDate(session, '2026-12-10', 'Asia/Ho_Chi_Minh')).toBe(true);
    expect(sessionOccursOnDate(session, '2026-12-11', 'Asia/Ho_Chi_Minh')).toBe(false);
  });

  it('keeps the local date correct across a daylight saving transition', () => {
    const session = { startAt: '2026-03-08T04:30:00Z', endAt: '2026-03-08T07:30:00Z' };
    expect(sessionOccursOnDate(session, '2026-03-07', 'America/New_York')).toBe(true);
    expect(sessionOccursOnDate(session, '2026-03-08', 'America/New_York')).toBe(true);
    expect(sessionOccursOnDate(session, '2026-03-09', 'America/New_York')).toBe(false);
  });

  it('ignores invalid or empty time ranges', () => {
    expect(sessionOccursOnDate({ startAt: 'invalid', endAt: 'invalid' }, '2026-12-11', 'UTC')).toBe(
      false,
    );
    const midnight = '2026-12-11T00:00:00Z';
    expect(sessionOccursOnDate({ startAt: midnight, endAt: midnight }, '2026-12-11', 'UTC')).toBe(
      false,
    );
  });
});
