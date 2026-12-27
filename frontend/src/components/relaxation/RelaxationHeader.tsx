import React from 'react';
import { Activity as ActivityIcon, Play, X } from 'lucide-react';
import type { RelaxationAnalysis } from './types';

interface RelaxationHeaderProps {
  onClose?: () => void;
  currentAnalysis: RelaxationAnalysis;
  isLoading: boolean;
  setShowRerunWarning: React.Dispatch<React.SetStateAction<boolean>>;
  handleRunAnalysis: () => Promise<void>;
  handleRestoreAnalysis: () => Promise<void>;
}

/** Name and status of the analysis, with the run, restore and close buttons. */
export const RelaxationHeader: React.FC<RelaxationHeaderProps> = ({
  onClose, currentAnalysis, isLoading, setShowRerunWarning, handleRunAnalysis,
  handleRestoreAnalysis,
}) => {
  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between transition-colors">
      <div className="flex items-center space-x-5">
        <div className={`p-4 rounded-2xl ${currentAnalysis.status === 'COMPLETED' || currentAnalysis.status === 'COMPLETED_WITH_ERRORS' ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-800 dark:text-emerald-700' : 'bg-blue-50 dark:bg-indigo-900/20 text-blue-700 dark:text-blue-500'}`}>
          <ActivityIcon className="w-7 h-7" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">{currentAnalysis.name}</h2>
          <div className="flex items-center space-x-3 mt-1.5">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest bg-slate-100 dark:bg-slate-700/50 px-2 py-0.5 rounded-md">{currentAnalysis.analysis_type} Analysis</span>
            <span className="text-slate-900 dark:text-slate-200">/</span>
            <div className="flex items-center px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
              {currentAnalysis.status === 'RUNNING' && <div className="animate-spin rounded-full h-2 w-2 border-b-2 border-blue-600 mr-2"></div>}
              <span className={`text-[10px] font-black uppercase tracking-tighter ${currentAnalysis.status === 'COMPLETED' ? 'text-emerald-800 dark:text-emerald-700' : currentAnalysis.status === 'COMPLETED_WITH_ERRORS' ? 'text-amber-800 dark:text-amber-700' : currentAnalysis.status === 'FAILED' ? 'text-red-500' : 'text-blue-700 dark:text-blue-500'}`}>
                  {currentAnalysis.status}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center space-x-3">
        {currentAnalysis.has_backup && (
          <button
              onClick={handleRestoreAnalysis}
              disabled={isLoading}
              className="flex items-center px-6 py-3 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/30 text-blue-700 dark:text-blue-500 rounded-xl text-xs font-black uppercase tracking-widest transition-all"
              title="Restore previous run from backup"
          >
              <ActivityIcon className="w-4 h-4 mr-2" />
              Restore Backup
          </button>
        )}

        {currentAnalysis.status === 'COMPLETED' || currentAnalysis.status === 'COMPLETED_WITH_ERRORS' || currentAnalysis.status === 'FAILED' ? (
          <button
            onClick={() => setShowRerunWarning(true)}
            disabled={isLoading || currentAnalysis.spectra.length === 0}
            className="flex items-center px-8 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-lg shadow-indigo-600/20 text-xs font-black uppercase tracking-widest transition-all group active:scale-95"
          >
            <Play className="w-4 h-4 mr-2" />
            Rerun Analysis
          </button>
        ) : (
          <button
            onClick={handleRunAnalysis}
            disabled={isLoading || currentAnalysis.spectra.length === 0}
            className="flex items-center px-8 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-lg shadow-indigo-600/20 text-xs font-black uppercase tracking-widest transition-all group active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {currentAnalysis.status === 'RUNNING' ? (
              <>
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                Running...
              </>
            ) : (
              <>
                <Play className="w-4 h-4 mr-2" />
                Run Analysis
              </>
            )}
          </button>
        )}

        {onClose && (
          <button
              onClick={onClose}
              className="p-3 text-slate-900 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-all"
          >
              <X className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>
  );
};
