// Pure helpers for scripts/fetch-course-intel.mjs. No network, no file system,
// so tests can feed them saved payloads.

const SEASONS = { 1: 'Spring', 2: 'Summer', 3: 'Fall' };
const SEASON_RANK = { SPRING: 1, SUMMER: 2, FALL: 3 };

export const normalizeCode = (code) => String(code ?? '').trim().toUpperCase().replace(/\s+/g, ' ');

const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const round2 = (value) => Math.round(value * 100) / 100;

/** anex answers broken JSON (`{"classes":]}`) for a course it has never seen. */
export function parseAnexPayload(text) {
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed?.classes) ? parsed.classes : [];
  } catch {
    return [];
  }
}

const termKey = (row) => `${num(row.year)} ${String(row.semester ?? '').toUpperCase()}`;
const termOrder = (row) => num(row.year) * 10 + (SEASON_RANK[String(row.semester ?? '').toUpperCase()] ?? 0);

function tally(rows) {
  const dist = { A: 0, B: 0, C: 0, D: 0, F: 0, Q: 0 };
  for (const row of rows) {
    for (const grade of Object.keys(dist)) dist[grade] += num(row[grade]);
  }
  const graded = dist.A + dist.B + dist.C + dist.D + dist.F;
  const points = 4 * dist.A + 3 * dist.B + 2 * dist.C + dist.D;
  return { dist, graded, gpa: graded > 0 ? round2(points / graded) : null };
}

/** Per-course grade summary: overall split, each instructor, and a GPA trend by term. */
export function summarizeGrades(rows) {
  const usable = rows.filter((row) => row && row.prof && row.year && row.semester);
  if (usable.length === 0) return null;

  const overall = tally(usable);
  if (overall.graded === 0) return null;

  const byProf = new Map();
  for (const row of usable) {
    const name = String(row.prof).trim().toUpperCase();
    if (!byProf.has(name)) byProf.set(name, []);
    byProf.get(name).push(row);
  }
  const profs = [...byProf.entries()]
    .map(([name, profRows]) => {
      const { dist, graded, gpa } = tally(profRows);
      const latest = profRows.reduce((best, row) => (termOrder(row) > termOrder(best) ? row : best));
      return { name, students: graded, gpa, ...dist, last: termKey(latest), lastOrder: termOrder(latest) };
    })
    .filter((prof) => prof.students > 0)
    .sort((a, b) => b.lastOrder - a.lastOrder || b.students - a.students)
    .map(({ lastOrder, ...prof }) => prof);

  const byTerm = new Map();
  for (const row of usable) {
    const key = termKey(row);
    if (!byTerm.has(key)) byTerm.set(key, { order: termOrder(row), rows: [] });
    byTerm.get(key).rows.push(row);
  }
  const trend = [...byTerm.entries()]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([term, { rows: termRows }]) => ({ term, gpa: tally(termRows).gpa }))
    .filter((point) => point.gpa != null)
    .slice(-10);

  return { students: overall.graded, gpa: overall.gpa, ...overall.dist, profs, trend };
}

/** Howdy term codes are YYYY + season (1 spring, 2 summer, 3 fall) + campus (1 College Station). */
export function describeTerm(code) {
  const text = String(code);
  const year = text.slice(0, 4);
  const season = SEASONS[Number(text.charAt(4))];
  return season ? `${season} ${year}` : text;
}

/** Newest College Station terms, newest first. */
export function pickTerms(allTerms, count = 2) {
  return allTerms
    .map((term) => String(term?.STVTERM_CODE ?? ''))
    .filter((code) => /^\d{4}[123]1$/.test(code))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, count);
}

export function syllabusUrl(crn, termCode) {
  if (!crn || !termCode) return undefined;
  if (Number(termCode) >= 202631) {
    return `https://tamu.simplesyllabus.com/ui/syllabus-redirect?type=html&attribute[4]=${crn}.${termCode}`;
  }
  return `https://compass-ssb.tamu.edu/pls/PROD/bwykfupd.p_showdoc?doctype_in=SY&crn_in=${crn}&termcode_in=${termCode}`;
}

const parseJsonString = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/** "1020" or "10:20 AM" → "10:20 AM". */
export function formatTime(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const digits = text.match(/^(\d{1,2}):?(\d{2})$/);
  if (digits) {
    const hour = Number(digits[1]);
    const suffix = hour >= 12 ? 'PM' : 'AM';
    const twelve = hour % 12 === 0 ? 12 : hour % 12;
    return `${twelve}:${digits[2]} ${suffix}`;
  }
  return text.replace(/\s+/g, ' ').toUpperCase().replace(/^0(\d)/, '$1');
}

const DAY_KEYS = [
  ['MON', 'M'],
  ['TUE', 'T'],
  ['WED', 'W'],
  ['THU', 'R'],
  ['FRI', 'F'],
  ['SAT', 'S'],
  ['SUN', 'U'],
];

function meetingFrom(raw) {
  const days = DAY_KEYS.filter(([key]) => {
    const value = raw[`SSRMEET_${key}_DAY`];
    return value != null && String(value).trim() !== '' && String(value).trim().toUpperCase() !== 'N';
  })
    .map(([, letter]) => letter)
    .join('');
  const start = formatTime(raw.SSRMEET_BEGIN_TIME);
  const end = formatTime(raw.SSRMEET_END_TIME);
  const parts = [raw.SSRMEET_BLDG_CODE, raw.SSRMEET_ROOM_CODE].map((part) => String(part ?? '').trim()).filter(Boolean);
  const where = parts.some((part) => /^online$/i.test(part)) ? 'Online' : [...new Set(parts)].join(' ');
  const type = String(raw.SSRMEET_MTYP_CODE ?? '').trim();
  if (!days && !start && !where) return null;
  return { days, start, end, where, ...(type ? { type } : {}) };
}

export function deliveryFor(section) {
  const text = [section.SWV_CLASS_SEARCH_INST_TYPE, section.SWV_CLASS_SEARCH_ATTRIBUTES]
    .filter(Boolean)
    .join(' ');
  if (/hybr/i.test(text)) return 'hybrid';
  if (/web|online|distance|video|\bDIST\b/i.test(text) || /^7/.test(String(section.SWV_CLASS_SEARCH_SECTION ?? ''))) {
    return 'web';
  }
  return 'in-person';
}

/** A lecture and lab at the same time and place read as one meeting. */
export function mergeMeetings(meetings) {
  const merged = [];
  for (const meeting of meetings) {
    const same = merged.find(
      (item) => item.days === meeting.days && item.start === meeting.start && item.end === meeting.end && item.where === meeting.where,
    );
    if (!same) merged.push({ ...meeting });
    else if (meeting.type && same.type && !same.type.split(' + ').includes(meeting.type)) same.type = `${same.type} + ${meeting.type}`;
  }
  return merged;
}

/** Howdy flags a posted syllabus with a Y/N field whose exact name has varied. */
export function syllabusKeys(row) {
  return Object.keys(row ?? {}).filter((key) => /SYL/i.test(key));
}

/**
 * Howdy's syllabus flag is often off even when Simple Syllabus has the
 * document, so from Fall 2026 on every section gets the redirect link.
 */
export function linksSyllabus(row, termCode) {
  return Number(termCode) >= 202631 || hasSyllabus(row);
}

export function hasSyllabus(row) {
  return syllabusKeys(row).some((key) => {
    const value = row[key];
    return value === true || value === 1 || /^(y|yes|true|1)$/i.test(String(value ?? '').trim());
  });
}

const cleanInstructor = (name) => String(name ?? '').replace(/\s*\([A-Z]\)\s*$/, '').replace(/\s+/g, ' ').trim();

/** Every section of the wanted courses in one Howdy term. */
export function parseSections(rows, termCode, wantedCodes) {
  const wanted = new Set([...wantedCodes].map(normalizeCode));
  const byCourse = {};
  for (const row of rows ?? []) {
    if (!row || (row.SWV_CLASS_SEARCH_SITE && !/college station/i.test(row.SWV_CLASS_SEARCH_SITE))) continue;
    const code = normalizeCode(`${row.SWV_CLASS_SEARCH_SUBJECT ?? ''} ${row.SWV_CLASS_SEARCH_COURSE ?? ''}`);
    if (!wanted.has(code)) continue;
    const crn = String(row.SWV_CLASS_SEARCH_CRN ?? '').trim();
    const profs = parseJsonString(row.SWV_CLASS_SEARCH_INSTRCTR_JSON)
      .map((item) => cleanInstructor(item?.NAME))
      .filter(Boolean);
    const meetings = mergeMeetings(parseJsonString(row.SWV_CLASS_SEARCH_JSON_CLOB).map(meetingFrom).filter(Boolean));
    const section = {
      term: String(termCode),
      crn,
      section: String(row.SWV_CLASS_SEARCH_SECTION ?? '').trim(),
      title: String(row.SWV_CLASS_SEARCH_TITLE ?? '').trim(),
      profs: [...new Set(profs)],
      mode: deliveryFor(row),
      meetings,
      open: String(row.STUSEAT_OPEN ?? '').toUpperCase() === 'Y',
      ...(linksSyllabus(row, termCode) ? { syllabus: syllabusUrl(crn, termCode) } : {}),
    };
    (byCourse[code] ??= []).push(section);
  }
  for (const list of Object.values(byCourse)) {
    list.sort((a, b) => a.section.localeCompare(b.section));
  }
  return byCourse;
}

/**
 * Howdy names read "Yang Shen"; anex names read "SHEN Y". Match on the last
 * name plus first initial so the right grades sit beside the right section.
 */
export function sameInstructor(howdyName, anexName) {
  const howdyParts = cleanInstructor(howdyName).toUpperCase().split(' ').filter(Boolean);
  const anexParts = String(anexName ?? '').trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (howdyParts.length < 2 || anexParts.length < 2) return false;
  const initial = anexParts[anexParts.length - 1].charAt(0);
  const anexLast = anexParts.slice(0, -1).join(' ');
  const howdyFirst = howdyParts[0].charAt(0);
  return initial === howdyFirst && howdyParts.slice(1).join(' ').endsWith(anexLast);
}

/** Final shape the app reads. Courses with neither grades nor sections are dropped. */
export function buildIntel({ generatedAt, terms, grades, sections }) {
  const courses = {};
  const codes = new Set([...Object.keys(grades ?? {}), ...Object.keys(sections ?? {})]);
  for (const code of [...codes].sort()) {
    const entry = {};
    if (grades?.[code]) entry.grades = grades[code];
    if (sections?.[code]?.length) entry.sections = sections[code];
    if (Object.keys(entry).length) courses[code] = entry;
  }
  return {
    generatedAt,
    terms: terms.map((code) => ({ code: String(code), name: describeTerm(code) })),
    courses,
  };
}
