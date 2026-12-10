import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import i18n from './i18n';
import AppShell from './layout/AppShell';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/auth/LoginPage';
import StudentDashboardPage from './pages/student/StudentDashboardPage';
import BookingPage from './pages/student/BookingPage';
import LearningPathPage from './pages/student/LearningPathPage';
import ProgressPage from './pages/student/ProgressPage';
import HomeworkPage from './pages/student/HomeworkPage';
import VocabPracticePage from './pages/student/VocabPracticePage';
import AudioLabPage from './pages/student/AudioLabPage';
import GrammarRoadmapPage from './pages/student/GrammarRoadmapPage';
import StudentToolsPage from './pages/student/StudentToolsPage';
import StudentHistoryPage from './pages/student/StudentHistoryPage';
import StudentProfilePage from './pages/student/StudentProfilePage';
import StudentNotificationsPage from './pages/student/StudentNotificationsPage';
import BillingPage from './pages/student/BillingPage';
import TeacherDashboardPage from './pages/teacher/TeacherDashboardPage';
import TeacherAvailabilityPage from './pages/teacher/TeacherAvailabilityPage';
import TeacherStudentsPage from './pages/teacher/TeacherStudentsPage';
import { TeacherEarningsPage, TeacherReportsPage } from './pages/teacher/TeacherReportsPage';
import AdminDashboardPage from './pages/admin/AdminDashboardPage';
import AdminStudentsPage from './pages/admin/AdminStudentsPage';
import AdminTeachersPage from './pages/admin/AdminTeachersPage';
import AdminSchedulePage from './pages/admin/AdminSchedulePage';
import AdminCoursesPage from './pages/admin/AdminCoursesPage';
function render(element: React.ReactElement, route = '/') {
  return renderToString(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[route]}>{element}</MemoryRouter>
    </I18nextProvider>,
  );
}
describe('Honest workspace rendering before application data arrives', () => {
  it('does not show a demo identity, score, invoice, balance or timetable on any portal', () => {
    for (const element of [
      <StudentDashboardPage key="StudentDashboardPage" />,
      <BookingPage key="BookingPage" />,
      <LearningPathPage key="LearningPathPage" />,
      <ProgressPage key="ProgressPage" />,
      <HomeworkPage key="HomeworkPage" />,
      <VocabPracticePage key="vocab" />,
      <AudioLabPage key="lab" />,
      <GrammarRoadmapPage key="grammar" />,
      <StudentToolsPage key="tools" />,
      <StudentHistoryPage key="history" />,
      <StudentProfilePage key="profile" />,
      <StudentNotificationsPage key="notifications" />,
      <BillingPage key="billing" />,
      <TeacherDashboardPage key="TeacherDashboardPage" />,
      <TeacherAvailabilityPage key="TeacherAvailabilityPage" />,
      <TeacherStudentsPage key="TeacherStudentsPage" />,
      <TeacherReportsPage key="TeacherReportsPage" />,
      <TeacherEarningsPage key="TeacherEarningsPage" />,
      <AdminDashboardPage key="AdminDashboardPage" />,
      <AdminStudentsPage key="AdminStudentsPage" />,
      <AdminTeachersPage key="AdminTeachersPage" />,
      <AdminSchedulePage key="AdminSchedulePage" />,
      <AdminCoursesPage key="AdminCoursesPage" />,
    ]) {
      const html = render(element);
      expect(html).not.toMatch(
        /Ms\. Sarah|Coach Claire|Nguyễn Minh Anh|WE-INV-2026-0412|207[.,]900[.,]000|Sao hôm nay|12 sao/,
      );
    }
  });
  it('requires authentication before rendering workspace content', () => {
    expect(render(<AppShell forcedRole="admin" />)).toContain('Đang mở không gian của bạn');
    expect(render(<AppShell forcedRole="student" />)).not.toContain('Nguyễn Minh Anh');
  });
  it('offers clear course roadmap and academic review tracks with no predefined progress', () => {
    const courseHtml = render(<LearningPathPage />);
    expect(courseHtml).toContain('Khóa học &amp; Lộ trình');
    expect(courseHtml).not.toContain('Cúp Sao Vàng');
    const reviewHtml = render(<GrammarRoadmapPage />);
    expect(reviewHtml).toContain('Thẻ từ vựng');
    expect(reviewHtml).toContain('Ngữ pháp');
    expect(reviewHtml).toContain('Từ vựng chủ đề');
    expect(reviewHtml).toContain('Từ vựng CEFR');
    expect(reviewHtml).not.toContain('Cúp Sao Vàng');
    expect(render(<LearningPathPage />, '/student/path?tab=assessment')).toContain(
      'Bài đánh giá có giáo viên chấm',
    );
  });
  it('does not offer fictitious login accounts or public teacher testimonials', () => {
    expect(render(<LoginPage />)).not.toContain('student@example.com');
    const html = render(<LandingPage />);
    expect(html).toContain('Đang tải giáo viên');
    expect(html).not.toContain('4.98');
  });
});
