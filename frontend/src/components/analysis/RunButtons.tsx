import { Loader2, Play, RotateCcw } from 'lucide-react';
import { btnPrimary } from '../chemex/styles';

interface RunButtonProps {
  label: string;
  isBusy: boolean;
  /** Why no run can start; also the tooltip of the disabled button. */
  blocked: string | null;
  title: string;
  onRun: () => void;
}

/** Starts the run, at the right end of the header row. */
export const RunButton = ({ label, isBusy, blocked, title, onRun }: RunButtonProps) => (
  <button
    type="button"
    onClick={onRun}
    disabled={blocked !== null || isBusy}
    title={blocked ?? title}
    className={`${btnPrimary} flex items-center gap-1`}
  >
    {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
    <span>{isBusy ? 'Running...' : label}</span>
  </button>
);

/** Brings the results of the previous run back. */
export const RestoreResultsButton = ({ disabled, title, onRestore }: { disabled: boolean; title: string; onRestore: () => void }) => (
  <button
    type="button"
    onClick={onRestore}
    disabled={disabled}
    className="flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 dark:text-amber-700 text-xs font-bold rounded-lg border border-amber-200 dark:border-amber-300 transition-all disabled:opacity-50"
    title={title}
  >
    <RotateCcw size={13} />
    <span>Restore previous results</span>
  </button>
);
