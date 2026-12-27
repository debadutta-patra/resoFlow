import type { ReactNode } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import { type Step, StepBar } from './StepBar';

interface AnalysisCardProps<Id extends string> {
  error: string;
  onDismissError: () => void;
  /** Buttons that help with the error. */
  errorActions?: ReactNode;
  message: string;
  steps: Step<Id>[];
  active: Id;
  children: ReactNode;
}

/** Messages of the page, and the card that holds the step bar and the open step. */
export function AnalysisCard<Id extends string>({ error, onDismissError, errorActions, message, steps, active, children }: AnalysisCardProps<Id>) {
  return (
    <>
      {error && (
        <div role="alert" className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl text-red-700 dark:text-red-500 text-sm flex items-start gap-2 whitespace-pre-line">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="flex-1 min-w-0">{error}</div>
          {errorActions}
          <button type="button" onClick={onDismissError} aria-label="Dismiss" className="hover:opacity-75">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {message && (
        <div role="status" className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-emerald-800 dark:text-emerald-500 text-sm flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}
      <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm flex flex-col min-h-[600px]">
        <StepBar steps={steps} active={active} />
        <div className="flex-1 p-4 overflow-x-hidden">{children}</div>
      </div>
    </>
  );
}
