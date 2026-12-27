import { Fragment, type ReactNode, useEffect, useId, useRef } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, Circle, Loader2 } from 'lucide-react';
import type { StepState, StepStatus } from '../../lib/analysisSteps';

export interface Step<Id extends string = string> extends StepStatus {
  id: Id;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** There is nothing to open yet. */
  disabled?: boolean;
}

const NOTE_COLORS: Record<StepState, string> = {
  done: 'text-emerald-800 dark:text-emerald-500',
  warn: 'text-amber-800 dark:text-amber-400',
  todo: 'text-slate-700 dark:text-slate-300',
  busy: 'text-blue-700 dark:text-blue-500',
  blocked: 'text-slate-700 dark:text-slate-300',
};

const NOTE_ICONS: Record<StepState, typeof Circle> = {
  done: CheckCircle2,
  warn: AlertTriangle,
  todo: Circle,
  busy: Loader2,
  blocked: Circle,
};

/** The picture of a step. */
export const StepIcon = ({ src }: { src: string }) => (
  <img
    src={src}
    className="w-7 h-7 min-w-[28px] aspect-square object-cover rounded-lg shrink-0 shadow-sm border border-slate-200 dark:border-slate-700"
    alt=""
  />
);

interface StepBarProps<Id extends string> {
  steps: Step<Id>[];
  active: Id;
}

/** The steps of an analysis across the top of its card: how far each one is, and which comes next. */
export function StepBar<Id extends string>({ steps, active }: StepBarProps<Id>) {
  const bar = useRef<HTMLElement>(null);
  const noteId = useId();
  const dense = steps.length > 6;

  // On a narrow screen the bar scrolls sideways: keep the open step in view.
  useEffect(() => {
    const nav = bar.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current]');
    if (nav && current) nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
  }, [active]);

  return (
    <nav
      ref={bar}
      aria-label="Analysis steps"
      className="relative flex items-stretch gap-1 p-2 overflow-x-auto border-b border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/10"
    >
      {steps.map(({ id, label, icon, note, state, next, hint, disabled, onClick }, i) => {
        const NoteIcon = NOTE_ICONS[state];
        return (
          <Fragment key={id}>
            {i > 0 && <ChevronRight className="w-3.5 h-3.5 self-center shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />}
            <button
              type="button"
              onClick={onClick}
              disabled={disabled}
              title={hint}
              aria-label={label}
              aria-describedby={`${noteId}-${id}`}
              aria-current={active === id ? 'step' : undefined}
              className={`shrink-0 xl:shrink xl:min-w-0 flex items-center py-2 rounded-xl border text-left whitespace-nowrap transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                dense ? 'flex-auto gap-2 px-2' : 'flex-1 gap-2 px-2 xl:gap-3 xl:px-3'
              } ${
                active === id
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-500 shadow-sm border-blue-200 dark:border-blue-800'
                  : 'border-transparent text-slate-900 dark:text-slate-200 enabled:hover:bg-slate-100 dark:enabled:hover:bg-slate-800/50'
              } disabled:cursor-not-allowed`}
            >
              <span className={state === 'blocked' ? 'opacity-50' : undefined}>{icon}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  {label}
                  {next && (
                    <span aria-hidden className="px-1.5 rounded-full border text-[9px] leading-4 font-extrabold uppercase tracking-wider bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-700">
                      Next
                    </span>
                  )}
                </span>
                <span id={`${noteId}-${id}`} className={`flex items-center gap-1 text-[11px] font-medium ${NOTE_COLORS[state]}`}>
                  <NoteIcon aria-hidden className={`w-3 h-3 shrink-0 ${state === 'busy' ? 'animate-spin' : ''} ${state === 'blocked' ? 'opacity-50' : ''}`} />
                  <span className="truncate">{note}</span>
                  {next && <span className="sr-only">, next step</span>}
                </span>
              </span>
            </button>
          </Fragment>
        );
      })}
    </nav>
  );
}
