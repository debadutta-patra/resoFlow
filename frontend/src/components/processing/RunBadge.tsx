import { describeRun, type ProcessingRun, type RunTone } from '../../lib/processing';

const TONES: Record<RunTone, string> = {
  neutral:
    'bg-slate-100 dark:bg-slate-900/40 text-slate-900 dark:text-slate-200 border-slate-200 dark:border-slate-700',
  busy: 'bg-blue-50 dark:bg-indigo-900/30 text-blue-700 dark:text-indigo-500 border-blue-200 dark:border-indigo-800',
  good: 'bg-emerald-50 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-500 border-emerald-200 dark:border-emerald-800',
  bad: 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-500 border-red-200 dark:border-red-800',
};

export default function RunBadge({ run }: { run: ProcessingRun }) {
  const { text, tone } = describeRun(run);
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full border text-xs font-medium whitespace-nowrap ${TONES[tone]}`}
    >
      {tone === 'busy' && (
        <span
          aria-hidden
          className="animate-spin rounded-full h-3 w-3 border-b-2 border-current motion-reduce:animate-none"
        />
      )}
      {text}
    </span>
  );
}
