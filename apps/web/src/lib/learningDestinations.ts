import type { StoredAuthUser } from './apiClient';

export const learningDestinations = {
  words: '/student/vocab',
  listen: '/student/lab',
  grammar: '/student/grammar',
  homework: '/student/homework',
  schedule: '/student/booking',
} as const;

export type LearningActivity = keyof typeof learningDestinations;

export function learningEntry(activity: LearningActivity | undefined, user: StoredAuthUser | null) {
  if (!user) return activity ? `/auth/login?activity=${activity}` : '/auth/login';
  return learningDestinationAfterLogin(activity, user.role);
}

export function learningDestinationAfterLogin(activity: string | null | undefined, role: StoredAuthUser['role']) {
  if (role === 'student' && activity && Object.hasOwn(learningDestinations, activity)) {
    return learningDestinations[activity as LearningActivity];
  }
  return `/${role}`;
}
