# Degree Canvas

An editable, local-first degree planning canvas published at `https://harsh.bet/degree/`. It is tailored to Texas A&M University's Master of Science in Computer Science (MSCS) thesis degree.

## What it models

- An empty starting board: four upcoming terms named from today's date, with no courses placed and no breadth assumptions ticked. Terms are renameable and you can add or remove them.
- Two tabs. **Plan** is a board of term blocks: drag a course block by its grip to another term or position (touch and mouse), or tap it to open its course page. **Courses** is a searchable tile grid of every 600- and 700-level CSCE course in the graduate catalog, tagged with the published Theory, Systems, and Software breadth sets, with filters and a one-tap add. Custom courses and editable course credits are kept.
- A course page for every class with past grade distributions, a GPA trend, GPA by instructor, upcoming sections with times, seats, delivery mode and syllabus links, and RateMyProfessors search links. Course pages and tabs have their own URLs, so the browser back button and shared links work.
- Verified non-CSCE elective options (STAT 601/616/630, MATH 640, ECEN 649, ECEN 766) for the six-hour outside-department slot. CSCE 676 is in the graded-CSCE bank and is not a breadth course.
- Live checks for the MSCS degree-plan minimums, breadth areas, seminar, research, directed-study, non-CSCE graduate course, and 400-level course limits.
- Catalog prerequisite preparation alerts and a verified Fall 2026 online-course indicator. A missing indicator does **not** mean a course is unavailable.
- A Spring 2027 check for ECEN 766, CSCE 676, and CSCE 672, from the Howdy class search reviewed 30 Sep 2026, published syllabi, and the MSCS degree page. Anex grades and Rate My Professors sit in that check and are labeled as outside the degree rules.
- A per-section in-person or distance mark. On a fall or spring term, only 3 marked distance credits count toward the ISSS 9-hour F-1 minimum.
- Browser-local persistence with a reset back to the empty board.
- Optional Google sign-in that mirrors the plan across devices; the planner is fully usable signed out.
- Light and dark themes with a header toggle; the first visit follows the system preference.

Per the published degree plan and advisor guidance, only 3–6 CSCE 691 credits count toward the 30-hour requirement, so the planner counts at most 6 research credits (and at most 7 combined CSCE 685 + 691 credits) while leaving total research enrollment unlimited — extra hours simply do not count. Breadth areas already satisfied elsewhere are editable assumptions that add no credits; all three start unticked.

The board opens empty on purpose. Nobody else's plan is compiled into the app: your own plan is restored from this browser, or from your account once you sign in. `src/examplePlan.ts` holds a densely populated plan used only by the tests.

## Course data

Each class page pulls from three outside sources. None of them can be read from the browser directly, so they are handled like this:

- **anex.us grade distributions:** the site sends no CORS headers, so the deploy workflow fetches each catalog course once, two seconds apart, and writes `public/data/course-intel.json`. The result is cached and reused for six days, and a weekly scheduled run refreshes it. If the fetch fails, the build keeps the last good copy, and the app still works without it.
- **Howdy class search (sections and syllabi):** fetched in the same step from the public class search for the two newest College Station terms. Syllabus links point to each section's page on Simple Syllabus (Howdy's own syllabus flag is usually off, so every current section gets the link). The class search itself is linked for anything not covered.
- **RateMyProfessors:** its robots.txt and terms disallow automated access, so nothing is fetched. Each instructor gets a search link scoped to Texas A&M, and the hand-checked ratings in the Spring 2027 notes stay as they are.

`scripts/fetch-course-intel.mjs` does the fetching and `scripts/course-intel-lib.mjs` holds the parsing, which is unit tested. The data file is not committed.

## Official sources

All embedded degree rules and catalog course names are limited to Texas A&M sources, checked July 28, 2026:

- [MSCS degree requirements](https://engineering.tamu.edu/cse/academics/degrees/graduate/ms-cs.html)
- [CSCE graduate catalog](https://catalog.tamu.edu/graduate/course-descriptions/csce/)
- [Engineering Online course listings](https://engineering.tamu.edu/engineering-online/courses.html)

This is a planning aid, not an approved degree plan or a substitute for the student's advisory committee, graduate advisor, or the current Howdy schedule.

## Sync

Sign-in is optional. Signed out, the plan lives in `localStorage` exactly as before. A verified,
provisioned Google session resolves through `owner_vault_members/{uid}` to the shared private
`degree_users/{vaultId}` document in the `pickledgerpro` Firebase project. The approved identities
therefore see the same plan and share the same Firebase session namespace as the other private
harsh.bet tools.

The whole board travels as one document, resolved last-write-wins on `updatedAtMs`, which the
security rules forbid from moving backwards. Sign-in is recovery-first: editing remains locked until
the existing nonempty cloud plan is validated and adopted, and a missing/malformed document triggers
an action-required state instead of uploading an empty board. `prerequisitePaths` is a `string[][]`, which Firestore cannot store, so
it is encoded as a list of maps on the wire and decoded on the way back — `src/sync-core.ts` owns
that contract and is covered by unit tests.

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
