import type { CourseKind, PlannedCourse } from './types';

export const kindLabels: Record<CourseKind, string> = {
  'csce-graded': 'Graded CSCE',
  seminar: 'Seminar',
  research: 'Research',
  'directed-study': 'Directed study',
  internship: 'Internship (CPT)',
  'non-csce-grad': 'Non-CSCE grad',
  'csce-400': 'CSCE 400-level',
  other: 'Custom item',
};

export function customCreditLimits(kind: CourseKind): { minCredits: number; maxCredits: number } {
  switch (kind) {
    case 'csce-graded':
    case 'csce-400':
      return { minCredits: 0, maxCredits: 3 };
    case 'seminar':
      return { minCredits: 0, maxCredits: 1 };
    case 'research':
      return { minCredits: 0, maxCredits: 23 };
    case 'directed-study':
      return { minCredits: 0, maxCredits: 12 };
    case 'internship':
      return { minCredits: 0, maxCredits: 16 };
    case 'non-csce-grad':
      return { minCredits: 0, maxCredits: 6 };
    default:
      return { minCredits: 0, maxCredits: 30 };
  }
}

export function clampToLimits(credits: number, limits: { minCredits: number; maxCredits: number }): number {
  if (!Number.isFinite(credits)) return limits.minCredits;
  return Math.min(limits.maxCredits, Math.max(limits.minCredits, credits));
}

export function creditCeiling(course: Pick<PlannedCourse, 'kind' | 'maxCredits'>): number {
  if (typeof course.maxCredits === 'number' && Number.isFinite(course.maxCredits)) {
    return Math.max(0, course.maxCredits);
  }
  return course.kind === 'csce-graded' ? 3 : 30;
}
