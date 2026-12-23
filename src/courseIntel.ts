import { useEffect, useState } from 'react';

/** Shape written by scripts/fetch-course-intel.mjs at deploy time. */
export type GradeSplit = { A: number; B: number; C: number; D: number; F: number; Q: number };

export type InstructorGrades = GradeSplit & {
  name: string;
  students: number;
  gpa: number | null;
  last: string;
};

export type CourseGrades = GradeSplit & {
  students: number;
  gpa: number | null;
  profs: InstructorGrades[];
  trend: { term: string; gpa: number }[];
};

export type SectionMeeting = { days: string; start: string; end: string; where: string; type?: string };

export type CourseSection = {
  term: string;
  crn: string;
  section: string;
  title: string;
  profs: string[];
  mode: 'in-person' | 'web' | 'hybrid';
  meetings: SectionMeeting[];
  open: boolean;
  syllabus?: string;
};

export type CourseIntelEntry = { grades?: CourseGrades; sections?: CourseSection[] };

export type CourseIntel = {
  generatedAt: string | null;
  terms: { code: string; name: string }[];
  courses: Record<string, CourseIntelEntry>;
};

export type IntelState = { status: 'loading' | 'ready' | 'missing'; data?: CourseIntel };

const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, ' ');

let cache: Promise<CourseIntel | undefined> | undefined;

function loadIntel(): Promise<CourseIntel | undefined> {
  cache ??= fetch(`${import.meta.env.BASE_URL}data/course-intel.json`, { cache: 'no-cache' })
    .then((response) => (response.ok ? (response.json() as Promise<CourseIntel>) : undefined))
    .then((data) => (data && typeof data === 'object' && data.courses ? data : undefined))
    .catch(() => undefined);
  return cache;
}

export function useCourseIntel(): IntelState {
  const [state, setState] = useState<IntelState>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    void loadIntel().then((data) => {
      if (live) setState(data ? { status: 'ready', data } : { status: 'missing' });
    });
    return () => {
      live = false;
    };
  }, []);
  return state;
}

export function intelFor(intel: CourseIntel | undefined, code: string): CourseIntelEntry | undefined {
  return intel?.courses[normalizeCode(code)];
}

export function termName(intel: CourseIntel | undefined, code: string): string {
  return intel?.terms.find((term) => term.code === code)?.name ?? code;
}

/** Howdy names read "Yang Shen"; anex names read "SHEN Y". Same rule as the fetch script. */
export function sameInstructor(howdyName: string, anexName: string): boolean {
  const howdyParts = howdyName.replace(/\s*\([A-Z]\)\s*$/, '').trim().toUpperCase().split(/\s+/).filter(Boolean);
  const anexParts = anexName.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (howdyParts.length < 2 || anexParts.length < 2) return false;
  const initial = anexParts[anexParts.length - 1].charAt(0);
  const anexLast = anexParts.slice(0, -1).join(' ');
  return initial === howdyParts[0].charAt(0) && howdyParts.slice(1).join(' ').endsWith(anexLast);
}

export function gradesForInstructor(grades: CourseGrades | undefined, howdyName: string): InstructorGrades | undefined {
  return grades?.profs.find((prof) => sameInstructor(howdyName, prof.name));
}

/** "CAVERLEE J" → "Caverlee J." */
export function displayAnexName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name;
  const initial = parts[parts.length - 1];
  const last = parts
    .slice(0, -1)
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
  return `${last} ${initial.charAt(0)}.`;
}

export const percentA = (split: GradeSplit & { students: number }) =>
  split.students > 0 ? Math.round((split.A / split.students) * 100) : 0;

export type GpaTone = 'great' | 'good' | 'ok' | 'hard';

export function gpaTone(gpa: number | null | undefined): GpaTone | undefined {
  if (gpa == null) return undefined;
  if (gpa >= 3.7) return 'great';
  if (gpa >= 3.4) return 'good';
  if (gpa >= 3.0) return 'ok';
  return 'hard';
}

export const anexUrl = (code: string) => {
  const [dept, number] = normalizeCode(code).split(' ');
  return `https://anex.us/grades/?dept=${encodeURIComponent(dept ?? '')}&number=${encodeURIComponent(number ?? '')}`;
};

/** RateMyProfessors search scoped to Texas A&M (school 1003). Linked, never fetched. */
export const rmpSearchUrl = (name: string) =>
  `https://www.ratemyprofessors.com/search/professors/1003?q=${encodeURIComponent(name.replace(/\s*\([A-Z]\)\s*$/, '').trim())}`;

export const CLASS_SEARCH_URL = 'https://howdy.tamu.edu/main/activate/23';

const DAY_NAMES: Record<string, string> = { M: 'Mon', T: 'Tue', W: 'Wed', R: 'Thu', F: 'Fri', S: 'Sat', U: 'Sun' };

export function meetingLabel(meeting: SectionMeeting): string {
  const days = meeting.days.length === 1 ? DAY_NAMES[meeting.days] ?? meeting.days : meeting.days;
  const time = meeting.start ? `${meeting.start}${meeting.end ? `–${meeting.end}` : ''}` : '';
  return [days, time].filter(Boolean).join(' ');
}

/** Sections in the newest term that lists the course. */
export function nextOffering(intel: CourseIntel | undefined, code: string) {
  const sections = intelFor(intel, code)?.sections ?? [];
  if (sections.length === 0) return undefined;
  const newest = [...new Set(sections.map((section) => section.term))].sort().reverse();
  return newest.map((term) => ({
    term,
    name: termName(intel, term),
    sections: sections.filter((section) => section.term === term),
  }));
}

/** anex.us writes "2026 SPRING"; people write "Spring 2026". */
export function sentenceTerm(term: string): string {
  const [year, season = ''] = term.split(' ');
  return `${season.charAt(0)}${season.slice(1).toLowerCase()} ${year}`.trim();
}
