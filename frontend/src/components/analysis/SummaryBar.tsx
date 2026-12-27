import { type ReactNode, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, Loader2, type LucideIcon } from 'lucide-react';
import { downloadFile } from '../../lib/download';

interface SummaryBarProps {
  title: string;
  /** What is shown, and how: next to the title. */
  children?: ReactNode;
  /** Downloads, on the right. */
  actions?: ReactNode;
}

/** First row of a results tab. */
export const SummaryBar = ({ title, children, actions }: SummaryBarProps) => (
  <div className="flex flex-wrap items-center justify-between gap-3 [&_button]:whitespace-nowrap">
    <div className="flex items-center gap-3 flex-wrap">
      <h4 className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-blue-500" />
        {title}
      </h4>
      {children}
    </div>
    <div className="flex items-center gap-2 self-start sm:self-auto">{actions}</div>
  </div>
);

export const summaryInputCls = 'text-xs font-bold bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-200 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 focus:ring-1 focus:ring-blue-500';

/** A labelled setting of the summary row; the control inside takes `summaryInputCls`. */
export const SummaryField = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
    <span className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider">{label}</span>
    {children}
  </label>
);

interface StatisticsToggleProps {
  label: string;
  open: boolean;
  onToggle: () => void;
}

/** Opens the results of Monte Carlo, bootstrap and MCMC runs. */
export const StatisticsToggle = ({ label, open, onToggle }: StatisticsToggleProps) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all border ${
      open
        ? 'bg-purple-600 text-white border-purple-700 shadow-purple-500/20'
        : 'bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
    }`}
    title="Uncertainty and sampling analyses (Monte Carlo / Bootstrap / MCMC)"
  >
    <Activity className="w-3.5 h-3.5" />
    <span>{label}</span>
    {open ? <ChevronUp className="w-3 h-3 ml-0.5" /> : <ChevronDown className="w-3 h-3 ml-0.5" />}
  </button>
);

interface SummaryActionProps {
  icon: LucideIcon;
  onClick: () => void;
  /** The one download with the data. */
  primary?: boolean;
  disabled?: boolean;
  title?: string;
  busy?: boolean;
  children: ReactNode;
}

/** A download button of the summary row. */
export const SummaryAction = ({ icon: Icon, onClick, primary, disabled, title, busy, children }: SummaryActionProps) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled || busy}
    title={title}
    className={`px-3.5 py-1.5 rounded-lg text-[10px] font-bold flex items-center gap-1.5 transition-all border disabled:opacity-50 disabled:cursor-not-allowed ${
      primary
        ? 'bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 text-indigo-800 dark:text-indigo-500 border-indigo-200 dark:border-indigo-800'
        : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-200 border-slate-200 dark:border-slate-700'
    }`}
  >
    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Icon className="w-3.5 h-3.5" />}
    {children}
  </button>
);

interface DownloadActionProps extends Omit<SummaryActionProps, 'onClick' | 'busy'> {
  path: string;
  fileName: string;
  /** Says that the download failed. */
  onError: (message: string) => void;
}

/** Downloads a file that the server makes, which can take a while. */
export const DownloadAction = ({ path, fileName, onError, ...button }: DownloadActionProps) => {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      await downloadFile(path, fileName);
    } catch (err) {
      console.error('Download failed:', err);
      onError(`Could not download ${fileName}. Please check that the analysis has results.`);
    } finally {
      setBusy(false);
    }
  };
  return <SummaryAction {...button} busy={busy} onClick={download} />;
};
