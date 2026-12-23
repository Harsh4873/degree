import { gpaTone, sentenceTerm, type GradeSplit } from '../courseIntel';

const GRADES = ['A', 'B', 'C', 'D', 'F'] as const;

type SplitLike = GradeSplit & { students: number };

/**
 * A-to-F split as one bar. Blue for the good end, red for the bad end, gray
 * in the middle. Every segment wide enough carries its letter, and the counts
 * sit underneath in text, so the colors never carry the meaning alone.
 */
export function GradeBar({ split, compact = false, label }: { split: SplitLike; compact?: boolean; label: string }) {
  const total = GRADES.reduce((sum, grade) => sum + split[grade], 0);
  if (total === 0) return null;
  const summary = GRADES.map((grade) => `${grade} ${Math.round((split[grade] / total) * 100)}%`).join(', ');
  return (
    <div className={`grade-bar ${compact ? 'grade-bar--compact' : ''}`}>
      <div className="grade-bar__track" role="img" aria-label={`${label}: ${summary}`}>
        {GRADES.map((grade) => {
          const share = split[grade] / total;
          if (share <= 0) return null;
          return (
            <span
              key={grade}
              className={`grade-bar__seg grade-bar__seg--${grade}`}
              style={{ flexGrow: share }}
              title={`${grade}: ${split[grade]} students (${Math.round(share * 100)}%)`}
            >
              {!compact && share >= 0.08 ? grade : ''}
            </span>
          );
        })}
      </div>
      {!compact && (
        <ul className="grade-bar__legend" aria-hidden="true">
          {GRADES.map((grade) => (
            <li key={grade}>
              <i className={`grade-dot grade-bar__seg--${grade}`} />
              {grade} <strong>{Math.round((split[grade] / total) * 100)}%</strong>
            </li>
          ))}
          {split.Q > 0 && <li className="grade-bar__q">Q drops {split.Q}</li>}
        </ul>
      )}
    </div>
  );
}

export function GpaChip({ gpa, students, size = 'sm' }: { gpa: number | null | undefined; students?: number; size?: 'sm' | 'lg' }) {
  if (gpa == null) return null;
  const tone = gpaTone(gpa);
  return (
    <span
      className={`gpa-chip gpa-chip--${tone} gpa-chip--${size}`}
      title={students ? `Average GPA ${gpa.toFixed(2)} across ${students} graded students (anex.us)` : `Average GPA ${gpa.toFixed(2)}`}
    >
      <b>{gpa.toFixed(2)}</b>
      <small>GPA</small>
    </span>
  );
}

/** GPA by term. One series, so no legend; the first and last points are labelled. */
export function Sparkline({ points }: { points: { term: string; gpa: number }[] }) {
  if (points.length < 2) return null;
  const width = 260;
  const height = 64;
  const pad = 8;
  const values = points.map((point) => point.gpa);
  const low = Math.min(...values, 3) - 0.05;
  const high = Math.max(...values, 4);
  const x = (index: number) => pad + (index / (points.length - 1)) * (width - pad * 2);
  const y = (value: number) => pad + (1 - (value - low) / (high - low)) * (height - pad * 2);
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(point.gpa).toFixed(1)}`).join(' ');
  const first = points[0];
  const last = points[points.length - 1];
  return (
    <figure className="sparkline">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`GPA by term, from ${first.gpa.toFixed(2)} in ${sentenceTerm(first.term)} to ${last.gpa.toFixed(2)} in ${sentenceTerm(last.term)}`}>
        <line className="sparkline__base" x1={pad} x2={width - pad} y1={y(4)} y2={y(4)} />
        <path className="sparkline__line" d={path} />
        {points.map((point, index) => (
          <g key={point.term} className="sparkline__point">
            <circle className="sparkline__hit" cx={x(index)} cy={y(point.gpa)} r={10} />
            <circle className="sparkline__dot" cx={x(index)} cy={y(point.gpa)} r={4} />
            <title>{`${point.term}: ${point.gpa.toFixed(2)}`}</title>
          </g>
        ))}
      </svg>
      <figcaption>
        <span>{sentenceTerm(first.term)}: {first.gpa.toFixed(2)}</span>
        <span>{sentenceTerm(last.term)}: {last.gpa.toFixed(2)}</span>
      </figcaption>
    </figure>
  );
}

export function ProgressRing({ value, max, label }: { value: number; max: number; label: string }) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const share = Math.min(Math.max(value / max, 0), 1);
  return (
    <div className={`ring ${share >= 1 ? 'ring--done' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-label={label}>
      <svg viewBox="0 0 84 84" aria-hidden="true">
        <circle className="ring__track" cx="42" cy="42" r={radius} />
        <circle
          className="ring__fill"
          cx="42"
          cy="42"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - share)}
        />
      </svg>
      <span className="ring__value">
        <b>{value}</b>
        <small>/ {max}</small>
      </span>
    </div>
  );
}

/** Credits in one term against the 9-hour full-time line. */
export function CreditMeter({ credits }: { credits: number }) {
  const share = Math.min(credits / 12, 1);
  const state = credits === 0 ? 'empty' : credits < 9 ? 'light' : credits <= 12 ? 'full' : 'heavy';
  return (
    <div className={`credit-meter credit-meter--${state}`} title={`${credits} credits; 9 is full time for fall and spring`}>
      <div className="credit-meter__track" aria-hidden="true">
        <span className="credit-meter__fill" style={{ width: `${share * 100}%` }} />
        <span className="credit-meter__line" />
      </div>
      <span className="credit-meter__label">{credits} cr</span>
    </div>
  );
}
