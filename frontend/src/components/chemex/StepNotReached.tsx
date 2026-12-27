import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface StepNotReachedProps {
  selectedStep: string;
}

/** Shown for a planned step that the run never got to. */
export const StepNotReached: React.FC<StepNotReachedProps> = ({ selectedStep }) => {
  return (
    <div className="p-12 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
      <div className="w-12 h-12 mx-auto rounded-full bg-amber-50 dark:bg-amber-950/50 flex items-center justify-center text-amber-800 dark:text-amber-700">
        <AlertTriangle className="w-6 h-6" />
      </div>
      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-200">
        Step '{selectedStep}' was not reached
      </h4>
      <p className="text-xs text-slate-900 dark:text-slate-200 max-w-md mx-auto">
        This step was planned in the method configuration, but the fit was interrupted or halted before this step was executed. No parameters or curves were written to disk for this step.
      </p>
    </div>
  );
};
