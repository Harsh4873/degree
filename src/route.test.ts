import { describe, expect, it } from 'vitest';
import { formatRoute, parseRoute } from './route';

describe('routes', () => {
  it('falls back to the plan for empty or unknown hashes', () => {
    expect(parseRoute('')).toEqual({ view: 'plan' });
    expect(parseRoute('#top')).toEqual({ view: 'plan' });
    expect(parseRoute('#/nope/csce-629')).toEqual({ view: 'plan', course: 'csce-629' });
  });

  it('reads a course sheet and the placed card it belongs to', () => {
    expect(parseRoute('#/courses/csce-629')).toEqual({ view: 'courses', course: 'csce-629' });
    expect(parseRoute('#/plan/csce-629?i=abc-123')).toEqual({ view: 'plan', course: 'csce-629', instance: 'abc-123' });
  });

  it('ignores ids that are not plain slugs', () => {
    expect(parseRoute('#/courses/<script>')).toEqual({ view: 'courses' });
    expect(parseRoute('#/plan?i=abc')).toEqual({ view: 'plan' });
  });

  it('round-trips', () => {
    for (const route of [
      { view: 'plan' as const },
      { view: 'courses' as const, course: 'ecen-766' },
      { view: 'plan' as const, course: 'csce-691', instance: 'x1' },
    ]) {
      expect(parseRoute(formatRoute(route))).toEqual(route);
    }
  });
});
