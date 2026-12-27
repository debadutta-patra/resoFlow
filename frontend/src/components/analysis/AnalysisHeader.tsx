import type { ReactNode } from 'react';
import { ArrowLeft, CheckCircle2, FileText, Loader2 } from 'lucide-react';
import { formatRunStatus, RUN_STATUS_COLORS } from '../chemex/styles';

interface AnalysisHeaderProps {
  title: string;
  onBack: () => void;
  status: string;
  /** What to call the status, where the usual word does not fit. */
  statusLabel?: string;
  isBusy?: boolean;
  /** Tooltip of the status. */
  statusTitle?: string;
  /** Warnings and facts next to the status. */
  badges?: ReactNode;
  /** Opens the interactive report; left out while there is none. */
  onReport?: () => void;
  /** Settings and buttons of the run. */
  children?: ReactNode;
}

/** The one row above an analysis: its name and status on the left, what to do with it on the right. */
export const AnalysisHeader = ({ title, onBack, status, statusLabel, isBusy = false, statusTitle, badges, onReport, children }: AnalysisHeaderProps) => (
  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
      <div className="flex items-center gap-2.5 min-w-0 max-w-full">
        <button
          type="button"
          onClick={onBack}
          className="p-2 -mr-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-all shrink-0"
          aria-label="Back to project"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight truncate" title={title}>{title}</h1>
      </div>
      <span
        title={statusTitle}
        className={`px-3 py-1 rounded-full text-xs font-bold border flex items-center gap-1.5 whitespace-nowrap ${RUN_STATUS_COLORS[status] || RUN_STATUS_COLORS.NOT_STARTED}`}
      >
        {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
        {!isBusy && status === 'COMPLETED' && <CheckCircle2 className="w-3 h-3" />}
        <span>{formatRunStatus(statusLabel ?? status)}</span>
      </span>
      {badges}
    </div>
    <div className="flex flex-wrap items-center gap-2 [&>button]:whitespace-nowrap">
      {onReport && (
        <button
          type="button"
          onClick={onReport}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-blue-700 dark:text-indigo-300 bg-blue-50 dark:bg-indigo-950/60 hover:bg-blue-100 dark:hover:bg-indigo-900/60 rounded-lg border border-blue-200 dark:border-indigo-800 shadow-sm transition-colors"
        >
          <FileText className="w-4 h-4" />
          Interactive Report
        </button>
      )}
      {children}
    </div>
  </div>
);
