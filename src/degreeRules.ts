import { breadthForCode } from './catalogOverrides';
import type { BreadthArea, CourseKind, PlanAlert, PlanEvaluation, Planner, RequirementCheck, RequirementStatus } from './types';

const excludedCodes = new Set([
  'CSCE 601',
  'CSCE 602',
  'CSCE 603',
  'CSCE 701',
  'CSCE 705',
  'CSCE 706',
  'CSCE 707',
  'CSCE 708',
  'CSCE 709',
  'CSCE 481',
  'CSCE 482',
  'CSCE 483',
  'ECEN 714',
  'ECEN 749',
  'STAT 624',
  'STAT 654',
  'MATH 679',
  'CYBR 601',
  'ISTM 601',
]);

const breadthLabels: Record<BreadthArea, string> = {
  theory: 'Theory breadth',
  systems: 'Systems breadth',
  software: 'Software breadth',
};

const canonicalCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, ' ');

/** True for courses the MSCS department says cannot be used on any degree plan. */
export const isExcludedCode = (code: string) => excludedCodes.has(canonicalCode(code));

const sum = (values: number[]) =>
  values.reduce((total, value) => total + (Number.isFinite(value) ? value : 0), 0);

/**
 * Catalog maxima cap what counts. Hours still sitting on the card stay in the raw total.
 * A graded CSCE card with no maximum is a custom entry; lecture courses count at most 3.
 */
const cappedCredits = (course: { credits: number; maxCredits?: number; kind?: string }) => {
  const credits = Number.isFinite(course.credits) ? course.credits : 0;
  const cap = typeof course.maxCredits === 'number' && Number.isFinite(course.maxCredits)
    ? course.maxCredits
    : course.kind === 'csce-graded'
      ? 3
      : undefined;
  if (typeof cap === 'number') {
    return Math.min(credits, Math.max(0, cap));
  }
  return credits;
};

/** Repeated graded or non-CSCE codes count once, using the larger copy. */
const sumLargestCopy = (
  courses: { course: { code: string; credits: number; maxCredits?: number; kind: CourseKind } }[],
  kind: CourseKind,
  creditOf: (course: { credits: number; maxCredits?: number; kind: CourseKind }) => number,
) => {
  const largest = new Map<string, number>();
  let uncoded = 0;
  courses.forEach(({ course }) => {
    if (course.kind !== kind) return;
    const credits = creditOf(course);
    const code = canonicalCode(course.code);
    // A cleared code is not a repeat of another cleared card.
    if (!code) {
      uncoded += credits;
      return;
    }
    const previous = largest.get(code);
    if (previous === undefined || credits > previous) largest.set(code, credits);
  });
  return sum([...largest.values()]) + uncoded;
};

/** Fall and spring stay long semesters when the name is edited but the term id is not. */
const isLongSemester = (term: { id: string; name: string }) => {
  const name = typeof term.name === 'string' ? term.name : '';
  if (/\bsummer\b/i.test(name)) return false;
  if (/\b(spring|fall)\b/i.test(name)) return true;
  return /^(fall|spring)(?:-|$)/i.test(typeof term.id === 'string' ? term.id : '');
};

const atLeastStatus = (value: number, target: number): RequirementStatus =>
  value >= target ? 'complete' : 'pending';

const atMostStatus = (value: number, maximum: number): RequirementStatus =>
  value <= maximum ? 'complete' : 'warning';

const exactStatus = (value: number, target: number): RequirementStatus =>
  value === target ? 'complete' : value > target ? 'warning' : 'pending';

const rangeStatus = (value: number, minimum: number, maximum: number): RequirementStatus =>
  value >= minimum && value <= maximum ? 'complete' : 'warning';

const conditionStatus = (satisfied: boolean): RequirementStatus =>
  satisfied ? 'complete' : 'warning';

export function evaluatePlan(planner: Planner): PlanEvaluation {
  const allCourses = planner.terms.flatMap((term, termIndex) => {
    if (!term || !Array.isArray(term.courses)) return [];
    return term.courses.flatMap((course) => {
      if (!course || typeof course.code !== 'string') return [];
      return [{ course, term, termIndex }];
    });
  });
  const totalCredits = sum(allCourses.map(({ course }) => course.credits));
  const eligibleCourses = allCourses.filter(({ course }) => !excludedCodes.has(canonicalCode(course.code)));
  const gradedCsceCredits = sumLargestCopy(eligibleCourses, 'csce-graded', cappedCredits);
  const seminarCredits = sum(
    eligibleCourses.filter(({ course }) => course.kind === 'seminar').map(({ course }) => course.credits),
  );
  const researchCredits = sum(
    eligibleCourses.filter(({ course }) => course.kind === 'research').map(({ course }) => course.credits),
  );
  const directedStudyCredits = sum(
    eligibleCourses.filter(({ course }) => course.kind === 'directed-study').map(({ course }) => course.credits),
  );
  const nonCsceCredits = sumLargestCopy(
    eligibleCourses,
    'non-csce-grad',
    (course) => (Number.isFinite(course.credits) ? course.credits : 0),
  );
  const undergradCsce = eligibleCourses.filter(({ course }) => course.kind === 'csce-400');
  const undergradCsceCredits = sum(undergradCsce.map(({ course }) => course.credits));
  const otherCredits = sum(
    eligibleCourses.filter(({ course }) => course.kind === 'other').map(({ course }) => course.credits),
  );

  const seminarCountable = Math.min(seminarCredits, 1);
  const researchCountable = Math.min(researchCredits, 6);
  const directedCountable = Math.min(directedStudyCredits, 3, Math.max(0, 7 - researchCountable));
  const nonCsceCountable = Math.min(nonCsceCredits, 6);
  const undergradCountable = undergradCsce.length === 1 ? Math.min(undergradCsceCredits, 3) : 0;
  const countableCredits =
    gradedCsceCredits +
    seminarCountable +
    researchCountable +
    directedCountable +
    nonCsceCountable +
    undergradCountable +
    otherCredits;

  const requirements: RequirementCheck[] = [
    {
      id: 'total-hours',
      label: 'Credits toward the degree',
      value: `${countableCredits} of 30`,
      status: atLeastStatus(countableCredits, 30),
      explanation: 'At least 30 credits have to count. Research, directed study, courses outside CSCE and 400-level courses only count up to a limit, so extra hours can sit on the plan without adding to this number.',
    },
    {
      id: 'graded-csce',
      label: 'Graded CSCE graduate credits',
      value: `${gradedCsceCredits} of 18`,
      status: atLeastStatus(gradedCsceCredits, 18),
      explanation: 'At least 18 credits of graded CSCE graduate courses. CSCE 681, 684, 685 and 691 don’t count here.',
    },
    ...(['theory', 'systems', 'software'] as BreadthArea[]).map((area): RequirementCheck => {
      const matching = eligibleCourses.filter(({ course }) => breadthForCode(course.code) === area).length;
      const isComplete = planner.completedBreadth[area] || matching > 0;

      return {
        id: `breadth-${area}`,
        label: breadthLabels[area],
        value: planner.completedBreadth[area] ? 'Marked as done' : matching > 0 ? 'On your plan' : 'No course yet',
        status: isComplete ? 'complete' : 'pending',
        explanation: planner.completedBreadth[area]
          ? 'You marked this as already done. It adds no credits here. Check with the graduate advisor that the earlier course counts and that you earned a B or better.'
          : 'You need one course from the department’s breadth list, passed with a B or better. This page cannot see the grade.',
      };
    }),
    {
      id: 'seminar',
      label: 'CSCE 681 seminar',
      value: `${seminarCredits} of 1`,
      status: exactStatus(seminarCredits, 1),
      explanation: 'One credit of CSCE 681.',
    },
    {
      id: 'research',
      label: 'CSCE 691 research',
      value: `${researchCredits} planned, ${researchCountable} counted`,
      status: atLeastStatus(researchCredits, 3),
      explanation: 'A thesis needs 3 to 6 credits of CSCE 691. You can enroll in more, but only 6 count toward the 30.',
    },
    {
      id: 'research-directed',
      label: 'CSCE 685 and 691 together',
      value: `${directedCountable + researchCountable} of 7 allowed`,
      status: atMostStatus(directedCountable + researchCountable, 7),
      explanation: 'Directed study (685, up to 3) and research (691, up to 6) can’t add up to more than 7 counted credits.',
    },
    {
      id: 'non-csce',
      label: 'Graduate credits outside CSCE',
      value: `${nonCsceCredits} planned, ${nonCsceCountable} counted`,
      status: atMostStatus(nonCsceCredits, 6),
      explanation: 'Up to 6 credits from other departments such as STAT, MATH or ECEN, with advisor approval. STAT 624 and 654, MATH 679, and ECEN 714 and 749 can’t be used.',
    },
    {
      id: 'csce-400',
      label: 'CSCE 400-level course',
      value: `${undergradCsce.length === 1 ? '1 course' : `${undergradCsce.length} courses`}, ${undergradCsceCredits} credits`,
      status: conditionStatus(undergradCsce.length <= 1 && undergradCsceCredits <= 3),
      explanation: 'One approved 3-credit CSCE 400-level course at most. It doesn’t count toward the 18 graded CSCE credits.',
    },
  ];

  const alerts: PlanAlert[] = [];

  if (researchCredits > researchCountable) {
    alerts.push({
      id: 'research-countable',
      title: `Only ${researchCountable} of your ${researchCredits} research credits count`,
      detail: 'CSCE 691 counts for at most 6 of the 30 credits. Extra research hours are allowed.',
      level: 'info',
    });
  }

  if (directedStudyCredits > directedCountable) {
    alerts.push({
      id: 'directed-countable',
      title: `Only ${directedCountable} of your ${directedStudyCredits} directed-study credits count`,
      detail: 'CSCE 685 counts for at most 3 credits, and 685 plus 691 for at most 7.',
      level: 'info',
    });
  }

  if (otherCredits > 0) {
    alerts.push({
      id: 'other-uncapped',
      title: `${otherCredits} ${otherCredits === 1 ? 'credit has' : 'credits have'} no category`,
      detail: 'Courses set to Custom item all count toward the 30, which may be too generous. Open the course and choose what it counts as.',
      level: 'warning',
    });
  }

  const duplicateCounts = new Map<string, number>();
  eligibleCourses.forEach(({ course }) => {
    if (course.kind !== 'csce-graded' && course.kind !== 'non-csce-grad' && course.kind !== 'csce-400' && course.kind !== 'other') {
      return;
    }
    const code = canonicalCode(course.code);
    if (!code) return;
    duplicateCounts.set(code, (duplicateCounts.get(code) ?? 0) + 1);
  });
  duplicateCounts.forEach((count, code) => {
    if (count < 2) return;
    alerts.push({
      id: `duplicate-${code.replace(/\s+/g, '-')}`,
      title: `${code} is on your plan ${count} times`,
      detail: 'It only counts once. Remove the extra copy.',
      level: 'warning',
    });
  });

  allCourses.forEach(({ course, term, termIndex }) => {
    if (course.kind === 'internship' && course.delivery === 'web') {
      alerts.push({
        id: `cpt-distance-${course.instanceId}`,
        title: `${course.code} is set to distance`,
        detail: 'A CPT course can’t be a distance course. Pick an in-person section or ask ISSS (979-845-1824).',
        level: 'warning',
      });
    }

    if (excludedCodes.has(canonicalCode(course.code))) {
      alerts.push({
        id: `excluded-${course.instanceId}`,
        title: `${course.code} can’t be used for this degree`,
        detail: 'The department lists it as a course that can’t go on an MSCS degree plan.',
        level: 'warning',
      });
    }

    if (!Array.isArray(course.prerequisitePaths) || course.prerequisitePaths.length === 0 || !course.prerequisiteText) {
      return;
    }

    const hasEarlierPlanEvidence = course.prerequisitePaths.some((path) =>
      path.every((requiredCode) =>
        allCourses.some(
          (candidate) =>
            canonicalCode(candidate.course.code) === canonicalCode(requiredCode) &&
            candidate.termIndex < termIndex,
        ),
      ),
    );

    if (!hasEarlierPlanEvidence) {
      alerts.push({
        id: `prerequisite-${course.instanceId}`,
        title: `Check the prerequisite for ${course.code} in ${term.name}`,
        detail: `The catalog asks for: ${course.prerequisiteText} It isn’t earlier on your plan. An earlier degree or the instructor’s approval may cover it.`,
        level: 'warning',
      });
    }
  });

  planner.terms.forEach((term) => {
    if (!term || !Array.isArray(term.courses)) return;
    const courses = term.courses.filter((course) => course && typeof course.code === 'string');
    const webCourses = courses.filter((course) => course.delivery === 'web');
    const webCredits = sum(webCourses.map((course) => course.credits));
    if (webCredits <= 0) return;

    const inPersonCredits = sum(
      courses.filter((course) => course.delivery === 'in-person').map((course) => course.credits),
    );
    const unmarkedCredits = sum(
      courses.filter((course) => course.delivery !== 'web' && course.delivery !== 'in-person').map((course) => course.credits),
    );
    const countedWeb = webCourses.reduce((best, course) => {
      const credits = Number.isFinite(course.credits) ? course.credits : 0;
      return Math.max(best, Math.min(Math.max(0, credits), 3));
    }, 0);
    const counted = inPersonCredits + countedWeb;
    if (!isLongSemester(term) || counted >= 9) return;

    const unmarkedNote = unmarkedCredits > 0
      ? ` Another ${unmarkedCredits} ${unmarkedCredits === 1 ? 'credit is' : 'credits are'} not set to in person or distance, so set those too.`
      : '';
    alerts.push({
      id: `f1-distance-${term.id}`,
      title: `${term.name} may not be full time for an F-1 visa`,
      detail: `F-1 and J-1 students need 9 credits in fall and spring, and only one distance course (up to 3 credits) counts. With ${inPersonCredits} in person and ${webCredits} distance, ${counted} hours count.${unmarkedNote} Check with ISSS (979-845-1824).`,
      level: 'warning',
    });
  });

  return {
    totalCredits,
    countableCredits,
    gradedCsceCredits,
    researchCredits,
    researchCountable,
    directedStudyCredits,
    requirements,
    alerts,
  };
}
