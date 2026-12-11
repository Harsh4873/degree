import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, FileText, Pencil, Plus, Star, Trash2, X } from 'lucide-react';
import type { Spring2027Check } from '../catalog';
import { breadthForCode } from '../catalogOverrides';
import {
  anexUrl,
  CLASS_SEARCH_URL,
  displayAnexName,
  gradesForInstructor,
  intelFor,
  meetingLabel,
  nextOffering,
  percentA,
  rmpSearchUrl,
  type IntelState,
} from '../courseIntel';
import type { CourseKind, CourseTemplate, DeliveryMode, PlannedCourse, Term } from '../types';
import { GpaChip, GradeBar, Sparkline } from './viz';
import { clampToLimits, creditCeiling, customCreditLimits, kindLabels } from '../courseKinds';

export type PlacedContext = {
  course: PlannedCourse;
  termId: string;
  index: number;
  count: number;
};

type Props = {
  template: CourseTemplate;
  placed?: PlacedContext;
  terms: Term[];
  intel: IntelState;
  note?: Spring2027Check;
  placedIn: string[];
  addTermId: string;
  onAddTermChange: (termId: string) => void;
  onAdd: (termId: string) => void;
  onUpdate: (patch: Partial<PlannedCourse>) => void;
  onMove: (termId: string) => void;
  onReorder: (direction: -1 | 1) => void;
  onRemove: () => void;
  onClose: () => void;
};

const external = { target: '_blank', rel: 'noreferrer' } as const;

function Ext({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a className={className ?? 'ext-link'} href={href} {...external}>
      {children}
      <ExternalLink size={12} aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export function CourseSheet(props: Props) {
  const { template, placed, terms, intel, note, placedIn, onClose } = props;
  const course = placed?.course ?? template;
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    setEditing(false);
    setConfirmRemove(false);
    sheetRef.current?.scrollTo({ top: 0 });
  }, [template.id, placed?.course.instanceId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      if (event.key === 'Tab' && sheetRef.current) {
        const focusable = sheetRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const entry = intelFor(intel.data, course.code);
  const grades = entry?.grades;
  const offerings = nextOffering(intel.data, course.code);
  const breadth = breadthForCode(course.code);
  const minCredits = course.minCredits ?? 0;
  const maxCredits = placed ? creditCeiling(placed.course) : course.maxCredits ?? course.defaultCredits;

  return (
    <div className="sheet-layer">
      <button className="sheet-scrim" type="button" aria-label="Close course details" tabIndex={-1} onClick={onClose} />
      <div ref={sheetRef} className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <header className="sheet__head">
          <div className="sheet__grab" aria-hidden="true" />
          <div className="sheet__titles">
            <span className="sheet__code">{course.code || 'Untitled course'}</span>
            <h2 id="sheet-title">{course.title}</h2>
            <div className="chip-row">
              <span className={`tag tag--${course.kind}`}>{kindLabels[course.kind]}</span>
              {breadth && <span className={`tag tag--breadth tag--${breadth}`}>{breadth} breadth</span>}
              <span className="tag">{placed ? placed.course.credits : course.defaultCredits} cr</span>
              {grades && <GpaChip gpa={grades.gpa} students={grades.students} />}
              {note && <span className="tag tag--pick"><Star size={12} aria-hidden="true" />Your pick notes</span>}
            </div>
          </div>
          <button ref={closeRef} className="icon-button sheet__close" type="button" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="sheet__body">
          {placed ? (
            <section className="sheet-card sheet-card--controls" aria-label="On your plan">
              <div className="control-row">
                <label className="field">
                  <span>Term</span>
                  <select value={placed.termId} onChange={(event) => props.onMove(event.currentTarget.value)}>
                    {terms.map((term) => <option key={term.id} value={term.id}>{term.name || 'Untitled term'}</option>)}
                  </select>
                </label>
                <label className="field field--narrow">
                  <span>Credits</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={minCredits}
                    max={maxCredits}
                    value={placed.course.credits}
                    onChange={(event) => {
                      const next = Number(event.currentTarget.value);
                      if (Number.isFinite(next)) props.onUpdate({ credits: Math.max(minCredits, Math.min(maxCredits, next)) });
                    }}
                  />
                </label>
              </div>
              <div className="segmented" role="radiogroup" aria-label="Section type for the F-1 count">
                {([
                  ['', 'Not set'],
                  ['in-person', 'In person'],
                  ['web', 'Distance'],
                ] as const).map(([value, label]) => (
                  <button
                    key={value || 'unset'}
                    type="button"
                    role="radio"
                    aria-checked={(placed.course.delivery ?? '') === value}
                    className={(placed.course.delivery ?? '') === value ? 'is-on' : ''}
                    onClick={() => props.onUpdate({ delivery: value === '' ? undefined : (value as DeliveryMode) })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="control-row control-row--actions">
                <button className="icon-button" type="button" aria-label="Move earlier in this term" disabled={placed.index === 0} onClick={() => props.onReorder(-1)}>
                  <ArrowUp size={16} />
                </button>
                <button className="icon-button" type="button" aria-label="Move later in this term" disabled={placed.index >= placed.count - 1} onClick={() => props.onReorder(1)}>
                  <ArrowDown size={16} />
                </button>
                <button className="ghost-button" type="button" aria-expanded={editing} onClick={() => setEditing((value) => !value)}>
                  <Pencil size={15} />Edit
                </button>
                {confirmRemove ? (
                  <span className="confirm">
                    Remove?
                    <button className="danger-button" type="button" onClick={props.onRemove}>Remove</button>
                    <button className="ghost-button" type="button" onClick={() => setConfirmRemove(false)}>Keep</button>
                  </span>
                ) : (
                  <button className="ghost-button ghost-button--danger" type="button" onClick={() => setConfirmRemove(true)}>
                    <Trash2 size={15} />Remove
                  </button>
                )}
              </div>
              {editing && <CourseEditor course={placed.course} onUpdate={props.onUpdate} />}
            </section>
          ) : (
            <section className="sheet-card sheet-card--add" aria-label="Add to your plan">
              <label className="field">
                <span>Add to</span>
                <select value={props.addTermId} onChange={(event) => props.onAddTermChange(event.currentTarget.value)}>
                  {terms.map((term) => <option key={term.id} value={term.id}>{term.name || 'Untitled term'}</option>)}
                </select>
              </label>
              <button className="primary-button" type="button" onClick={() => props.onAdd(props.addTermId)}>
                <Plus size={16} />Add
              </button>
              {placedIn.length > 0 && <p className="sheet-card__hint">Already on your plan in {placedIn.join(' and ')}.</p>}
            </section>
          )}

          <section className="sheet-section" aria-labelledby="sheet-grades">
            <div className="sheet-section__head">
              <h3 id="sheet-grades">Grades</h3>
              <Ext href={anexUrl(course.code)}>anex.us</Ext>
            </div>
            {grades ? (
              <>
                <div className="grade-hero">
                  <GpaChip gpa={grades.gpa} students={grades.students} size="lg" />
                  <p><strong>{percentA(grades)}% A</strong> across {grades.students.toLocaleString()} graded students</p>
                </div>
                <GradeBar split={grades} label={`Grades in ${course.code}`} />
                <Sparkline points={grades.trend} />
                {grades.profs.length > 0 && (
                  <ul className="prof-list">
                    {grades.profs.slice(0, 6).map((prof) => (
                      <li key={prof.name}>
                        <div className="prof-list__name">
                          <strong>{displayAnexName(prof.name)}</strong>
                          <small>{prof.students} students · last {prof.last.toLowerCase()}</small>
                        </div>
                        <GradeBar split={prof} compact label={`${displayAnexName(prof.name)} grades`} />
                        <GpaChip gpa={prof.gpa} students={prof.students} />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="muted">
                {intel.status === 'loading' ? 'Loading grades…' : 'No grade history for this course yet. The anex.us page may still have older sections.'}
              </p>
            )}
          </section>

          <section className="sheet-section" aria-labelledby="sheet-sections">
            <div className="sheet-section__head">
              <h3 id="sheet-sections">Sections</h3>
              <Ext href={CLASS_SEARCH_URL}>Class search</Ext>
            </div>
            {offerings ? (
              offerings.map((offering) => (
                <div key={offering.term} className="offering">
                  <h4>{offering.name}</h4>
                  <ul className="section-list">
                    {offering.sections.map((section) => (
                      <li key={`${section.term}-${section.crn}`} className="section-row">
                        <div className="section-row__top">
                          <span className="section-row__num">§{section.section}</span>
                          <span className={`mode-pill mode-pill--${section.mode}`}>
                            {section.mode === 'web' ? 'Distance' : section.mode === 'hybrid' ? 'Hybrid' : 'In person'}
                          </span>
                          <span className={`seat-dot ${section.open ? 'seat-dot--open' : 'seat-dot--full'}`}>
                            {section.open ? 'Seats open' : 'Full'}
                          </span>
                          <span className="section-row__crn">CRN {section.crn}</span>
                        </div>
                        {section.meetings.filter((meeting) => meeting.days || meeting.start).map((meeting, index) => (
                          <p key={index} className="section-row__time">
                            {meetingLabel(meeting)}
                            {meeting.where ? ` · ${meeting.where}` : ''}
                            {meeting.type && !/^lecture$/i.test(meeting.type) ? ` · ${meeting.type}` : ''}
                          </p>
                        ))}
                        {!section.meetings.some((meeting) => meeting.days || meeting.start) && (
                          <p className="section-row__time">{section.mode === 'web' ? 'Online, no set class time' : 'Time not posted yet'}</p>
                        )}
                        <div className="section-row__people">
                          {section.profs.length === 0 && <span className="muted">Instructor not listed yet</span>}
                          {section.profs.map((name) => {
                            const match = gradesForInstructor(grades, name);
                            return (
                              <span key={name} className="person">
                                <span>{name}</span>
                                {match && <GpaChip gpa={match.gpa} students={match.students} />}
                                <Ext href={rmpSearchUrl(name)} className="ext-link ext-link--pill">RMP</Ext>
                              </span>
                            );
                          })}
                        </div>
                        {section.syllabus && (
                          <Ext href={section.syllabus} className="ext-link ext-link--syllabus">
                            <FileText size={13} aria-hidden="true" />Syllabus
                          </Ext>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            ) : (
              <p className="muted">
                {intel.status === 'loading'
                  ? 'Loading sections…'
                  : `Not listed for ${intel.data?.terms.map((term) => term.name).join(' or ') || 'the next terms'} in class search yet.`}
              </p>
            )}
          </section>

          {note && <PickNotes note={note} />}

          {(course.description || course.prerequisiteText || course.planningNote) && (
            <section className="sheet-section" aria-labelledby="sheet-about">
              <h3 id="sheet-about">About</h3>
              {course.planningNote && <p className="callout">{course.planningNote}</p>}
              {course.description && <p>{course.description}</p>}
              {course.prerequisiteText && <p><strong>Prerequisite:</strong> {course.prerequisiteText}</p>}
            </section>
          )}

          <p className="sheet__source">
            Grades from anex.us and sections from TAMU class search
            {intel.data?.generatedAt ? `, checked ${new Date(intel.data.generatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}.
            RMP opens a search on RateMyProfessors.
          </p>
        </div>
      </div>
    </div>
  );
}

function PickNotes({ note }: { note: Spring2027Check }) {
  const rows: [string, string][] = [
    ['Degree plan', note.degreeRole],
    ['Eligibility', note.eligibility],
    ['Spring 2027 sections', note.sections],
    ['Exams and work', note.assessments],
    ['Grades', note.grades],
    ['Rate My Professors', note.ratings],
  ];
  return (
    <section className="sheet-section sheet-section--pick" aria-labelledby="sheet-pick">
      <h3 id="sheet-pick"><Star size={15} aria-hidden="true" />Spring 2027 pick</h3>
      <p className="callout callout--pick">{note.verdict}</p>
      <details className="pick-details">
        <summary>Full notes</summary>
        <dl>
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </details>
      <div className="link-row">
        {note.links.map((link) => <Ext key={link.href} href={link.href}>{link.label}</Ext>)}
      </div>
    </section>
  );
}

function CourseEditor({ course, onUpdate }: { course: PlannedCourse; onUpdate: (patch: Partial<PlannedCourse>) => void }) {
  return (
    <div className="course-editor">
      <label className="field">
        <span>Code</span>
        <input
          value={course.code}
          onChange={(event) => {
            const code = event.currentTarget.value;
            onUpdate({ code, source: 'custom', breadth: breadthForCode(code) });
          }}
        />
      </label>
      <label className="field">
        <span>Title</span>
        <input value={course.title} onChange={(event) => onUpdate({ title: event.currentTarget.value, source: 'custom' })} />
      </label>
      <label className="field">
        <span>Counts as</span>
        <select
          value={course.kind}
          onChange={(event) => {
            const kind = event.currentTarget.value as CourseKind;
            if (course.source !== 'custom' && typeof course.maxCredits === 'number') {
              onUpdate({ kind, source: 'custom' });
              return;
            }
            const limits = customCreditLimits(kind);
            onUpdate({ kind, source: 'custom', minCredits: limits.minCredits, maxCredits: limits.maxCredits, credits: clampToLimits(course.credits, limits) });
          }}
        >
          {Object.entries(kindLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </select>
      </label>
    </div>
  );
}
