import React from 'react';
import { AlertCircle, X } from 'lucide-react';

interface RerunDialogProps {
  isLoading: boolean;
  error: string;
  setShowRerunWarning: React.Dispatch<React.SetStateAction<boolean>>;
  handleRunAnalysis: () => Promise<void>;
}

/** Asks before a new run replaces the current results. */
export const RerunDialog: React.FC<RerunDialogProps> = ({
  isLoading, error, setShowRerunWarning, handleRunAnalysis,
}) => {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="bg-white dark:bg-slate-800 rounded-3xl p-8 max-w-md w-full shadow-2xl border border-slate-200 dark:border-slate-700 animate-in zoom-in-95 duration-300 relative">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center space-x-4">
            <div className="p-3 bg-amber-50 dark:bg-amber-900/20 rounded-2xl text-amber-800">
              <AlertCircle className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white">Rerun Analysis?</h3>
          </div>
          <button
            onClick={() => setShowRerunWarning(false)}
            className="p-2 text-slate-900 dark:text-slate-200 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/50 rounded-xl transition-colors"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl flex items-start space-x-3 text-red-700 dark:text-red-500 text-sm animate-in shake shadow-sm">
            <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <div className="flex-1 font-medium leading-relaxed">{error}</div>
          </div>
        )}

        <p className="text-slate-900 dark:text-slate-200 mb-8 leading-relaxed">
          This will overwrite your current results with a new run. A backup of the current results will be created, but any older backups will be permanently deleted.
        </p>
        <div className="flex items-center space-x-4">
          <button
            onClick={() => setShowRerunWarning(false)}
            className="flex-1 px-6 py-3 font-bold text-slate-900 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl transition-all"
          >
            Cancel
          </button>
          <button
            onClick={handleRunAnalysis}
            disabled={isLoading}
            className="flex-1 px-6 py-3 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold rounded-xl shadow-lg shadow-amber-600/20 transition-all flex items-center justify-center space-x-2"
          >
            {isLoading && <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-1"></div>}
            <span>{isLoading ? 'Starting...' : 'Start Rerun'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
