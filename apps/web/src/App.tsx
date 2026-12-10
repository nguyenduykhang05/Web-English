import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import PublicLayout from './layout/PublicLayout';
import AppShell from './layout/AppShell';
import LandingPage from './pages/LandingPage';
import WelcomePage from './pages/WelcomePage';
import LoginPage from './pages/auth/LoginPage';
import RegisterPage from './pages/auth/RegisterPage';
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage';
import DashboardPage from './pages/DashboardPage';
import NotFoundPage from './pages/NotFoundPage';
import { PrivacyPolicyPage, TermsPolicyPage } from './pages/LegalPages';
import { ErrorNotice, LoadingSkeleton } from './components/ui/States';
import { ToastViewport } from './components/ui/ToastViewport';

const StudentDashboardPage = lazy(() => import('./pages/student/StudentDashboardPage'));
const StudentDashboardShell = lazy(() => import('./components/student/StudentDashboardShell'));
const StudentClassHubPage = lazy(() => import('./pages/student/StudentClassHubPage'));
const StudentPracticeHubPage = lazy(() => import('./pages/student/StudentPracticeHubPage'));
const StudentProfilePage = lazy(() => import('./pages/student/StudentProfilePage'));
const StudentNotificationsPage = lazy(() => import('./pages/student/StudentNotificationsPage'));
const StudentHistoryPage = lazy(() => import('./pages/student/StudentHistoryPage'));
const HomeworkPage = lazy(() => import('./pages/student/HomeworkPage'));
const LearningPathPage = lazy(() => import('./pages/student/LearningPathPage'));
const ProgressPage = lazy(() => import('./pages/student/ProgressPage'));
const StudentReviewHubPage = lazy(() => import('./pages/student/StudentReviewHubPage'));
const GrammarRoadmapPage = lazy(() => import('./pages/student/GrammarRoadmapPage'));
const BillingPage = lazy(() => import('./pages/student/BillingPage'));

const TeacherDashboardPage = lazy(() => import('./pages/teacher/TeacherDashboardPage'));
const TeacherAvailabilityPage = lazy(() => import('./pages/teacher/TeacherAvailabilityPage'));
const TeacherStudentsPage = lazy(() => import('./pages/teacher/TeacherStudentsPage'));
const TeacherReportsPage = lazy(() =>
  import('./pages/teacher/TeacherReportsPage').then((m) => ({ default: m.TeacherReportsPage })),
);
const TeacherEarningsPage = lazy(() =>
  import('./pages/teacher/TeacherReportsPage').then((m) => ({ default: m.TeacherEarningsPage })),
);
const TeacherFinalReviewPage = lazy(() => import('./pages/teacher/TeacherFinalReviewPage'));

const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage'));
const AdminStudentsPage = lazy(() => import('./pages/admin/AdminStudentsPage'));
const AdminTeachersPage = lazy(() => import('./pages/admin/AdminTeachersPage'));
const AdminSchedulePage = lazy(() => import('./pages/admin/AdminSchedulePage'));
const AdminPlacementPage = lazy(() => import('./pages/admin/AdminPlacementPage'));
const AdminEnrollmentsPage = lazy(() => import('./pages/admin/AdminEnrollmentsPage'));
const AdminCoursesPage = lazy(() => import('./pages/admin/AdminCoursesPage'));
const AdminQualityPage = lazy(() => import('./pages/admin/AdminQualityPage'));
const AdminAutomationPage = lazy(() => import('./pages/admin/AdminAutomationPage'));
const AdminAiPage = lazy(() => import('./pages/admin/AdminAiPage'));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage'));

const ClassroomPage = lazy(() => import('./pages/classroom/ClassroomPage'));
const PlacementExamRoomPage = lazy(() => import('./pages/student/PlacementExamRoomPage'));
const HomeworkRoomPage = lazy(() => import('./pages/student/HomeworkRoomPage'));
const ParentReportPage = lazy(() => import('./pages/public/ParentReportPage'));

function PageFallback() {
  return (
    <div className="p-6 max-w-4xl mx-auto">
      <LoadingSkeleton rows={4} />
    </div>
  );
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { errorMessage: string | null }
> {
  state: { errorMessage: string | null } = { errorMessage: null };

  static getDerivedStateFromError(error: Error) {
    return { errorMessage: error.message || 'Lỗi hiển thị giao diện' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="p-6 max-w-2xl mx-auto">
          <ErrorNotice
            message={`Không thể hiển thị trang: ${this.state.errorMessage}`}
            onRetry={() => window.location.reload()}
          />
        </div>
      );
    }
    return this.props.children;
  }
}

function PublicHome() {
  return <WelcomePage />;
}

function LegacyHomeworkRedirect() {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  const lesson = params.get('lesson');
  if (tab === 'vocab') return <Navigate to="/student/vocab" replace />;
  if (tab === 'audio') {
    return (
      <Navigate
        to={`/student/lab?tab=media${lesson ? `&lesson=${encodeURIComponent(lesson)}` : ''}`}
        replace
      />
    );
  }
  if (tab === 'ipa') return <Navigate to="/student/lab?tab=ipa" replace />;
  return <Navigate to="/student/booking?tab=homework" replace />;
}

export default function App() {
  return (
    <AppErrorBoundary>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          {/* Public & Auth Routes */}
          <Route path="/" element={<PublicLayout />}>
            <Route index element={<PublicHome />} />
            <Route path="families" element={<LandingPage />} />
            <Route path="auth/login" element={<LoginPage />} />
            <Route path="login" element={<Navigate to="/auth/login" replace />} />
            <Route path="auth/register" element={<RegisterPage />} />
            <Route path="auth/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="legal/privacy" element={<PrivacyPolicyPage />} />
            <Route path="legal/terms" element={<TermsPolicyPage />} />
            <Route path="dashboard" element={<DashboardPage />} />
          </Route>

          {/* Student Portal */}
          <Route path="/student" element={<AppShell forcedRole="student" />}>
            <Route index element={<StudentDashboardPage />} />
            <Route path="booking" element={<StudentClassHubPage />} />
            <Route path="path" element={<LearningPathPage />} />
            <Route path="homework" element={<LegacyHomeworkRedirect />} />
            <Route path="vocab" element={<StudentReviewHubPage />} />
            <Route path="lab" element={<StudentPracticeHubPage />} />
            <Route path="grammar" element={<GrammarRoadmapPage />} />
            <Route path="tools" element={<Navigate to="/student/lab?tab=tools" replace />} />
            <Route element={<StudentDashboardShell />}>
              <Route path="profile" element={<StudentProfilePage />} />
              <Route path="progress" element={<ProgressPage inControlPanel />} />
              <Route path="history" element={<StudentHistoryPage />} />
              <Route path="notifications" element={<StudentNotificationsPage />} />
              <Route path="billing" element={<BillingPage />} />
              <Route path="account/homework" element={<HomeworkPage />} />
              <Route path="account/plan" element={<LearningPathPage forcedTab="plan" embedded />} />
            </Route>
          </Route>

          {/* Teacher Portal */}
          <Route path="/teacher" element={<AppShell forcedRole="teacher" />}>
            <Route index element={<TeacherDashboardPage />} />
            <Route path="availability" element={<TeacherAvailabilityPage />} />
            <Route path="students" element={<TeacherStudentsPage />} />
            <Route path="reports" element={<TeacherReportsPage />} />
            <Route path="final-review" element={<TeacherFinalReviewPage />} />
            <Route path="earnings" element={<TeacherEarningsPage />} />
          </Route>

          {/* Admin Operations */}
          <Route path="/admin" element={<AppShell forcedRole="admin" />}>
            <Route index element={<AdminDashboardPage />} />
            <Route path="students" element={<AdminStudentsPage />} />
            <Route path="teachers" element={<AdminTeachersPage />} />
            <Route path="schedule" element={<AdminSchedulePage />} />
            <Route path="courses" element={<AdminCoursesPage />} />
            <Route path="enrollments" element={<AdminEnrollmentsPage />} />
            <Route path="placement" element={<AdminPlacementPage />} />
            <Route path="quality" element={<AdminQualityPage />} />
            <Route path="automation" element={<AdminAutomationPage />} />
            <Route path="ai" element={<AdminAiPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
          </Route>

          {/* Standalone 1-on-1 Live Classroom */}
          <Route path="/classroom/:sessionId" element={<ClassroomPage />} />

          {/* Standalone Secure Exam Room (Anti-Screenshot) */}
          <Route path="/placement/exam/:testId" element={<PlacementExamRoomPage />} />

          {/* Standalone Full-Page Homework Room */}
          <Route path="/homework/:homeworkId" element={<HomeworkRoomPage />} />

          {/* Read-only Parent / Guardian Progress Portal */}
          <Route path="/parent/:token" element={<ParentReportPage />} />

          {/* Fallback */}
          <Route element={<PublicLayout />}>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
      <ToastViewport />
    </AppErrorBoundary>
  );
}
