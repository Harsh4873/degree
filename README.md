# Degree Canvas

Plan a Texas A&M MS in Computer Science, thesis option: [harsh.bet/degree](https://harsh.bet/degree/).

## What it does

- **Plan:** a board of terms, starting with the next one. Drag courses between terms, or open one to change its term, credits, and whether it is in person or distance.
- **Courses:** every 600 and 700 level CSCE course, plus STAT 601, 616 and 630, MATH 640, ECEN 649 and ECEN 766. Search by code, topic or professor. Custom courses are supported.
- **Course page:** past grades, GPA by term and by instructor, and the sections and syllabus links for the next two terms.
- **Requirements:** 30 credits, 18 graded CSCE credits, theory, systems and software breadth, CSCE 681, and CSCE 691. Limits on research, directed study, 400-level and outside-department credits appear only when a plan goes over them.
- **Checks:** catalog prerequisites, repeated courses, courses that can't go on the degree plan, and terms that fall short of 9 credits for F-1 students once distance courses are set.
- **Share and keep:** copy the plan as text, download it, and open it again on another device.

A plan counts at most 6 research credits, and at most 7 across CSCE 685 and 691. Extra enrollment stays on the board without counting. A missing section does **not** mean a course is unavailable.

The plan is saved in the browser. A new visitor starts with empty terms. `src/examplePlan.ts` holds a full plan used only by the tests.

## Course data

Each class page pulls from three outside sources. None of them can be read from the browser directly, so they are handled like this:

- **anex.us grade distributions:** the site sends no CORS headers, so the deploy workflow fetches each catalog course once, two seconds apart, and writes `public/data/course-intel.json`. The result is cached and reused for six days, and a weekly scheduled run refreshes it. If the fetch fails, the build keeps the last good copy, and the app still works without it.
- **Howdy class search (sections and syllabi):** fetched in the same step from the public class search for the two newest College Station terms. Syllabus links point to each section's page on Simple Syllabus (Howdy's own syllabus flag is usually off, so every current section gets the link). The class search itself is linked for anything not covered.
- **RateMyProfessors:** its robots.txt and terms disallow automated access, so nothing is fetched. Each instructor gets a search link scoped to Texas A&M.

`scripts/fetch-course-intel.mjs` does the fetching and `scripts/course-intel-lib.mjs` holds the parsing, which is unit tested. The data file is not committed.

## Official sources

All embedded degree rules and catalog course names are limited to Texas A&M sources, checked July 28, 2026:

- [MSCS degree requirements](https://engineering.tamu.edu/cse/academics/degrees/graduate/ms-cs.html)
- [CSCE graduate catalog](https://catalog.tamu.edu/graduate/course-descriptions/csce/)
- [Engineering Online course listings](https://engineering.tamu.edu/engineering-online/courses.html)

This is a planning aid, not an approved degree plan or a substitute for the student's advisory committee, graduate advisor, or the current Howdy schedule.

## Sync

Sync is only set up for the site owner. A signed-in owner's plan is mirrored to one document at
`degree_users/{vaultId}`, and the newest edit wins. Editing stays locked until the saved copy has loaded,
so an empty board can never overwrite it. `src/sync-core.ts` handles the format and is unit tested.

`firestore.rules` holds the **entire** shared ruleset for every app in the `pickledgerpro`
project, because deploying rules replaces the project's whole ruleset. It must stay byte-identical
to the copies in Gym, Daymark, Slate, Fare, Goals, Notes, Radar, Recipes, and Research; `notes/scripts/check-shared-rules.mjs`
enforces that. After changing it, deploy from the canonical copy:

```sh
firebase deploy --only firestore:rules --project pickledgerpro
```

## Course bank

`src/generated/csceCatalog.ts` is generated from the CSCE graduate catalog page by
`npm run catalog:generate` (pass a saved HTML file as an argument to parse it offline) and is
committed, so the app never fetches the catalog at runtime. `src/catalogOverrides.ts` is the
hand-kept layer: breadth sets, course kinds for 681/684/685/691, planning notes, the hand-checked
entries for courses already on saved plans, and the non-CSCE options. Course ids (`csce-604`) are
stable because saved plans look courses up by id.

## Development

```sh
npm ci
npm run verify
npm run test:rules   # Firestore rules against the emulator; needs Java 21+
```

The GitHub Pages workflow deploys the built Vite app from `main` under the `/degree/` base path.
