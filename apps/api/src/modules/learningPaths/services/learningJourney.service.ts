import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import { getStudentBalance } from '../../ledger/services/ledger.service.js';
import { Session } from '../../sessions/models/session.model.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { Assessment } from '../models/assessment.model.js';
import { LearningPath } from '../models/learningPath.model.js';
import { PlacementSubmission } from '../models/placementSubmission.model.js';
import { LevelAttempt } from '../models/levelAttempt.model.js';

export async function getLearningJourney(studentId: string) {
  const [profile, placement, path, enrollment, exam, upcoming, balance] = await Promise.all([
    StudentProfile.findOne({ userId: studentId }).select('placementStatus goal').lean(),
    PlacementSubmission.findOne({ studentId }).sort({ submittedAt: -1 }).lean(),
    LearningPath.findOne({ studentId }).sort({ createdAt: -1 }).lean(),
    Enrollment.findOne({ studentId, status: { $in: ['active', 'paused', 'completed'] } }).sort({ createdAt: -1 }).lean(),
    Assessment.findOne({ studentId, type: 'final' }).sort({ createdAt: -1 }).lean(),
    Session.findOne({ studentId, isActive: true, status: { $in: ['scheduled', 'in_progress'] },
      endAt: { $gte: new Date() } }).sort({ startAt: 1 }).lean(),
    getStudentBalance(studentId),
  ]);
  const completedLevelTest = await LevelAttempt.exists({ studentId, status: 'submitted' });
  const placementDone = profile?.placementStatus === 'graded' || placement?.status === 'graded' || Boolean(completedLevelTest);
  const pathApproved = path?.milestones.some((m) => m.status !== 'proposed' && m.status !== 'rejected');
  const continuingApprovedPlan = enrollment?.status === 'active' && !pathApproved && Boolean(path && await LearningPath.exists({
    studentId, _id: { $ne: path._id }, 'milestones.status': { $in: ['pending', 'in_progress', 'completed'] },
  }));
  let currentExam = exam;
  if (exam && enrollment) {
    if (exam.enrollmentId) {
      currentExam = String(exam.enrollmentId) === String(enrollment._id) ? exam : null;
    } else if (exam.createdAt && enrollment.createdAt
      && new Date(exam.createdAt).getTime() < new Date(enrollment.createdAt).getTime()) {
      currentExam = null;
    }
  }
  const isActivelyStudying = enrollment?.status === 'active' && (Boolean(upcoming) || balance > 0);
  let stage = 0;
  let title = 'Hoàn thành bài kiểm tra đầu vào';
  let description = 'Làm bài để giáo viên xác định trình độ, kỹ năng cần ưu tiên và lộ trình phù hợp.';
  let href = '/student/path?tab=assessment';
  if (!placementDone && placement) {
    title = placement.status === 'assigned' ? 'Giáo viên đang chấm bài đầu vào' : 'Chờ phân công giáo viên chấm';
    description = 'Bài nộp đã được ghi nhận. Bạn sẽ nhận thông báo khi có kết quả.';
  } else if (placementDone && !path && !profile?.goal?.targetScore && !enrollment && !currentExam) {
    stage = 1; title = 'Chọn mục tiêu để lập lộ trình';
    href = '/student/path?tab=goal';
    description = 'Đã có kết quả đầu vào. Hãy chọn mức mục tiêu trong hồ sơ để lập kế hoạch học phù hợp.';
  } else if (placementDone && !pathApproved && !continuingApprovedPlan && (Boolean(path) || (!enrollment && !currentExam))) {
    stage = 1;
    href = '/student/path?tab=plan';
    title = path
      ? 'Lộ trình đề xuất đang chờ giáo viên xác nhận'
      : 'Chờ giáo viên lập & duyệt lộ trình';
    description = path
      ? 'Hệ thống đã tạo lộ trình đề xuất theo trình độ của bạn. Giáo viên sẽ xác nhận các chặng học trước khi áp dụng.'
      : 'Kết quả đầu vào đã có. Giáo viên sẽ xác nhận lộ trình cá nhân hóa cho bạn.';
  } else if (placementDone && pathApproved && !enrollment && !currentExam) {
    stage = 2; title = 'Chọn gói học và hoàn tất học phí'; href = '/student/billing';
    description = 'Số buổi học được cộng sau khi thanh toán được xác nhận.';
  } else if (enrollment?.status === 'paused') {
    stage = 3; title = 'Gói học đang tạm dừng'; href = '/student/billing';
    description = 'Liên hệ trung tâm hoặc xem thông tin gói để tiếp tục học.';
  } else if (currentExam?.status === 'submitted') {
    stage = 4; title = 'Chờ giáo viên đánh giá cuối khóa'; href = '/student/progress';
    description = 'Bài đã nộp. Điểm, nhận xét và kết quả Pass/Fail sẽ được công bố sau khi giáo viên chấm.';
  } else if (currentExam?.status === 'graded' && currentExam.passed) {
    stage = 5; title = 'Xem kết quả và mục tiêu tiếp theo'; href = '/student/progress';
    description = currentExam.nextSteps ?? 'Xem nhận xét và trao đổi với giáo viên về bước tiếp theo.';
  } else if (isActivelyStudying) {
    stage = 3; href = '/student/booking';
    title = upcoming ? 'Chuẩn bị cho buổi học sắp tới' : 'Đặt buổi học tiếp theo';
    const upcomingTitle = upcoming
      ? /^buổi\s/i.test(upcoming.title.trim())
        ? upcoming.title.trim()
        : `Buổi ${upcoming.title.trim()}`
      : '';
    description = upcoming
      ? `${upcomingTitle} đã được xếp lịch. Hoàn thành bài tập trước buổi học.`
      : `Bạn còn ${balance} buổi học. Chọn khung giờ phù hợp với giáo viên.`;
  } else if (currentExam?.status === 'assigned') {
    stage = 4; title = 'Làm bài kiểm tra cuối khóa';
    description = `Giáo viên đã giao ${currentExam.title}. Xem yêu cầu và hoàn thành bài thi trong mục bài kiểm tra.`;
  } else if (currentExam?.status === 'graded') {
    stage = 4; title = 'Ôn bổ sung trước khi thi lại'; href = '/student/progress';
    description = currentExam.nextSteps ?? 'Xem nhận xét và trao đổi với giáo viên về bước tiếp theo.';
  } else if (enrollment) {
    stage = 3; href = '/student/booking';
    title = 'Chờ đánh giá kết thúc khóa';
    description = 'Gói không còn buổi khả dụng. Liên hệ giáo viên về bài đánh giá cuối khóa hoặc gói tiếp theo.';
  }
  return { stage, title, description, href, balance,
    steps: ['Kiểm tra đầu vào', 'Duyệt lộ trình', 'Gói học & học phí', 'Học & luyện tập', 'Đánh giá cuối khóa', 'Kết quả & mục tiêu mới'] };
}
