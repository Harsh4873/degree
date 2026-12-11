import { useCallback, useEffect, useState } from 'react';

export type View = 'plan' | 'courses';

/**
 * Everything a visitor can be looking at, kept in the address bar so Back,
 * the close button and a reload all land in the same place.
 * `#/plan`, `#/courses`, `#/courses/csce-629`, `#/plan/csce-629?i=<placed card>`.
 */
export type Route = {
  view: View;
  /** Catalog course id whose detail sheet is open. */
  course?: string;
  /** Placed card the sheet was opened from, so its edit controls show. */
  instance?: string;
};

const VIEWS: View[] = ['plan', 'courses'];
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [rawView, rawCourse] = path.split('/');
  const view = VIEWS.includes(rawView as View) ? (rawView as View) : 'plan';
  const route: Route = { view };
  if (rawCourse && ID_PATTERN.test(rawCourse)) route.course = rawCourse;
  const instance = new URLSearchParams(query).get('i');
  if (route.course && instance && ID_PATTERN.test(instance)) route.instance = instance;
  return route;
}

export function formatRoute(route: Route): string {
  const base = `#/${route.view}${route.course ? `/${route.course}` : ''}`;
  return route.course && route.instance ? `${base}?i=${route.instance}` : base;
}

type HistoryMark = { degreeCanvas?: number };

/** Hash route with real history entries. `close` goes back when the sheet was opened in-app. */
export function useRoute() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));

  useEffect(() => {
    const sync = () => {
      pendingBack = false;
      setRoute(parseRoute(window.location.hash));
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const go = useCallback((next: Route, options: { replace?: boolean } = {}) => {
    const hash = formatRoute(next);
    if (hash === window.location.hash) return;
    const depth = ((window.history.state as HistoryMark | null)?.degreeCanvas ?? 0) + (options.replace ? 0 : 1);
    const state: HistoryMark = { degreeCanvas: depth };
    if (options.replace) window.history.replaceState(state, '', hash);
    else window.history.pushState(state, '', hash);
    setRoute(parseRoute(hash));
  }, []);

  /** Close the course sheet and land on the view it was opened from. */
  const closeCourse = useCallback(() => {
    const current = parseRoute(window.location.hash);
    if (!current.course || pendingBack) return;
    const depth = (window.history.state as HistoryMark | null)?.degreeCanvas ?? 0;
    if (depth > 0 && openedFromSameView.get(window.location.hash) === current.view) {
      pendingBack = true;
      window.history.back();
      return;
    }
    go({ view: current.view }, { replace: true });
  }, [go]);

  const openCourse = useCallback((course: string, instance?: string) => {
    const current = parseRoute(window.location.hash);
    const next: Route = { view: current.view, course, ...(instance ? { instance } : {}) };
    const replace = Boolean(current.course);
    go(next, { replace });
    if (!replace) openedFromSameView.set(formatRoute(next), current.view);
  }, [go]);

  return { route, go, openCourse, closeCourse };
}

/** A Back is on its way; a second close before it lands would step back twice. */
let pendingBack = false;

/** Sheets opened by a tap in this tab, keyed by their hash, so close can step back instead of stacking. */
const openedFromSameView = new Map<string, View>();
