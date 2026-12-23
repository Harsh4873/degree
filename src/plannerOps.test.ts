import { describe, expect, it } from 'vitest';
import { moveCourseTo, placedTermsByCode, removeCourse, reorderCourse, planAsText } from './plannerOps';
import type { PlannedCourse, Planner } from './types';

const card = (instanceId: string, code = 'CSCE 600'): PlannedCourse => ({
  id: code.toLowerCase().replace(' ', '-'),
  code,
  title: code,
  defaultCredits: 3,
  credits: 3,
  kind: 'csce-graded',
  source: 'official',
  instanceId,
});

const board = (): Planner => ({
  completedBreadth: { theory: false, systems: false, software: false },
  terms: [
    { id: 'fall', name: 'Fall', courses: [card('a'), card('b'), card('c')] },
    { id: 'spring', name: 'Spring', courses: [card('d', 'CSCE 629')] },
  ],
});

const ids = (planner: Planner, termId: string) =>
  planner.terms.find((term) => term.id === termId)!.courses.map((course) => course.instanceId);

describe('moving cards', () => {
  it('drops into another term at the indicator', () => {
    const next = moveCourseTo(board(), 'a', 'spring', 0);
    expect(ids(next, 'fall')).toEqual(['b', 'c']);
    expect(ids(next, 'spring')).toEqual(['a', 'd']);
  });

  it('appends when no index is given', () => {
    expect(ids(moveCourseTo(board(), 'a', 'spring'), 'spring')).toEqual(['d', 'a']);
  });

  it('reorders inside one term using pre-move indexes', () => {
    expect(ids(moveCourseTo(board(), 'a', 'fall', 3), 'fall')).toEqual(['b', 'c', 'a']);
    expect(ids(moveCourseTo(board(), 'c', 'fall', 0), 'fall')).toEqual(['c', 'a', 'b']);
    expect(ids(moveCourseTo(board(), 'a', 'fall', 2), 'fall')).toEqual(['b', 'a', 'c']);
  });

  it('leaves the board alone for a no-op or unknown ids', () => {
    const start = board();
    expect(moveCourseTo(start, 'b', 'fall', 1)).toBe(start);
    expect(moveCourseTo(start, 'b', 'fall', 2)).toBe(start);
    expect(moveCourseTo(start, 'zzz', 'fall', 0)).toBe(start);
    expect(moveCourseTo(start, 'a', 'nowhere', 0)).toBe(start);
  });

  it('steps a card up and down', () => {
    expect(ids(reorderCourse(board(), 'b', -1), 'fall')).toEqual(['b', 'a', 'c']);
    expect(ids(reorderCourse(board(), 'b', 1), 'fall')).toEqual(['a', 'c', 'b']);
    const start = board();
    expect(reorderCourse(start, 'a', -1)).toBe(start);
  });

  it('removes and lists where codes sit', () => {
    const next = removeCourse(board(), 'd');
    expect(ids(next, 'spring')).toEqual([]);
    expect(placedTermsByCode(board()).get('CSCE 629')).toEqual(['Spring']);
  });
});

describe('planAsText', () => {
  it('lists every term with its credits so it can be pasted into an email', () => {
    const text = planAsText({
      completedBreadth: { theory: false, systems: false, software: false },
      terms: [
        { id: 'a', name: 'Spring 2027', courses: [{ instanceId: 'x', id: 'csce-629', code: 'CSCE 629', title: 'Analysis of Algorithms', defaultCredits: 3, credits: 3, kind: 'csce-graded', source: 'official' }] },
        { id: 'b', name: 'Fall 2027', courses: [] },
      ],
    }, 3);
    expect(text).toContain('3 of 30 credits placed');
    expect(text).toContain('Spring 2027 (3 credits)\n- CSCE 629 Analysis of Algorithms, 3 credits');
    expect(text).toContain('Fall 2027 (0 credits)\n- nothing yet');
  });
});
