import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, ChevronDown, ChevronUp, CircleAlert, GripVertical, Info, Plus, Trash2, Wifi } from 'lucide-react';
import { breadthForCode } from '../catalogOverrides';
import { intelFor, type IntelState } from '../courseIntel';
import { moveCourseTo, moveTerm } from '../plannerOps';
import type { BreadthArea, PlanEvaluation, PlannedCourse, Planner, Term } from '../types';
import { CreditMeter, GpaChip, ProgressRing } from './viz';

type Props = {
  planner: Planner;
  evaluation: PlanEvaluation;
  intel: IntelState;
  setPlanner: (update: (current: Planner) => Planner) => void;
  onOpenCourse: (course: PlannedCourse) => void;
  onAddCourse: (termId: string) => void;
};

type Drag = {
  instanceId: string;
  code: string;
  title: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  width: number;
  overTerm?: string;
  overIndex?: number;
};

const sumCredits = (courses: PlannedCourse[]) =>
  courses.reduce((total, course) => total + (Number.isFinite(course.credits) ? course.credits : 0), 0);

function breadthFromRequirementId(id: string): BreadthArea | undefined {
  const area = id.startsWith('breadth-') ? id.slice('breadth-'.length) : '';
  return area === 'theory' || area === 'systems' || area === 'software' ? area : undefined;
}

const LIMITS = new Set(['research-directed', 'non-csce', 'csce-400']);

const SHORT_LABELS: Record<string, string> = {
  'total-hours': '30 hours',
  'graded-csce': 'Graded CSCE',
  seminar: 'Seminar',
  research: 'Research',
  'research-directed': 'Too much research',
  'non-csce': 'Too many outside CSCE',
  'csce-400': 'Too many 400-level',
  'breadth-theory': 'Theory',
  'breadth-systems': 'Systems',
  'breadth-software': 'Software',
};

/** Find the term and slot under the pointer. Cards carry data-term-id and data-index. */
function dropTarget(x: number, y: number): { termId?: string; index?: number } {
  const element = document.elementFromPoint(x, y);
  const column = element?.closest<HTMLElement>('[data-term-id]');
  if (!column) return {};
  const termId = column.dataset.termId;
  const cards = [...column.querySelectorAll<HTMLElement>('[data-index]')];
  let index = cards.length;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (y < rect.top + rect.height / 2) {
      index = Number(card.dataset.index);
      break;
    }
  }
  return { termId, index };
}

export function PlanView({ planner, evaluation, intel, setPlanner, onOpenCourse, onAddCourse }: Props) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [openRequirement, setOpenRequirement] = useState<string | null>(null);
  const [confirmTerm, setConfirmTerm] = useState<string | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const boardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!drag) return undefined;
    let frame = 0;
    const tick = () => {
      const current = dragRef.current;
      if (!current) return;
      const edge = 70;
      if (current.y < edge) window.scrollBy(0, -12);
      else if (current.y > window.innerHeight - edge) window.scrollBy(0, 12);
      const board = boardRef.current;
      if (board && board.scrollWidth > board.clientWidth) {
        const rect = board.getBoundingClientRect();
        if (current.x < rect.left + edge) board.scrollLeft -= 14;
        else if (current.x > rect.right - edge) board.scrollLeft += 14;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrag(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
    };
  }, [drag !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const startDrag = (course: PlannedCourse, event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const card = event.currentTarget.closest<HTMLElement>('.block');
    if (!card) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = card.getBoundingClientRect();
    const target = dropTarget(event.clientX, event.clientY);
    setDrag({
      instanceId: course.instanceId,
      code: course.code,
      title: course.title,
      x: event.clientX,
      y: event.clientY,
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
      width: rect.width,
      overTerm: target.termId,
      overIndex: target.index,
    });
  };

  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    const target = dropTarget(event.clientX, event.clientY);
    setDrag((current) => current && { ...current, x: event.clientX, y: event.clientY, overTerm: target.termId, overIndex: target.index });
  };

  const endDrag = () => {
    const current = dragRef.current;
    setDrag(null);
    if (!current?.overTerm) return;
    setPlanner((plan) => moveCourseTo(plan, current.instanceId, current.overTerm!, current.overIndex));
  };

  // Limits only matter once a plan goes over them, so they stay out of the way until then.
  const goals = evaluation.requirements.filter((requirement) => !LIMITS.has(requirement.id));
  const overLimit = evaluation.requirements.filter((requirement) => LIMITS.has(requirement.id) && requirement.status !== 'complete');
  const completed = goals.filter((requirement) => requirement.status === 'complete').length;
  const empty = planner.terms.every((term) => term.courses.length === 0);
  const open = evaluation.requirements.find((requirement) => requirement.id === openRequirement);
  const openArea = open ? breadthFromRequirementId(open.id) : undefined;

  return (
    <div className={`plan-view ${drag ? 'is-dragging' : ''}`}>
      {empty && (
        <p className="intro">
          Plan a Texas A&amp;M master’s in computer science, thesis option. Add courses to each term and see which degree requirements are left.
        </p>
      )}
      <section className="summary" aria-label="Progress">
        <ProgressRing value={evaluation.countableCredits} max={30} label="Credits counted toward the 30-hour minimum" />
        <div className="summary__stats">
          <p className="summary__headline">
            {evaluation.countableCredits >= 30 ? 'All 30 credits placed' : `${30 - evaluation.countableCredits} credits to go`}
            <span>{completed} of {goals.length} requirements met</span>
          </p>
        </div>
      </section>

      <section className="rules" aria-label="Degree requirements">
        <div className="rule-chips">
          {[...goals, ...overLimit].map((requirement) => (
            <button
              key={requirement.id}
              type="button"
              className={`rule-chip rule-chip--${requirement.status} ${openRequirement === requirement.id ? 'is-open' : ''}`}
              aria-expanded={openRequirement === requirement.id}
              onClick={() => setOpenRequirement((current) => (current === requirement.id ? null : requirement.id))}
            >
              {requirement.status === 'complete' ? <Check size={13} aria-hidden="true" /> : <CircleAlert size={13} aria-hidden="true" />}
              {SHORT_LABELS[requirement.id] ?? requirement.label}
              <span className="sr-only">: {requirement.status === 'complete' ? 'met' : 'not met yet'}</span>
            </button>
          ))}
        </div>
        {open && (
          <div className={`rule-detail rule-detail--${open.status}`}>
            <strong>{open.label}</strong>
            <span className="rule-detail__value">{open.value}</span>
            <p>{open.explanation}</p>
            {openArea && (
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={planner.completedBreadth[openArea]}
                  onChange={(event) => {
                    const done = event.currentTarget.checked;
                    setPlanner((current) => ({ ...current, completedBreadth: { ...current.completedBreadth, [openArea]: done } }));
                  }}
                />
                <span>I’ve already taken one</span>
              </label>
            )}
          </div>
        )}
        {evaluation.alerts.length > 0 && (
          <details className="alerts">
            <summary>
              <Info size={15} aria-hidden="true" />
              {evaluation.alerts.length === 1 ? '1 thing to check' : `${evaluation.alerts.length} things to check`}
            </summary>
            <ul>
              {evaluation.alerts.map((alert) => (
                <li key={alert.id} className={`alert alert--${alert.level}`}>
                  <strong>{alert.title}</strong>
                  <p>{alert.detail}</p>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <div ref={boardRef} className="board" aria-label="Terms">
        {planner.terms.map((term, termIndex) => (
          <TermColumn
            key={term.id}
            term={term}
            index={termIndex}
            count={planner.terms.length}
            intel={intel}
            drag={drag}
            confirming={confirmTerm === term.id}
            onRename={(name) => setPlanner((current) => ({
              ...current,
              terms: current.terms.map((item) => (item.id === term.id ? { ...item, name } : item)),
            }))}
            onMove={(direction) => setPlanner((current) => moveTerm(current, term.id, direction))}
            onAskRemove={() => setConfirmTerm(term.id)}
            onCancelRemove={() => setConfirmTerm(null)}
            onRemove={() => {
              setConfirmTerm(null);
              setPlanner((current) => ({ ...current, terms: current.terms.filter((item) => item.id !== term.id) }));
            }}
            onOpenCourse={onOpenCourse}
            onAddCourse={() => onAddCourse(term.id)}
            onGrab={startDrag}
            onDragMove={moveDrag}
            onDragEnd={endDrag}
            onDragCancel={() => setDrag(null)}
          />
        ))}
        <button
          className="add-term"
          type="button"
          onClick={() => setPlanner((current) => ({
            ...current,
            terms: [...current.terms, { id: `term-${Date.now().toString(36)}`, name: `Term ${current.terms.length + 1}`, courses: [] }],
          }))}
        >
          <Plus size={18} />Add term
        </button>
      </div>

      <p className="plan-foot">This is a planning aid. Your department approves the official degree plan.</p>

      {drag && (
        <div
          className="drag-ghost"
          aria-hidden="true"
          style={{ width: drag.width, transform: `translate(${drag.x - drag.dx}px, ${drag.y - drag.dy}px) rotate(-1.5deg)` }}
        >
          <span className="block__code">{drag.code}</span>
          <span className="block__title">{drag.title}</span>
        </div>
      )}
    </div>
  );
}

type TermProps = {
  term: Term;
  index: number;
  count: number;
  intel: IntelState;
  drag: Drag | null;
  confirming: boolean;
  onRename: (name: string) => void;
  onMove: (direction: -1 | 1) => void;
  onAskRemove: () => void;
  onCancelRemove: () => void;
  onRemove: () => void;
  onOpenCourse: (course: PlannedCourse) => void;
  onAddCourse: () => void;
  onGrab: (course: PlannedCourse, event: ReactPointerEvent<HTMLElement>) => void;
  onDragMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onDragCancel: () => void;
};

function TermColumn(props: TermProps) {
  const { term, index, count, intel, drag } = props;
  const courses = term.courses.filter((course) => course && typeof course.instanceId === 'string');
  const credits = sumCredits(courses);
  const isTarget = drag?.overTerm === term.id;

  return (
    <section className={`term ${isTarget ? 'term--target' : ''}`} data-term-id={term.id} aria-label={term.name || `Term ${index + 1}`}>
      <header className="term__head">
        <input
          className="term__name"
          aria-label={`Name for term ${index + 1}`}
          value={term.name}
          onChange={(event) => props.onRename(event.currentTarget.value)}
        />
        <div className="term__tools">
          <button className="icon-button icon-button--sm" type="button" aria-label={`Move ${term.name || 'term'} earlier`} disabled={index === 0} onClick={() => props.onMove(-1)}>
            <ChevronUp size={15} />
          </button>
          <button className="icon-button icon-button--sm" type="button" aria-label={`Move ${term.name || 'term'} later`} disabled={index >= count - 1} onClick={() => props.onMove(1)}>
            <ChevronDown size={15} />
          </button>
          <button className="icon-button icon-button--sm" type="button" aria-label={`Remove ${term.name || 'term'}`} disabled={count <= 1} onClick={props.onAskRemove}>
            <Trash2 size={14} />
          </button>
        </div>
      </header>
      <CreditMeter credits={credits} />
      {props.confirming && (
        <div className="confirm confirm--term" role="alert">
          <span>Remove {term.name || 'this term'}{courses.length ? ` and its ${courses.length} course${courses.length === 1 ? '' : 's'}` : ''}?</span>
          <button className="danger-button" type="button" onClick={props.onRemove}>Remove</button>
          <button className="ghost-button" type="button" onClick={props.onCancelRemove}>Keep</button>
        </div>
      )}
      <ol className="term__list">
        {courses.map((course, courseIndex) => {
          const grades = intelFor(intel.data, course.code)?.grades;
          const breadth = breadthForCode(course.code);
          const lifted = drag?.instanceId === course.instanceId;
          const showGap = isTarget && drag?.overIndex === courseIndex && !lifted;
          return (
            <li key={course.instanceId} className="term__slot">
              {showGap && <div className="drop-line" aria-hidden="true" />}
              <article className={`block block--${course.kind} ${lifted ? 'block--lifted' : ''}`} data-index={courseIndex}>
                <button
                  className="block__grip"
                  type="button"
                  aria-label={`Drag ${course.code}. Open it to move with the keyboard.`}
                  tabIndex={-1}
                  onPointerDown={(event) => props.onGrab(course, event)}
                  onPointerMove={props.onDragMove}
                  onPointerUp={props.onDragEnd}
                  onPointerCancel={props.onDragCancel}
                >
                  <GripVertical size={16} />
                </button>
                <button className="block__main" type="button" onClick={() => props.onOpenCourse(course)}>
                  <span className="block__top">
                    <span className="block__code">{course.code || 'Untitled'}</span>
                    <span className="block__cr">{course.credits} cr</span>
                  </span>
                  <span className="block__title">{course.title}</span>
                  <span className="block__meta">
                    {grades && <GpaChip gpa={grades.gpa} students={grades.students} />}
                    {breadth && <span className={`dot-tag dot-tag--${breadth}`}>{breadth}</span>}
                    {course.delivery === 'web' && <span className="dot-tag dot-tag--web"><Wifi size={11} aria-hidden="true" />distance</span>}
                  </span>
                </button>
              </article>
            </li>
          );
        })}
        {isTarget && drag && drag.overIndex === courses.length && <li className="drop-line" aria-hidden="true" />}
      </ol>
      <button className="term__add" type="button" onClick={props.onAddCourse}>
        <Plus size={15} />Add course
      </button>
    </section>
  );
}
