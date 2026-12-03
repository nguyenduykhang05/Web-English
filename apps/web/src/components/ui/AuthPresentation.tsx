import type { ReactNode } from 'react';
import { BookOpen, Route, Video } from 'lucide-react';
import { useUIStore } from '@/stores/useUIStore';
import { LearningVisual } from './LearningVisual';
import './auth-presentation.css';

export function AuthPresentation({ children }: { children: ReactNode }) {
  const vi = useUIStore((state) => state.lang === 'vi');
  return (
    <div className="auth-experience">
      <aside className="auth-presentation">
        <div className="auth-editorial-copy">
          <span className="auth-eyebrow">
            <BookOpen size={16} />
            {vi ? 'KHÔNG GIAN HỌC TIẾNG ANH' : 'YOUR ENGLISH LEARNING SPACE'}
          </span>
          <h2>
            {vi ? (
              <>
                Một mục tiêu riêng.
                <br />
                <em>Một người đồng hành.</em>
              </>
            ) : (
              <>
                Your own goal.
                <br />
                <em>A teacher by your side.</em>
              </>
            )}
          </h2>
          <p>
            {vi
              ? 'Học cùng giáo viên, luyện tập theo năng lực và thấy rõ tiến bộ của bạn qua từng buổi học.'
              : 'Learn with a teacher, practice at your level, and follow your progress after each lesson.'}
          </p>
        </div>
        <LearningVisual />
        <div className="auth-feature-strip">
          <span>
            <Route size={18} />
            {vi ? 'Lộ trình cá nhân' : 'Personal learning path'}
          </span>
          <span>
            <Video size={18} />
            {vi ? 'Lớp học 1 kèm 1' : 'Live one-to-one lessons'}
          </span>
        </div>
      </aside>
      <div className="auth-form-panel">{children}</div>
    </div>
  );
}
