import { describe, expect, it } from 'vitest';
import { learningDestinationAfterLogin, learningDestinations, learningEntry } from './learningDestinations';

describe('learning activity entry', () => {
  it('keeps the chosen activity through student sign-in', () => {
    for (const [activity, path] of Object.entries(learningDestinations)) {
      expect(learningDestinationAfterLogin(activity, 'student')).toBe(path);
    }
    expect(learningEntry('schedule', null)).toBe('/auth/login?activity=schedule');
    expect(learningEntry('words', { role: 'student' })).toBe('/student/vocab');
  });

  it('sends staff to their dashboard and unknown activities to the student home', () => {
    expect(learningDestinationAfterLogin('words', 'teacher')).toBe('/teacher');
    expect(learningDestinationAfterLogin('schedule', 'admin')).toBe('/admin');
    for (const input of [undefined, '', 'constructor', 'https://example.com']) {
      expect(learningDestinationAfterLogin(input, 'student')).toBe('/student');
    }
  });
});
