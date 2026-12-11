export interface DevTestAccount {
  role: 'student' | 'teacher' | 'admin';
  label: string;
  shortLabel: string;
  labelEn: string;
  email: string;
  password: string;
}

export const SHOW_DEV_TEST_ACCOUNTS =
  import.meta.env.MODE !== 'test' &&
  (import.meta.env.DEV || import.meta.env.VITE_ENABLE_QUICK_LOGIN === 'true');

export const DEV_TEST_ACCOUNTS: readonly DevTestAccount[] = [
  {
    role: 'student',
    label: 'Học viên (Demo Student)',
    shortLabel: 'Học viên',
    labelEn: 'Student (Demo Student)',
    email: 'student@example.com',
    password: 'Student@123456',
  },
  {
    role: 'teacher',
    label: 'Giáo viên (Khang)',
    shortLabel: 'Giáo viên',
    labelEn: 'Teacher (Khang)',
    email: 'teacher@example.com',
    password: 'Teacher@123456',
  },
  {
    role: 'admin',
    label: 'Quản trị viên (Demo Admin)',
    shortLabel: 'Quản trị',
    labelEn: 'Admin (Demo Admin)',
    email: 'admin@example.com',
    password: 'Admin@123456',
  },
] as const;
