import { describe, expect, it } from 'vitest';
import { computeLedgerBalance, formatLocalDateTime, formatVND, getInitials } from './utils';
import { usePlatformStore } from '@/stores/usePlatformStore';
import type { LedgerEntry } from '@/types/domain';
describe('Server authority and empty learner state', () => {
  it('computes balance from ledger entries rather than a preset balance', () => {
    const entries = [{ delta: 12 }, { delta: -1 }, { delta: -1 }] as LedgerEntry[];
    expect(computeLedgerBalance(entries)).toBe(10);
    expect(computeLedgerBalance([])).toBe(0);
    expect(formatVND(3480000)).toContain('3.480.000');
  });
  it('does not fabricate a payment, academic result, or learning progress in browser state', () => {
    const state = usePlatformStore.getState();
    expect(state.ledger).toEqual([]);
    expect(state.sessions).toEqual([]);
    expect(state.milestones).toEqual([]);
    expect(state.invoices).toEqual([]);
    expect(state.notifications).toEqual([]);
    expect(state.sharedNotes).toBe('');
    expect(() => state.confirmInvoicePayment('unknown-invoice', 'Admin')).toThrow();
    expect(() => state.decideProposedMilestone('unknown-stage', 'accepted', 'Teacher')).toThrow();
    expect(() => state.submitSessionReport('unknown-session', 'A report')).toThrow();
    expect(usePlatformStore.getState().ledger).toEqual([]);
    expect(usePlatformStore.getState().milestones).toEqual([]);
  });
  it('converts session dates to the actual user timezone', () => {
    expect(formatLocalDateTime('2026-11-16T12:30:00.000Z', 'Asia/Ho_Chi_Minh').timeLabel).toBe(
      '19:30',
    );
    expect(formatLocalDateTime('2026-11-16T12:30:00.000Z', 'America/New_York').timeLabel).toBe(
      '07:30',
    );
    expect(getInitials('Nguyễn Minh Anh')).toBe('MA');
  });
});
