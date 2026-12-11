#!/usr/bin/env node
// Builds data/course-intel.json for the deploy: grade splits from anex.us and
// upcoming sections (instructors, times, seats, syllabus links) from TAMU's
// public class search. Both sites send no CORS headers, so the browser cannot
// read them; this runs in the Pages workflow instead.
//
// Polite by design: one class-search request per term, one anex request per
// catalog course spaced two seconds apart, and the result is cached for a week
// so ordinary pushes reuse it. A failed source never fails the deploy; the
// last good data (or an empty file) is written instead.
//
// Usage: node scripts/fetch-course-intel.mjs [--out public/data/course-intel.json] [--cache .cache/course-intel.json]

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIntel, hasSyllabus, normalizeCode, parseAnexPayload, parseSections, pickTerms, summarizeGrades, syllabusKeys } from './course-intel-lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? resolve(args[index + 1]) : resolve(root, fallback);
};
const outPath = option('--out', 'public/data/course-intel.json');
const cachePath = option('--cache', '.cache/course-intel.json');

const HOWDY = 'https://howdyportal.tamu.edu/api';
const ANEX = 'https://anex.us/grades/getData/';
const USER_AGENT = 'degree-canvas-course-intel/1.0 (weekly GitHub Pages build)';
const ANEX_GAP_MS = 2000;
const ANEX_BUDGET_MS = 8 * 60 * 1000;
const MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const log = (...parts) => console.log('[course-intel]', ...parts);

async function catalogCodes() {
  const generated = await readFile(resolve(root, 'src/generated/csceCatalog.ts'), 'utf8');
  const overrides = await readFile(resolve(root, 'src/catalogOverrides.ts'), 'utf8');
  const codes = new Set();
  for (const match of generated.matchAll(/"code":\s*"([A-Z]{4} \d{3})"/g)) codes.add(match[1]);
  for (const match of overrides.matchAll(/code:\s*'([A-Z]{4} \d{3})'/g)) codes.add(match[1]);
  return [...codes].map(normalizeCode).sort();
}

async function readCache() {
  try {
    const cached = JSON.parse(await readFile(cachePath, 'utf8'));
    return cached && typeof cached === 'object' && cached.courses ? cached : null;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, headers: { 'User-Agent': USER_AGENT, ...(init.headers ?? {}) } });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSections(codes) {
  const termsResponse = await fetchWithTimeout(`${HOWDY}/all-terms`);
  if (!termsResponse.ok) throw new Error(`class search terms answered ${termsResponse.status}`);
  const terms = pickTerms(await termsResponse.json(), 2);
  const sections = {};
  for (const termCode of terms) {
    const response = await fetchWithTimeout(`${HOWDY}/course-sections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startRow: 0, endRow: 0, termCode, publicSearch: 'Y' }),
    }, 120000);
    if (!response.ok) throw new Error(`class search ${termCode} answered ${response.status}`);
    const rows = await response.json();
    const keys = new Set((Array.isArray(rows) ? rows : []).flatMap(syllabusKeys));
    const flagged = (Array.isArray(rows) ? rows : []).filter(hasSyllabus).length;
    log(`class search ${termCode}: syllabus fields [${[...keys].join(', ') || 'none'}], ${flagged} sections flagged`);
    const parsed = parseSections(rows, termCode, codes);
    for (const [code, list] of Object.entries(parsed)) (sections[code] ??= []).push(...list);
    log(`class search ${termCode}: ${Object.keys(parsed).length} catalog courses offered`);
  }
  return { terms, sections };
}

async function fetchGrades(codes, cachedCourses) {
  const grades = {};
  const started = Date.now();
  let stopped = false;
  let failures = 0;
  for (const code of codes) {
    const cached = cachedCourses?.[code]?.grades;
    if (stopped || Date.now() - started > ANEX_BUDGET_MS) {
      if (!stopped) log('anex time budget used up; keeping cached grades for the rest');
      stopped = true;
      if (cached) grades[code] = cached;
      continue;
    }
    const [dept, number] = code.split(' ');
    try {
      const response = await fetchWithTimeout(ANEX, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ dept, number }).toString(),
      }, 30000);
      if (response.status === 429 || response.status >= 500) {
        log(`anex answered ${response.status} at ${code}; stopping and keeping cached grades`);
        stopped = true;
        if (cached) grades[code] = cached;
        continue;
      }
      failures = 0;
      const summary = response.ok ? summarizeGrades(parseAnexPayload(await response.text())) : null;
      if (summary) grades[code] = summary;
      else if (cached) grades[code] = cached;
    } catch (error) {
      failures += 1;
      log(`anex ${code} failed (${error.message}); keeping cached grades`);
      if (cached) grades[code] = cached;
      if (failures >= 3) {
        log('anex unreachable; keeping cached grades for the rest');
        stopped = true;
      }
    }
    await sleep(ANEX_GAP_MS);
  }
  log(`anex: grades for ${Object.keys(grades).length} of ${codes.length} courses`);
  return grades;
}

async function write(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(data)}\n`);
}

async function main() {
  const codes = await catalogCodes();
  const cached = await readCache();
  const gradesAt = cached?.gradesAt ?? cached?.generatedAt;
  const fresh =
    cached && Object.keys(cached.courses).length > 0 && Date.now() - Date.parse(gradesAt) < MAX_AGE_MS && process.env.FORCE_REFRESH !== '1';

  // The class search is two bulk requests, so sections and seats are fetched on every build.
  let terms = cached?.terms?.map((term) => term.code) ?? [];
  let sections = Object.fromEntries(
    Object.entries(cached?.courses ?? {}).filter(([, entry]) => entry.sections).map(([code, entry]) => [code, entry.sections]),
  );
  try {
    ({ terms, sections } = await fetchSections(codes));
  } catch (error) {
    log(`class search failed (${error.message}); keeping cached sections`);
  }

  // anex.us is rate limited, so grades are reused for a week.
  let grades;
  if (fresh) {
    log(`reusing grades from ${gradesAt}`);
    grades = Object.fromEntries(
      Object.entries(cached.courses).filter(([, entry]) => entry.grades).map(([code, entry]) => [code, entry.grades]),
    );
  } else {
    grades = await fetchGrades(codes, cached?.courses);
  }
  const intel = {
    ...buildIntel({ generatedAt: new Date().toISOString(), terms, grades, sections }),
    gradesAt: fresh ? gradesAt : new Date().toISOString(),
  };
  await write(outPath, intel);
  await write(cachePath, intel);
  log(`wrote ${Object.keys(intel.courses).length} courses to ${outPath}`);
}

main().catch(async (error) => {
  log(`failed: ${error.message}`);
  const cached = await readCache();
  await write(outPath, cached ?? { generatedAt: null, terms: [], courses: {} });
});
