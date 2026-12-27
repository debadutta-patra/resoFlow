import { AlertTriangle } from 'lucide-react';

const Loading = ({ what }: { what: string }) => (
  <p role="status" className="py-12 text-center text-sm text-slate-900 dark:text-slate-200">Loading the {what}…</p>
);

export const LoadingResults = () => <Loading what="results" />;

/** In place of a step that takes its first values from the saved setup, which a link can open before it is there. */
export const LoadingSetup = () => <Loading what="saved setup" />;

/** Shown in place of the results while there are none. `isLoading`: the server has not answered yet, so there may be some. */
export const NoResults = ({ runLabel, isLoading = false }: { runLabel: string; isLoading?: boolean }) => isLoading ? <LoadingResults /> : (
  <div className="p-12 text-center bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-900 dark:text-slate-200">
    <p className="font-semibold text-sm">No fit results found.</p>
    <p className="text-xs mt-1">Press {runLabel} above to fit the data; Logs tells how the last run went.</p>
  </div>
);

/** Above the results of a run that ended with warnings. */
export const CompletedWithWarnings = ({ message }: { message: string }) => (
  <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 flex items-start gap-3">
    <AlertTriangle className="w-5 h-5 text-amber-800 dark:text-amber-400 shrink-0 mt-0.5" />
    <div>
      <div className="font-semibold text-amber-900 dark:text-amber-400 text-sm">
        Fit completed with warnings / post-processing issues
      </div>
      <div className="text-xs text-amber-800 dark:text-amber-400 mt-1">{message}</div>
    </div>
  </div>
);
