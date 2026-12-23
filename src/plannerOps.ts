import type { PlannedCourse, Planner } from './types';

/** Locate a placed card. */
export function findPlaced(planner: Planner, instanceId: string): { termId: string; index: number; course: PlannedCourse } | undefined {
  for (const term of planner.terms) {
    const index = term.courses.findIndex((course) => course.instanceId === instanceId);
    if (index >= 0) return { termId: term.id, index, course: term.courses[index] };
  }
  return undefined;
}

/**
 * Move a placed card to `index` in `destinationTermId` (end when omitted).
 * `index` counts the destination's cards as they are before the move, which is
 * what a drop indicator shows.
 */
export function moveCourseTo(planner: Planner, instanceId: string, destinationTermId: string, index?: number): Planner {
  const found = findPlaced(planner, instanceId);
  if (!found || !planner.terms.some((term) => term.id === destinationTermId)) return planner;

  let target = index ?? Number.POSITIVE_INFINITY;
  if (found.termId === destinationTermId && target > found.index) target -= 1;
  if (found.termId === destinationTermId && target === found.index) return planner;

  const terms = planner.terms.map((term) =>
    term.id === found.termId ? { ...term, courses: term.courses.filter((course) => course.instanceId !== instanceId) } : term,
  );
  return {
    ...planner,
    terms: terms.map((term) => {
      if (term.id !== destinationTermId) return term;
      const courses = [...term.courses];
      courses.splice(Math.max(0, Math.min(target, courses.length)), 0, found.course);
      return { ...term, courses };
    }),
  };
}

export function reorderCourse(planner: Planner, instanceId: string, direction: -1 | 1): Planner {
  const found = findPlaced(planner, instanceId);
  if (!found) return planner;
  const term = planner.terms.find((item) => item.id === found.termId)!;
  const next = found.index + direction;
  if (next < 0 || next >= term.courses.length) return planner;
  return moveCourseTo(planner, instanceId, found.termId, direction > 0 ? next + 1 : next);
}

export function updateCourse(planner: Planner, instanceId: string, patch: Partial<PlannedCourse>): Planner {
  return {
    ...planner,
    terms: planner.terms.map((term) => ({
      ...term,
      courses: term.courses.map((course) => (course.instanceId === instanceId ? { ...course, ...patch } : course)),
    })),
  };
}

export function removeCourse(planner: Planner, instanceId: string): Planner {
  return {
    ...planner,
    terms: planner.terms.map((term) => ({ ...term, courses: term.courses.filter((course) => course.instanceId !== instanceId) })),
  };
}

export function addToTerm(planner: Planner, termId: string, course: PlannedCourse): Planner {
  return {
    ...planner,
    terms: planner.terms.map((term) => (term.id === termId ? { ...term, courses: [...term.courses, course] } : term)),
  };
}

export function moveTerm(planner: Planner, termId: string, direction: -1 | 1): Planner {
  const index = planner.terms.findIndex((term) => term.id === termId);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= planner.terms.length) return planner;
  const terms = [...planner.terms];
  [terms[index], terms[next]] = [terms[next], terms[index]];
  return { ...planner, terms };
}

/** Where each course code sits on the board, for "already planned" badges. */
export function placedTermsByCode(planner: Planner): Map<string, string[]> {
  const placed = new Map<string, string[]>();
  for (const term of planner.terms) {
    for (const course of term.courses) {
      const code = course.code.trim().toUpperCase();
      placed.set(code, [...(placed.get(code) ?? []), term.name || 'Untitled term']);
    }
  }
  return placed;
}

/** The plan as plain text, ready to paste into an email to an advisor. */
export function planAsText(planner: Planner, countedCredits: number): string {
  const lines = ['MS in Computer Science (thesis), Texas A&M', `${countedCredits} of 30 credits placed`];
  planner.terms.forEach((term) => {
    const credits = term.courses.reduce((total, course) => total + (Number.isFinite(course.credits) ? course.credits : 0), 0);
    lines.push('', `${term.name || 'Untitled term'} (${credits} credits)`);
    term.courses.forEach((course) => lines.push(`- ${course.code} ${course.title}, ${course.credits} credits`));
    if (term.courses.length === 0) lines.push('- nothing yet');
  });
  return lines.join('\n');
}
