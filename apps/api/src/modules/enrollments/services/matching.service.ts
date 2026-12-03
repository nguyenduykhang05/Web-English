import type { PreferredSlot } from '@webenglish/shared';
import { AppError } from '../../../middleware/errorHandler.js';
import { getBookingPolicies } from '../../settings/services/policy.service.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { User } from '../../users/models/user.model.js';
import {
  getTeacherOccupancyMap,
  releaseExpiredEnrollmentHolds,
  type TeacherOccupancyStatus,
} from './exclusivity.helper.js';

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function slotsOverlap(a: PreferredSlot, b: PreferredSlot): boolean {
  if (a.dayOfWeek !== b.dayOfWeek) return false;
  const aStart = timeToMinutes(a.startTime);
  const aEnd = timeToMinutes(a.endTime);
  const bStart = timeToMinutes(b.startTime);
  const bEnd = timeToMinutes(b.endTime);
  return Math.min(aEnd, bEnd) - Math.max(aStart, bStart) >= 30;
}

export interface MatchedTeacherResult {
  teacherUserId: string;
  fullName: string;
  timezone: string;
  ratingAvg: number;
  specialties: string[];
  cefrLevels: string[];
  maxStudents: number;
  activeStudentsCount: number;
  isAvailableForPairing: boolean;
  isPairedWithViewer: boolean;
  occupancyStatus: TeacherOccupancyStatus;
  score: number;
  breakdown: {
    specialty: number;
    cefr: number;
    schedule: number;
    rating: number;
    loadBalance: number;
  };
  reasons: string[];
}

/**
 * M5 Teacher Matching Algorithm (SPEC.md A5 M5):
 * Weights: Specialty 35% + CEFR 15% + Availability Overlap 25% + Rating 15% + Load Balance 10%.
 * Returns Top 5 teachers with breakdown & human-readable reasons.
 */
export async function matchTeachersForStudent(
  studentUserId: string,
): Promise<MatchedTeacherResult[]> {
  await releaseExpiredEnrollmentHolds();

  let student = await StudentProfile.findOne({ userId: studentUserId }).lean();
  if (!student) {
    const user = await User.findOne({ _id: studentUserId, role: 'student' }).select('_id').lean();
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'Student profile not found');
    }
    student = await StudentProfile.findOneAndUpdate(
      { userId: studentUserId },
      { $setOnInsert: { userId: studentUserId, lifecycleStatus: 'lead', preferredSlots: [], weaknesses: [], favoriteTopics: [] } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();
    if (!student) {
      throw new AppError(404, 'NOT_FOUND', 'Student profile not found');
    }
  }

  if (!student.currentCefr || !student.goal?.goalType) return [];
  const [activeTeachers, policies] = await Promise.all([
    User.find({ role: 'teacher', status: 'active' }).select('fullName').lean(),
    getBookingPolicies(),
  ]);
  const teacherIds = activeTeachers.map((t) => t._id);
  const nameMap = new Map(activeTeachers.map((t) => [String(t._id), t.fullName]));

  const profiles = await TeacherProfile.find({ userId: { $in: teacherIds },
    $or: [{ reviewStatus: 'approved' }, { reviewStatus: { $exists: false } }],
  }).lean();
  const profileIds = profiles.map((p) => String(p.userId));
  const profileMaxMap = new Map(profiles.map((p) => [String(p.userId), p.maxStudents]));
  const occupancyMap = await getTeacherOccupancyMap({
    teacherIds: profileIds,
    viewerStudentId: studentUserId,
    defaultMaxStudents: policies.defaultMaxStudentsPerTeacher,
    profileMaxMap,
  });

  const goalType = student.goal?.goalType;

  const ranked = profiles
    .filter((p) => occupancyMap.get(String(p.userId))?.isAvailableForPairing ?? true)
    .map((p) => {
      const uid = String(p.userId);
      const occ = occupancyMap.get(uid);
      const reasons: string[] = [];

      // 1. Specialty (35%)
      const specialtyMatch =
        goalType && p.specialties.includes(goalType) ? 35 : p.specialties.length > 0 ? 12 : 0;
      if (specialtyMatch === 35 && goalType) {
        reasons.push(`Đúng chuyên môn ${goalType.toUpperCase()}`);
      }

      // 2. CEFR (15%)
      const cefrMatch = student.currentCefr && p.cefrLevels.includes(student.currentCefr) ? 15 : 5;
      if (cefrMatch === 15 && student.currentCefr) {
        reasons.push(`Kinh nghiệm dạy trình độ CEFR ${student.currentCefr}`);
      }

      // 3. Schedule overlap (25%)
      let scheduleScore = 15;
      const preferredSlots = student.preferredSlots ?? [];
      if (preferredSlots.length > 0) {
        let overlapCount = 0;
        for (const sSlot of preferredSlots) {
          if (p.weeklyAvailability.some((tSlot) => slotsOverlap(sSlot, tSlot))) {
            overlapCount += 1;
          }
        }
        scheduleScore = Math.round((overlapCount / preferredSlots.length) * 25);
        if (overlapCount > 0) {
          reasons.push(`Trùng ${overlapCount} khung giờ học ưu tiên`);
        }
      }

      // 4. Rating (15%)
      const ratingScore = Math.round((Math.min(5, Math.max(0, p.ratingAvg)) / 5) * 15);

      // 5. Load balance (10%)
      const maxStudents = occ?.maxStudents ?? p.maxStudents;
      const currentStudents = occ?.activeStudentsCount ?? 0;
      const capacityRatio = Math.max(0, (maxStudents - currentStudents) / Math.max(1, maxStudents));
      const loadScore = Math.round(capacityRatio * 10);
      if (occ?.isPairedWithViewer) {
        reasons.push('Giảng viên 1-1 đang đồng hành cùng bạn');
      } else if (capacityRatio >= 0.5) {
        reasons.push('Đang trống lịch để nhận kèm 1-1');
      }

      const total = specialtyMatch + cefrMatch + scheduleScore + ratingScore + loadScore;
      return {
        teacherUserId: uid,
        fullName: nameMap.get(uid) ?? '',
        timezone: p.timezone,
        ratingAvg: p.ratingAvg,
        specialties: p.specialties,
        cefrLevels: p.cefrLevels,
        maxStudents,
        activeStudentsCount: currentStudents,
        isAvailableForPairing: occ?.isAvailableForPairing ?? true,
        isPairedWithViewer: occ?.isPairedWithViewer ?? false,
        occupancyStatus: occ?.occupancyStatus ?? 'available',
        score: total,
        breakdown: {
          specialty: specialtyMatch,
          cefr: cefrMatch,
          schedule: scheduleScore,
          rating: ratingScore,
          loadBalance: loadScore,
        },
        reasons,
      };
    });

  ranked.sort((a, b) => Number(b.isPairedWithViewer) - Number(a.isPairedWithViewer) || b.score - a.score);
  return ranked.slice(0, 5);
}
