import { useMemo, useState, type FormEvent } from 'react';
import { Check, Plus, Search, Star, X } from 'lucide-react';
import { catalogCourses, spring2027Checks } from '../catalog';
import { breadthForCode } from '../catalogOverrides';
import { intelFor, nextOffering, type IntelState } from '../courseIntel';
import { clampToLimits, customCreditLimits, kindLabels } from '../courseKinds';
import type { CourseKind, CourseTemplate, Term } from '../types';
import { GpaChip, GradeBar } from './viz';

type Filter = 'all' | 'offered' | 'breadth' | 'easy' | 'outside' | 'picks';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'offered', label: 'Offered next' },
  { id: 'breadth', label: 'Breadth' },
  { id: 'easy', label: 'GPA 3.7+' },
  { id: 'outside', label: 'Outside CSCE' },
  { id: 'picks', label: 'Picks' },
];

const pickCodes = new Set(spring2027Checks.map((check) => check.code));

type Props = {
  terms: Term[];
  intel: IntelState;
  addTermId: string;
  query: string;
  onQueryChange: (query: string) => void;
  onAddTermChange: (termId: string) => void;
  placed: Map<string, string[]>;
  onOpen: (course: CourseTemplate) => void;
  onAdd: (course: CourseTemplate) => void;
  onAddCustom: (course: CourseTemplate, credits: number) => void;
};

export function CoursesView(props: Props) {
  const { terms, intel, query, placed } = props;
  const [filter, setFilter] = useState<Filter>('all');
  const [showCustom, setShowCustom] = useState(false);
  // The newest term in the class search is the one still ahead; older terms are running or done.
  const upcoming = intel.data?.terms?.[0];

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return catalogCourses.filter((course) => {
      const entry = intelFor(intel.data, course.code);
      if (filter === 'offered' && !entry?.sections?.some((section) => section.term === upcoming?.code)) return false;
      if (filter === 'breadth' && !breadthForCode(course.code)) return false;
      if (filter === 'easy' && !((entry?.grades?.gpa ?? 0) >= 3.7)) return false;
      if (filter === 'outside' && course.code.startsWith('CSCE')) return false;
      if (filter === 'picks' && !pickCodes.has(course.code)) return false;
      if (!needle) return true;
      const profNames = entry?.sections?.flatMap((section) => section.profs).join(' ') ?? '';
      return [course.code, course.title, course.description, course.breadth, kindLabels[course.kind], profNames]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [query, filter, intel.data, upcoming?.code]);

  const targetName = terms.find((term) => term.id === props.addTermId)?.name || 'plan';

  return (
    <div className="courses-view">
      <div className="finder">
        <label className="search">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search courses</span>
          <input
            type="search"
            value={query}
            onChange={(event) => props.onQueryChange(event.currentTarget.value)}
            placeholder="Search code, topic or professor"
            enterKeyHint="search"
          />
          {query && (
            <button className="icon-button icon-button--sm" type="button" aria-label="Clear search" onClick={() => props.onQueryChange('')}>
              <X size={15} />
            </button>
          )}
        </label>
        <label className="target">
          <span>Add to</span>
          <select value={props.addTermId} onChange={(event) => props.onAddTermChange(event.currentTarget.value)}>
            {terms.map((term) => <option key={term.id} value={term.id}>{term.name || 'Untitled term'}</option>)}
          </select>
        </label>
        <div className="filter-row" role="group" aria-label="Filter courses">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`filter-chip ${filter === item.id ? 'is-on' : ''}`}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.id === 'offered' && upcoming ? `In ${upcoming.name}` : item.label}
            </button>
          ))}
        </div>
      </div>

      <p className="result-count" aria-live="polite">
        {visible.length} course{visible.length === 1 ? '' : 's'}
        {filter === 'offered' && intel.status === 'missing' ? ' · section data is not loaded' : ''}
      </p>

      <div className="tile-grid">
        {visible.map((course) => {
          const entry = intelFor(intel.data, course.code);
          const grades = entry?.grades;
          const offering = nextOffering(intel.data, course.code)?.[0];
          const breadth = breadthForCode(course.code);
          const placedIn = placed.get(course.code.toUpperCase());
          return (
            <article key={course.id} className={`tile tile--${course.kind}`}>
              <button className="tile__main" type="button" onClick={() => props.onOpen(course)}>
                <span className="tile__top">
                  <span className="block__code">{course.code}</span>
                  {pickCodes.has(course.code) && <Star className="tile__star" size={14} aria-label="Spring 2027 pick" />}
                  {grades && <GpaChip gpa={grades.gpa} students={grades.students} />}
                </span>
                <span className="tile__title">{course.title}</span>
                {grades && <GradeBar split={grades} compact label={`Grades in ${course.code}`} />}
                <span className="tile__meta">
                  {breadth && <span className={`dot-tag dot-tag--${breadth}`}>{breadth}</span>}
                  {offering && (
                    <span className={`dot-tag ${offering.term === upcoming?.code ? 'dot-tag--offered' : ''}`}>
                      {offering.term === upcoming?.code ? offering.name : `Last ${offering.name}`}
                    </span>
                  )}
                  {placedIn && <span className="dot-tag dot-tag--placed"><Check size={11} aria-hidden="true" />{placedIn[0]}</span>}
                </span>
                {course.description && <span className="tile__peek">{course.description}</span>}
              </button>
              <button
                className="tile__add"
                type="button"
                aria-label={`Add ${course.code} to ${targetName}`}
                title={`Add to ${targetName}`}
                onClick={() => props.onAdd(course)}
              >
                <Plus size={18} />
              </button>
            </article>
          );
        })}
      </div>
      {visible.length === 0 && (
        <div className="empty">
          <p>Nothing matches{query ? ` “${query}”` : ''}.</p>
          <button className="ghost-button" type="button" onClick={() => { props.onQueryChange(''); setFilter('all'); }}>Clear search and filters</button>
        </div>
      )}

      <div className="custom">
        <button className="ghost-button" type="button" aria-expanded={showCustom} onClick={() => setShowCustom((value) => !value)}>
          <Plus size={15} />Custom course
        </button>
        {showCustom && (
          <CustomForm
            targetName={targetName}
            onAdd={(course, credits) => {
              props.onAddCustom(course, credits);
              setShowCustom(false);
            }}
          />
        )}
      </div>
    </div>
  );
}

function CustomForm({ targetName, onAdd }: { targetName: string; onAdd: (course: CourseTemplate, credits: number) => void }) {
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<CourseKind>('other');
  const [credits, setCredits] = useState(3);
  const limits = customCreditLimits(kind);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim()) return;
    const finalCredits = clampToLimits(credits, limits);
    const finalCode = code.trim() || 'Custom course';
    const breadth = breadthForCode(finalCode);
    onAdd(
      {
        id: `custom-${Date.now().toString(36)}`,
        code: finalCode,
        title: title.trim(),
        defaultCredits: finalCredits,
        minCredits: limits.minCredits,
        maxCredits: limits.maxCredits,
        kind,
        ...(breadth ? { breadth } : {}),
        source: 'custom',
      },
      finalCredits,
    );
  };

  return (
    <form className="custom-form" onSubmit={submit}>
      <label className="field"><span>Code</span><input value={code} onChange={(event) => setCode(event.currentTarget.value)} placeholder="MATH 609" /></label>
      <label className="field"><span>Title</span><input required value={title} onChange={(event) => setTitle(event.currentTarget.value)} placeholder="Advisor-approved elective" /></label>
      <label className="field field--narrow"><span>Credits</span><input type="number" min={limits.minCredits} max={limits.maxCredits} value={credits} onChange={(event) => setCredits(Number(event.currentTarget.value))} /></label>
      <label className="field">
        <span>Counts as</span>
        <select value={kind} onChange={(event) => {
          const next = event.currentTarget.value as CourseKind;
          setKind(next);
          setCredits((current) => clampToLimits(current, customCreditLimits(next)));
        }}>
          {Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button className="primary-button" type="submit"><Plus size={16} />Add to {targetName}</button>
    </form>
  );
}
