import { describe, expect, it } from 'vitest';
import {
  buildIntel,
  deliveryFor,
  describeTerm,
  formatTime,
  parseAnexPayload,
  parseSections,
  pickTerms,
  sameInstructor,
  summarizeGrades,
  syllabusUrl,
} from '../scripts/course-intel-lib.mjs';

const anexRow = (over) => ({
  dept: 'CSCE', number: '676', section: '600', prof: 'CAVERLEE J', year: '2026', semester: 'SPRING',
  gpa: '3.9', A: '0', B: '0', C: '0', D: '0', F: '0', I: '0', Q: '0', S: '0', U: '0', X: '0', ...over,
});

describe('anex payloads', () => {
  it('reads classes and survives the broken payload anex sends for unknown courses', () => {
    expect(parseAnexPayload('{"classes":[{"prof":"A B"}]}')).toHaveLength(1);
    expect(parseAnexPayload('{"classes":]}')).toEqual([]);
    expect(parseAnexPayload('')).toEqual([]);
  });

  it('weights GPA by students and keeps Q drops out of the GPA', () => {
    const summary = summarizeGrades([
      anexRow({ A: '67', B: '7' }),
      anexRow({ section: '700', A: '32', B: '8', C: '2', D: '1', Q: '3' }),
      anexRow({ year: '2019', semester: 'FALL', prof: 'SMITH J', A: '10', F: '10' }),
    ]);
    expect(summary.students).toBe(137);
    expect(summary.Q).toBe(3);
    expect(summary.A).toBe(109);
    expect(summary.gpa).toBeCloseTo((4 * 109 + 3 * 15 + 2 * 2 + 1) / 137, 2);
    expect(summary.profs.map((prof) => prof.name)).toEqual(['CAVERLEE J', 'SMITH J']);
    expect(summary.profs[0].last).toBe('2026 SPRING');
    expect(summary.trend.map((point) => point.term)).toEqual(['2019 FALL', '2026 SPRING']);
    expect(summary.profs[1].gpa).toBe(2);
  });

  it('returns null when nothing was graded', () => {
    expect(summarizeGrades([])).toBeNull();
    expect(summarizeGrades([anexRow({ S: '12' })])).toBeNull();
  });
});

describe('class search', () => {
  it('names terms and picks the newest College Station terms', () => {
    expect(describeTerm('202711')).toBe('Spring 2027');
    expect(describeTerm('202631')).toBe('Fall 2026');
    const terms = ['202631', '202711', '202712', '202621', '202611'].map((code) => ({ STVTERM_CODE: code }));
    expect(pickTerms(terms, 2)).toEqual(['202711', '202631']);
  });

  it('builds the new syllabus link for Fall 2026 on and the old one before', () => {
    expect(syllabusUrl('58440', '202711')).toBe(
      'https://tamu.simplesyllabus.com/ui/syllabus-redirect?type=html&attribute[4]=58440.202711',
    );
    expect(syllabusUrl('12345', '202611')).toContain('crn_in=12345&termcode_in=202611');
    expect(syllabusUrl('', '202711')).toBeUndefined();
  });

  it('formats times', () => {
    expect(formatTime('0800')).toBe('8:00 AM');
    expect(formatTime('1555')).toBe('3:55 PM');
    expect(formatTime('12:10')).toBe('12:10 PM');
    expect(formatTime('09:35 am')).toBe('9:35 AM');
    expect(formatTime(null)).toBe('');
  });

  it('keeps only wanted College Station sections and reads instructors and meetings', () => {
    const rows = [
      {
        SWV_CLASS_SEARCH_SUBJECT: 'CSCE', SWV_CLASS_SEARCH_COURSE: '676', SWV_CLASS_SEARCH_SECTION: '700',
        SWV_CLASS_SEARCH_CRN: '59910', SWV_CLASS_SEARCH_TITLE: 'DATA MINING', SWV_CLASS_SEARCH_SITE: 'College Station',
        SWV_CLASS_SEARCH_INST_TYPE: 'Web Based', SWV_CLASS_SEARCH_HAS_SYL_IND: 'N', STUSEAT_OPEN: 'Y',
        SWV_CLASS_SEARCH_INSTRCTR_JSON: '[{"NAME":"James Caverlee (P)"}]', SWV_CLASS_SEARCH_JSON_CLOB: '[]',
      },
      {
        SWV_CLASS_SEARCH_SUBJECT: 'CSCE', SWV_CLASS_SEARCH_COURSE: '676', SWV_CLASS_SEARCH_SECTION: '600',
        SWV_CLASS_SEARCH_CRN: '58440', SWV_CLASS_SEARCH_TITLE: 'DATA MINING', SWV_CLASS_SEARCH_SITE: 'College Station',
        SWV_CLASS_SEARCH_INST_TYPE: 'Lecture', SWV_CLASS_SEARCH_HAS_SYL_IND: 'Y', STUSEAT_OPEN: 'N',
        SWV_CLASS_SEARCH_INSTRCTR_JSON: '[{"NAME":"James Caverlee (P)"}]',
        SWV_CLASS_SEARCH_JSON_CLOB: JSON.stringify([{
          SSRMEET_BEGIN_TIME: '0800', SSRMEET_END_TIME: '0850', SSRMEET_MON_DAY: 'M', SSRMEET_WED_DAY: 'W',
          SSRMEET_FRI_DAY: 'F', SSRMEET_TUE_DAY: null, SSRMEET_BLDG_CODE: 'HRBB', SSRMEET_ROOM_CODE: '113',
        }]),
      },
      { SWV_CLASS_SEARCH_SUBJECT: 'CSCE', SWV_CLASS_SEARCH_COURSE: '676', SWV_CLASS_SEARCH_SITE: 'Galveston' },
      { SWV_CLASS_SEARCH_SUBJECT: 'CSCE', SWV_CLASS_SEARCH_COURSE: '121', SWV_CLASS_SEARCH_SITE: 'College Station' },
    ];
    const parsed = parseSections(rows, '202711', ['CSCE 676']);
    expect(Object.keys(parsed)).toEqual(['CSCE 676']);
    const [first, second] = parsed['CSCE 676'];
    expect(first.section).toBe('600');
    expect(first.profs).toEqual(['James Caverlee']);
    expect(first.meetings).toEqual([{ days: 'MWF', start: '8:00 AM', end: '8:50 AM', where: 'HRBB 113' }]);
    expect(first.mode).toBe('in-person');
    expect(first.open).toBe(false);
    expect(first.syllabus).toContain('58440.202711');
    expect(second.mode).toBe('web');
    expect(second.syllabus).toContain('59910.202711');
    const older = parseSections(rows, '202611', ['CSCE 676'])['CSCE 676'];
    expect(older[0].syllabus).toContain('crn_in=58440');
    expect(older[1].syllabus).toBeUndefined();
  });

  it('reads distance from the instruction type or a 700 section', () => {
    expect(deliveryFor({ SWV_CLASS_SEARCH_INST_TYPE: 'Hybrid' })).toBe('hybrid');
    expect(deliveryFor({ SWV_CLASS_SEARCH_SECTION: '700' })).toBe('web');
    expect(deliveryFor({ SWV_CLASS_SEARCH_INST_TYPE: 'Lecture', SWV_CLASS_SEARCH_SECTION: '600' })).toBe('in-person');
  });
});

describe('joining the two sources', () => {
  it('matches class-search names to anex names', () => {
    expect(sameInstructor('James Caverlee', 'CAVERLEE J')).toBe(true);
    expect(sameInstructor('Yang Shen (P)', 'SHEN Y')).toBe(true);
    expect(sameInstructor('Yi Shen', 'SHEN Y')).toBe(true);
    expect(sameInstructor('Frank Shipman', 'SHEN Y')).toBe(false);
    expect(sameInstructor('Ana De La Cruz', 'DE LA CRUZ A')).toBe(true);
  });

  it('drops empty courses and names terms', () => {
    const intel = buildIntel({
      generatedAt: '2026-12-11T00:00:00.000Z',
      terms: ['202711'],
      grades: { 'CSCE 629': { gpa: 3.1 } },
      sections: { 'CSCE 676': [{ crn: '1' }], 'CSCE 600': [] },
    });
    expect(Object.keys(intel.courses)).toEqual(['CSCE 629', 'CSCE 676']);
    expect(intel.terms).toEqual([{ code: '202711', name: 'Spring 2027' }]);
  });
});

describe('section cleanup', () => {
  it('merges a lab that shares the lecture time and tidies online rooms', async () => {
    const { parseSections } = await import('../scripts/course-intel-lib.mjs');
    const clob = JSON.stringify([
      { SSRMEET_BEGIN_TIME: '1350', SSRMEET_END_TIME: '1440', SSRMEET_MON_DAY: 'M', SSRMEET_BLDG_CODE: 'HRBB', SSRMEET_ROOM_CODE: '113', SSRMEET_MTYP_CODE: 'Lecture' },
      { SSRMEET_BEGIN_TIME: '1350', SSRMEET_END_TIME: '1440', SSRMEET_MON_DAY: 'M', SSRMEET_BLDG_CODE: 'HRBB', SSRMEET_ROOM_CODE: '113', SSRMEET_MTYP_CODE: 'Laboratory' },
      { SSRMEET_BLDG_CODE: 'ONLINE', SSRMEET_ROOM_CODE: 'ONLINE', SSRMEET_MTYP_CODE: 'Lecture' },
    ]);
    const rows = [{ SWV_CLASS_SEARCH_SUBJECT: 'CSCE', SWV_CLASS_SEARCH_COURSE: '635', SWV_CLASS_SEARCH_SECTION: '600', SWV_CLASS_SEARCH_CRN: '1', SWV_CLASS_SEARCH_JSON_CLOB: clob, SWV_CLASS_SEARCH_HAS_SYL_IND: 'Y' }];
    const [section] = parseSections(rows, '202631', ['CSCE 635'])['CSCE 635'];
    expect(section.meetings).toHaveLength(2);
    expect(section.meetings[0].type).toBe('Lecture + Laboratory');
    expect(section.meetings[1].where).toBe('Online');
    expect(section.syllabus).toContain('1.202631');
  });
});
