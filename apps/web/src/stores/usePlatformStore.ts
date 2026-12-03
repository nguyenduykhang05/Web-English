import { create } from 'zustand';
import type {
  AuditLogItem,
  CoursePackage,
  HomeworkItem,
  InvoiceRecord,
  LearningMilestone,
  LedgerEntry,
  MistakeVocabEntry,
  NotificationItem,
  QualityAlert,
  SessionRecord,
  SkillRatings,
  SystemSettings,
  TeacherProfile,
} from '@/types/domain';

interface PlatformState {
  ledger: LedgerEntry[];
  sessions: SessionRecord[];
  milestones: LearningMilestone[];
  homework: HomeworkItem[];
  invoices: InvoiceRecord[];
  alerts: QualityAlert[];
  settings: SystemSettings;
  auditLogs: AuditLogItem[];
  mistakesVocab: MistakeVocabEntry[];
  notifications: NotificationItem[];
  sharedNotes: string;
  skills: SkillRatings;

  bookSlot: (teacher: TeacherProfile, slotId: string, recurringWeekly: boolean) => boolean;
  cancelSession: (sessionId: string, refundToLedger: boolean) => void;
  rescheduleSession: (sessionId: string, newDateLabel: string, newTimeRange: string) => void;
  submitHomework: (homeworkId: string, note: string) => void;
  addHomework: (item: Omit<HomeworkItem, 'id' | 'status' | 'dueLabel'>) => void;
  addProposedMilestone: (ms: Omit<LearningMilestone, 'id'>) => void;
  decideProposedMilestone: (
    milestoneId: string,
    decision: 'accepted' | 'rejected',
    actorName: string,
  ) => void;
  submitSessionReport: (sessionId: string, summary: string) => void;
  createPackageInvoice: (pkg: CoursePackage, couponCode?: string) => InvoiceRecord;
  markTransferSent: (invoiceId: string) => void;
  confirmInvoicePayment: (invoiceId: string, adminName: string) => void;
  advanceAlertStatus: (alertId: string) => void;
  updateSettings: (next: SystemSettings, adminName: string) => void;
  updateSharedNotes: (notes: string) => void;
  addMistakeVocab: (entry: Omit<MistakeVocabEntry, 'id'>) => void;
  markAllNotificationsRead: () => void;
}

const serverRequired = (): never => {
  throw new Error('Thao tác cần được máy chủ xác nhận. Vui lòng tải lại và thử lại.');
};
export const usePlatformStore = create<PlatformState>((set) => ({
  ledger: [],
  sessions: [],
  milestones: [],
  homework: [],
  invoices: [],
  alerts: [],
  auditLogs: [],
  mistakesVocab: [],
  notifications: [],
  settings: {
    cancelFreeHours: 12,
    rescheduleFreeHours: 12,
    teacherLateMinutes: 5,
    reportDueHours: 24,
    maxTrialPerEmail: 1,
    defaultTimezone: 'Asia/Ho_Chi_Minh',
  },
  sharedNotes: '',
  skills: {
    listening: 0,
    speaking: 0,
    reading: 0,
    writing: 0,
    vocabulary: 0,
    grammar: 0,
    pronunciation: 0,
  },
  bookSlot: () => false,
  cancelSession: serverRequired,
  rescheduleSession: serverRequired,
  submitHomework: serverRequired,
  addHomework: serverRequired,
  addProposedMilestone: serverRequired,
  decideProposedMilestone: serverRequired,
  submitSessionReport: serverRequired,
  createPackageInvoice: serverRequired,
  markTransferSent: serverRequired,
  confirmInvoicePayment: serverRequired,
  advanceAlertStatus: serverRequired,
  updateSettings: serverRequired,
  updateSharedNotes: (sharedNotes) => set({ sharedNotes }),
  addMistakeVocab: (entry) =>
    set((state) => ({
      mistakesVocab: [...state.mistakesVocab, { ...entry, id: crypto.randomUUID() }],
    })),
  markAllNotificationsRead: () =>
    set((state) => ({
      notifications: state.notifications.map((item) => ({ ...item, unread: false })),
    })),
}));
