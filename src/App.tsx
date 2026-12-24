import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  CircleAlert,
  CircleHelp,
  Cloud,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  LayoutGrid,
  Library,
  LoaderCircle,
  LogIn,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Sun,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { catalogCourseById, cloneCourse, createSeedPlanner, officialSources } from './catalog';
import { CourseSheet } from './components/CourseSheet';
import { CoursesView } from './components/CoursesView';
import { PlanView } from './components/PlanView';
import { useCourseIntel } from './courseIntel';
import { kindLabels } from './courseKinds';
import { evaluatePlan } from './degreeRules';
import { addToTerm, findPlaced, moveCourseTo, placedTermsByCode, planAsText, removeCourse, reorderCourse, updateCourse } from './plannerOps';
import { useRoute, type View } from './route';
import { useDegreeSync, type SyncStatus } from './useDegreeSync';
import type { CourseTemplate, PlannedCourse, Planner, Term } from './types';

export const PLANNER_STORAGE_KEY = 'degree-canvas-tamu-mscs-v2';
const THEME_KEY = 'degree-canvas-theme';

type Theme = 'light' | 'dark';
type Toast = { id: number; text: string; undo?: () => void; showPlan?: boolean };

const syncPresentation: Record<SyncStatus, { icon: typeof Cloud; label: string; hint: string }> = {
  'signed-out': { icon: Cloud, label: 'Saved here', hint: 'Your plan is saved in this browser.' },
  syncing: { icon: LoaderCircle, label: 'Syncing', hint: 'Saving this plan to your account.' },
  synced: { icon: Check, label: 'Synced', hint: 'This plan matches the copy in your account.' },
  offline: { icon: CloudOff, label: 'Offline', hint: 'Edits stay on this device and sync when you reconnect.' },
  'action-needed': { icon: TriangleAlert, label: 'Sync paused', hint: 'Sync needs attention.' },
};

const courseKinds = new Set<string>(Object.keys(kindLabels));

function sanitizePlanner(candidate: unknown): Planner | undefined {
  if (!candidate || typeof candidate !== 'object') return undefined;
  const value = candidate as Partial<Planner>;
  if (!Array.isArray(value.terms) || !value.completedBreadth || typeof value.completedBreadth !== 'object') {
    return undefined;
  }

  const breadth = value.completedBreadth as Partial<Planner['completedBreadth']>;
  const completedBreadth = {
    theory: Boolean(breadth.theory),
    systems: Boolean(breadth.systems),
    software: Boolean(breadth.software),
  };
  const terms: Term[] = [];

  for (const term of value.terms) {
    if (!term || typeof term !== 'object') continue;
    const item = term as Partial<Term>;
    if (typeof item.id !== 'string') continue;
    const rawCourses = Array.isArray(item.courses) ? item.courses : [];
    const courses = rawCourses.flatMap((course) => {
      if (!course || typeof course !== 'object') return [];
      const planned = course as Partial<PlannedCourse>;
      if (typeof planned.instanceId !== 'string' || typeof planned.code !== 'string' || typeof planned.title !== 'string') {
        return [];
      }
      if (typeof planned.kind !== 'string' || !courseKinds.has(planned.kind)) return [];
      const numericCredits = typeof planned.credits === 'number' ? planned.credits : Number(planned.credits);
      const credits = Number.isFinite(numericCredits) ? numericCredits : 0;
      return [{ ...planned, credits, kind: planned.kind } as PlannedCourse];
    });
    terms.push({ id: item.id, name: typeof item.name === 'string' ? item.name : 'Untitled term', courses });
  }

  if (terms.length === 0) return undefined;
  return { terms, completedBreadth };
}

function loadPlanner(): Planner {
  if (typeof window === 'undefined') return createSeedPlanner();
  try {
    const stored = window.localStorage.getItem(PLANNER_STORAGE_KEY);
    if (stored) {
      const parsed = sanitizePlanner(JSON.parse(stored) as unknown);
      if (parsed) return parsed;
    }
  } catch {
    // Unreadable storage falls back to the starter board.
  }
  return createSeedPlanner();
}

function loadTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

const TABS: { id: View; label: string; icon: typeof Library }[] = [
  { id: 'plan', label: 'Plan', icon: LayoutGrid },
  { id: 'courses', label: 'Courses', icon: Library },
];

export default function App() {
  const [planner, setPlannerState] = useState<Planner>(loadPlanner);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [saveWarning, setSaveWarning] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [addTermId, setAddTermId] = useState(planner.terms[0]?.id ?? '');
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const { route, go, openCourse, closeCourse } = useRoute();
  const intel = useCourseIntel();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const scrollByView = useRef<Partial<Record<View, number>>>({});
  const lastView = useRef<View>(route.view);
  const cameFromPlan = useRef(false);

  const setPlanner = useCallback((update: (current: Planner) => Planner) => setPlannerState(update), []);
  const applyRemotePlanner = useCallback((next: Planner) => setPlannerState(next), []);
  const sync = useDegreeSync(planner, applyRemotePlanner);
  const evaluation = useMemo(() => evaluatePlan(planner), [planner]);
  const placed = useMemo(() => placedTermsByCode(planner), [planner]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(planner));
      setSaveWarning((current) => (current ? undefined : current));
    } catch {
      setSaveWarning('This browser could not store the plan. A reload may drop the latest edits.');
    }
  }, [planner]);

  useEffect(() => {
    if (sync.user) return undefined;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PLANNER_STORAGE_KEY || event.storageArea !== window.localStorage || !event.newValue) return;
      try {
        const parsed = sanitizePlanner(JSON.parse(event.newValue) as unknown);
        if (parsed) setPlannerState((current) => (JSON.stringify(current) === JSON.stringify(parsed) ? current : parsed));
      } catch {
        // The other tab can write a partial value. Keep this tab's board.
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [sync.user]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const color = theme === 'dark' ? '#141416' : '#f5f5f6';
    document.querySelectorAll('meta[name="theme-color"]').forEach((node) => {
      node.setAttribute('content', color);
      node.removeAttribute('media');
    });
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Theme still applies for this visit.
    }
  }, [theme]);

  useEffect(() => {
    if (!planner.terms.some((term) => term.id === addTermId)) setAddTermId(planner.terms[0]?.id ?? '');
  }, [planner.terms, addTermId]);

  // Each tab keeps its own scroll spot, so coming back lands where you left off.
  useLayoutEffect(() => {
    if (lastView.current === route.view) return;
    scrollByView.current[lastView.current] = window.scrollY;
    lastView.current = route.view;
    window.scrollTo({ top: scrollByView.current[route.view] ?? 0 });
  }, [route.view]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || menuButtonRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) setConfirmReset(false);
  }, [menuOpen]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = (next: Omit<Toast, 'id'>) => setToast({ ...next, id: Date.now() });

  const copyPlan = async () => {
    try {
      await navigator.clipboard.writeText(planAsText(planner, evaluation.countableCredits));
      showToast({ text: 'Plan copied' });
    } catch {
      showToast({ text: 'This browser blocked copying' });
    }
  };

  const downloadPlan = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(planner, null, 2)], { type: 'application/json' }));
    link.download = 'degree-plan.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };

  const openPlan = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    let next: Planner | undefined;
    try {
      next = sanitizePlanner(JSON.parse(await file.text()) as unknown);
    } catch {
      next = undefined;
    }
    if (!next) {
      showToast({ text: 'That file isn’t a saved plan' });
      return;
    }
    const before = planner;
    setPlannerState(next);
    go({ view: 'plan' });
    showToast({ text: 'Opened your saved plan', undo: () => setPlannerState(before) });
  };

  const switchView = (view: View) => {
    cameFromPlan.current = false;
    if (view === route.view && !route.course) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    go({ view });
  };

  const backToPlan = () => {
    setToast(null);
    if (cameFromPlan.current && route.view === 'courses' && !route.course) {
      cameFromPlan.current = false;
      window.history.back();
      return;
    }
    go({ view: 'plan' });
  };

  const addTemplate = (template: CourseTemplate, termId: string, credits?: number) => {
    const term = planner.terms.find((item) => item.id === termId);
    if (!term) return;
    const placedCourse = cloneCourse(template, credits);
    setPlanner((current) => addToTerm(current, termId, placedCourse));
    showToast({
      text: `Added ${template.code} to ${term.name || 'your plan'}`,
      undo: () => setPlanner((current) => removeCourse(current, placedCourse.instanceId)),
      showPlan: route.view !== 'plan',
    });
  };

  // What the open sheet shows: a placed card (with its edit controls) or a catalog course.
  const sheet = useMemo(() => {
    if (!route.course) return undefined;
    const found = route.instance ? findPlaced(planner, route.instance) : undefined;
    if (found) {
      const term = planner.terms.find((item) => item.id === found.termId)!;
      return {
        template: catalogCourseById(found.course.id) ?? found.course,
        placed: { course: found.course, termId: found.termId, index: found.index, count: term.courses.length },
      };
    }
    const template = catalogCourseById(route.course);
    return template ? { template, placed: undefined } : undefined;
  }, [route.course, route.instance, planner]);

  // A sheet for a card that was removed, or a stale link, goes back to the list.
  useEffect(() => {
    if (route.course && !sheet) closeCourse();
  }, [route.course, sheet, closeCourse]);

  const sheetCode = sheet ? (sheet.placed?.course.code ?? sheet.template.code) : '';
  const SyncIcon = syncPresentation[sync.status].icon;

  return (
    <div className="app">
      <header className="topbar">
        <a
          className="brand"
          href="#/plan"
          onClick={(event) => {
            event.preventDefault();
            switchView('plan');
          }}
        >
          <img className="brand__mark" src={`${import.meta.env.BASE_URL}favicon.png`} alt="" width="34" height="34" />
          <strong>Degree</strong>
        </a>
        <nav className="tabs tabs--top" aria-label="Sections">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={route.view === tab.id ? 'is-on' : ''}
              aria-current={route.view === tab.id ? 'page' : undefined}
              onClick={() => switchView(tab.id)}
            >
              <tab.icon size={16} aria-hidden="true" />{tab.label}
            </button>
          ))}
        </nav>
        <div className="topbar__actions">
          {sync.status !== 'signed-out' && (
            <span className={`sync sync--${sync.status}`} title={sync.message ?? syncPresentation[sync.status].hint}>
              <SyncIcon size={14} aria-hidden="true" className={sync.status === 'syncing' ? 'spin' : undefined} />
              <span className="sync__label">{syncPresentation[sync.status].label}</span>
            </span>
          )}
          <button
            className="icon-button"
            type="button"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button
            ref={menuButtonRef}
            className="icon-button"
            type="button"
            aria-label="Menu"
            aria-expanded={menuOpen}
            aria-haspopup="true"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Menu size={19} />
          </button>
          {menuOpen && (
            <div ref={menuRef} className="menu" role="menu">
              <button role="menuitem" type="button" onClick={() => { setMenuOpen(false); void copyPlan(); }}>
                <Copy size={16} />Copy plan as text
              </button>
              <button role="menuitem" type="button" onClick={() => { setMenuOpen(false); downloadPlan(); }}>
                <Download size={16} />Download plan
              </button>
              <label className="menu__file" role="menuitem">
                <Upload size={16} />Open a saved plan
                <input type="file" accept="application/json,.json" onChange={(event) => { setMenuOpen(false); void openPlan(event); }} />
              </label>
              <a role="menuitem" href={`${import.meta.env.BASE_URL}documentation/`} onClick={() => setMenuOpen(false)}>
                <CircleHelp size={16} />Help
              </a>
              <div className="menu__group" role="group" aria-label="Texas A&M pages">
                {officialSources.map((source) => (
                  <a key={source.href} role="menuitem" href={source.href} target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)}>
                    <ExternalLink size={15} />{source.label}
                  </a>
                ))}
              </div>
              {confirmReset ? (
                <div className="confirm confirm--menu">
                  <span>Clear every term?</span>
                  <button
                    className="danger-button"
                    type="button"
                    onClick={() => {
                      setPlannerState(createSeedPlanner());
                      setMenuOpen(false);
                      go({ view: 'plan' }, { replace: true });
                    }}
                  >
                    Clear
                  </button>
                  <button className="ghost-button" type="button" onClick={() => setConfirmReset(false)}>Keep</button>
                </div>
              ) : (
                <button role="menuitem" type="button" className="menu__danger" onClick={() => setConfirmReset(true)}>
                  <RefreshCw size={16} />Start over
                </button>
              )}
              <div className="menu__group">
                {sync.user ? (
                  <button role="menuitem" type="button" onClick={() => { setMenuOpen(false); void sync.signOut(); }}>
                    <LogOut size={16} />Sign out
                    {sync.user.email && <small>{sync.user.email}</small>}
                  </button>
                ) : (
                  <>
                    <p className="menu__note">Your plan is saved in this browser. Sync is only set up for the site owner.</p>
                    <button role="menuitem" type="button" onClick={() => { setMenuOpen(false); void sync.signIn(); }}>
                      <LogIn size={16} />{sync.sessionBlocked ? 'Try signing in again' : 'Owner sign-in'}
                    </button>
                    {sync.sessionBlocked && (
                      <button role="menuitem" type="button" onClick={() => { setMenuOpen(false); void sync.signOut(); }}>
                        <LogOut size={16} />Sign out
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </header>

      <main className="main">
        {sync.status === 'action-needed' && sync.message && (
          <div className="notice" role="alert"><CircleAlert size={16} /><span>{sync.message}</span></div>
        )}
        {sync.status === 'offline' && sync.message && !sync.isHydrating && (
          <div className="notice" role="status"><CloudOff size={16} aria-hidden="true" /><span>{sync.message}</span></div>
        )}
        {saveWarning && <div className="notice" role="alert"><CircleAlert size={16} /><span>{saveWarning}</span></div>}
        {sync.isHydrating && (
          <div className="notice" role="status"><RefreshCw className="spin" size={16} /><span>Loading your saved plan…</span></div>
        )}

        <fieldset className="hydration-lock" disabled={sync.isHydrating} aria-busy={sync.isHydrating}>
          {route.view === 'plan' ? (
            <PlanView
              planner={planner}
              evaluation={evaluation}
              intel={intel}
              setPlanner={setPlanner}
              onOpenCourse={(course) => openCourse(course.id, course.instanceId)}
              onAddCourse={(termId) => {
                setAddTermId(termId);
                cameFromPlan.current = true;
                go({ view: 'courses' });
              }}
            />
          ) : (
            <CoursesView
              terms={planner.terms}
              intel={intel}
              addTermId={addTermId}
              query={query}
              onQueryChange={setQuery}
              onAddTermChange={setAddTermId}
              placed={placed}
              onOpen={(course) => openCourse(course.id)}
              onAdd={(course) => addTemplate(course, addTermId)}
              onAddCustom={(course, credits) => addTemplate(course, addTermId, credits)}
            />
          )}
        </fieldset>
      </main>

      <nav className="tabs tabs--bottom" aria-label="Sections">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={route.view === tab.id ? 'is-on' : ''}
            aria-current={route.view === tab.id ? 'page' : undefined}
            onClick={() => switchView(tab.id)}
          >
            <tab.icon size={20} aria-hidden="true" />
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      {toast && (
        <div className="toast" role="status" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={() => { toast.undo?.(); setToast(null); }}>Undo</button>
          )}
          {toast.showPlan && route.view !== 'plan' && <button type="button" onClick={backToPlan}>See plan</button>}
        </div>
      )}

      {sheet && (
        <CourseSheet
          template={sheet.template}
          placed={sheet.placed}
          terms={planner.terms}
          intel={intel}
          placedIn={placed.get(sheetCode.trim().toUpperCase()) ?? []}
          addTermId={addTermId}
          onAddTermChange={setAddTermId}
          onAdd={(termId) => {
            addTemplate(sheet.template, termId);
            closeCourse();
          }}
          onUpdate={(patch) => sheet.placed && setPlanner((current) => updateCourse(current, sheet.placed!.course.instanceId, patch))}
          onMove={(termId) => sheet.placed && setPlanner((current) => moveCourseTo(current, sheet.placed!.course.instanceId, termId))}
          onReorder={(direction) => sheet.placed && setPlanner((current) => reorderCourse(current, sheet.placed!.course.instanceId, direction))}
          onRemove={() => {
            if (!sheet.placed) return;
            const { course, termId, index } = sheet.placed;
            setPlanner((current) => removeCourse(current, course.instanceId));
            closeCourse();
            showToast({
              text: `Removed ${course.code}`,
              undo: () => setPlanner((current) => {
                const term = current.terms.find((item) => item.id === termId);
                if (!term) return current;
                const courses = [...term.courses];
                courses.splice(Math.min(index, courses.length), 0, course);
                return { ...current, terms: current.terms.map((item) => (item.id === termId ? { ...item, courses } : item)) };
              }),
            });
          }}
          onClose={closeCourse}
        />
      )}
    </div>
  );
}
