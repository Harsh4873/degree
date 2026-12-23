import { generatedCsceCourses, type GeneratedCatalogCourse } from './generated/csceCatalog';
import { breadthOverrides, defaultCreditOverrides, handKeptCourses, kindOverrides, planningNoteOverrides } from './catalogOverrides';
import { isExcludedCode } from './degreeRules';
import type { CourseTemplate, PlannedCourse, Planner } from './types';

export const officialSources = [
  {
    label: 'MSCS degree requirements',
    href: 'https://engineering.tamu.edu/cse/academics/degrees/graduate/ms-cs.html',
  },
  {
    label: 'CSCE graduate catalog',
    href: 'https://catalog.tamu.edu/graduate/course-descriptions/csce/',
  },
  {
    label: 'Online engineering courses',
    href: 'https://engineering.tamu.edu/engineering-online/courses.html',
  },
  {
    label: 'F-1 and J-1 enrollment rules',
    href: 'https://global.tamu.edu/isss/students/maintaining-status-students/index1.html',
  },
] as const;

export const courseIdForCode = (code: string) => code.trim().toLowerCase().replace(/\s+/g, '-');

const EXCLUDED_NOTE = 'The department lists this as a course that can’t go on an MSCS degree plan.';

function defaultCreditsFor(course: GeneratedCatalogCourse) {
  const preferred = defaultCreditOverrides[course.code] ?? 3;
  return Math.min(Math.max(preferred, course.minCredits), course.maxCredits);
}

function fromGenerated(course: GeneratedCatalogCourse): CourseTemplate {
  const crossNote = course.crossListings?.length ? ` Cross-listed with ${course.crossListings.join(' and ')}.` : '';
  const planningNote = planningNoteOverrides[course.code] ?? (isExcludedCode(course.code) ? EXCLUDED_NOTE : undefined);

  return {
    id: courseIdForCode(course.code),
    code: course.code,
    title: course.title,
    defaultCredits: defaultCreditsFor(course),
    minCredits: course.minCredits,
    maxCredits: course.maxCredits,
    kind: 'csce-graded',
    description: `${course.description}${crossNote}`.trim(),
    ...(course.prerequisiteText ? { prerequisiteText: course.prerequisiteText } : {}),
    ...(planningNote ? { planningNote } : {}),
    source: 'official',
  };
}

function applyOverrides(course: CourseTemplate): CourseTemplate {
  const next: CourseTemplate = { ...course, kind: kindOverrides[course.code] ?? course.kind };
  const breadth = breadthOverrides[course.code];
  if (breadth) {
    next.breadth = breadth;
  } else {
    delete next.breadth;
  }
  return next;
}

function buildCatalog(): CourseTemplate[] {
  const handKeptById = new Map(handKeptCourses.map((course) => [course.id, course]));
  const merged = new Map<string, CourseTemplate>();

  for (const generated of generatedCsceCourses) {
    const base = fromGenerated(generated);
    const handKept = handKeptById.get(base.id);
    merged.set(base.id, applyOverrides(handKept ? { ...base, ...handKept } : base));
  }

  for (const handKept of handKeptCourses) {
    if (!merged.has(handKept.id)) {
      merged.set(handKept.id, applyOverrides(handKept));
    }
  }

  const all = [...merged.values()];
  const csce = all.filter((course) => course.code.startsWith('CSCE ')).sort((a, b) => a.code.localeCompare(b.code));
  const others = all.filter((course) => !course.code.startsWith('CSCE '));
  return [...csce, ...others];
}

/** Course bank: every CSCE 600/700 course from the graduate catalog, merged with the hand-kept entries. */
export const catalogCourses: CourseTemplate[] = buildCatalog();

let nextInstance = 0;

const makeInstanceId = () => {
  nextInstance += 1;
  return `course-${Date.now().toString(36)}-${nextInstance}`;
};

export function catalogCourseById(id: string) {
  return catalogCourses.find((course) => course.id === id);
}

export function cloneCourse(template: CourseTemplate, credits = template.defaultCredits): PlannedCourse {
  return {
    ...template,
    instanceId: makeInstanceId(),
    credits,
    delivery: template.deliveryChoices?.includes('in-person') ? 'in-person' : undefined,
  };
}

function course(id: string, credits?: number) {
  const template = catalogCourseById(id);

  if (!template) {
    throw new Error(`Unknown catalog course: ${id}`);
  }

  return cloneCourse(template, credits);
}

type SeasonName = 'Spring' | 'Summer' | 'Fall';

const SEASON_ORDER: SeasonName[] = ['Spring', 'Summer', 'Fall'];

/** The term worth planning now. Once a term is nearly over, that is the next one. */
function currentSeasonIndex(month: number) {
  if (month <= 3) return 0; // January to April
  if (month <= 6) return 1; // May to July
  return month <= 10 ? 2 : 3; // August to November, then next spring
}

/**
 * Term labels for a plan that starts now: the term already under way, then the
 * ones after it. Derived from the clock so a first visit is never anchored to
 * somebody else's calendar.
 */
export function upcomingTermNames(now: Date, count: number): string[] {
  const names: string[] = [];
  let year = now.getFullYear();
  let index = currentSeasonIndex(now.getMonth());
  if (index === SEASON_ORDER.length) {
    index = 0;
    year += 1;
  }

  for (let step = 0; step < count; step += 1) {
    names.push(`${SEASON_ORDER[index]} ${year}`);
    index += 1;
    if (index === SEASON_ORDER.length) {
      index = 0;
      year += 1;
    }
  }

  return names;
}

/**
 * The board a brand-new visitor gets: empty terms and no assumptions ticked.
 * Anyone's saved plan is restored from their own browser or their signed-in
 * account before this is ever called.
 */
export function createSeedPlanner(now = new Date()): Planner {
  return {
    completedBreadth: {
      theory: false,
      systems: false,
      software: false,
    },
    terms: upcomingTermNames(now, 4).map((name) => ({
      id: name.toLowerCase().replace(/\s+/g, '-'),
      name,
      courses: [],
    })),
  };
}
