import { describe, expect, it } from 'vitest';
import { calendarWeekWindow, calendarWindow } from './calendarWindow';

describe('Dashboard calendar windows', () => {
  it('uses the viewer calendar day rather than the UTC date', () => {
    expect(calendarWindow('Asia/Ho_Chi_Minh', 1, new Date('2026-11-19T20:00:00Z'))).toEqual({
      from: '2026-11-19T17:00:00.000Z',
      to: '2026-11-20T16:59:59.999Z',
    });
  });
  it('handles a 23-hour day across daylight saving time', () => {
    expect(calendarWindow('America/New_York', 1, new Date('2026-03-08T15:00:00Z'))).toEqual({
      from: '2026-03-08T05:00:00.000Z',
      to: '2026-03-09T03:59:59.999Z',
    });
  });
  it('handles a 25-hour day across daylight saving time', () => {
    expect(calendarWindow('America/New_York', 1, new Date('2026-11-01T15:00:00Z'))).toEqual({
      from: '2026-11-01T04:00:00.000Z',
      to: '2026-11-02T04:59:59.999Z',
    });
  });
  it('uses a Monday-to-Sunday local week for teaching quality', () => {
    expect(calendarWeekWindow('Asia/Ho_Chi_Minh', new Date('2026-11-19T12:00:00Z'))).toEqual({
      from: '2026-11-15T17:00:00.000Z',
      to: '2026-11-22T16:59:59.999Z',
    });
  });
});
