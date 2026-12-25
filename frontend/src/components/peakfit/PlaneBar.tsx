/** Chooses the plane every value and plot of the results refers to. */
import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { planeValue, type PlaneAxis } from '../../lib/peakFitResults';

const STEP =
  'p-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed';

interface Props {
  plane: number;
  count: number;
  axis?: PlaneAxis;
  onChange: (plane: number) => void;
}

const PlaneBar: React.FC<Props> = ({ plane, count, axis, onChange }) => {
  const value = planeValue(plane, axis);
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
      <span className="text-sm font-semibold text-slate-900 dark:text-slate-200">Plane</span>
      <button type="button" aria-label="Previous plane" className={STEP} disabled={plane <= 0} onClick={() => onChange(plane - 1)}>
        <ChevronLeft className="w-4 h-4" />
      </button>
      <input
        type="range"
        aria-label="Plane"
        aria-valuetext={value ? `${plane}, ${value}` : String(plane)}
        min={0}
        max={count - 1}
        value={plane}
        onChange={event => onChange(Number(event.target.value))}
        className="flex-1 min-w-[10rem] accent-blue-600"
      />
      <button type="button" aria-label="Next plane" className={STEP} disabled={plane >= count - 1} onClick={() => onChange(plane + 1)}>
        <ChevronRight className="w-4 h-4" />
      </button>
      <span className="min-w-[11rem] text-sm text-slate-900 dark:text-slate-200 tabular-nums">
        <strong className="font-semibold">{plane}</strong> of 0–{count - 1}
        {value && ` · ${value}`}
      </span>
    </div>
  );
};

export default PlaneBar;
