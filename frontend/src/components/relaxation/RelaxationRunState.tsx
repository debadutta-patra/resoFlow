import React from 'react';
import { Activity as ActivityIcon, AlertCircle, Clock } from 'lucide-react';
import type { RelaxationAnalysis } from './types';

interface RelaxationRunStateProps {
  setActiveTab: React.Dispatch<React.SetStateAction<"results" | "info" | "params" | "log">>;
  currentAnalysis: RelaxationAnalysis;
  isLoading: boolean;
  workers: number;
  setShowRerunWarning: React.Dispatch<React.SetStateAction<boolean>>;
  handleRunAnalysis: () => Promise<void>;
}

/** Shown while there are no results: the run failed, is active, or has not started. */
export const RelaxationRunState: React.FC<RelaxationRunStateProps> = ({
  setActiveTab, currentAnalysis, isLoading, workers, setShowRerunWarning, handleRunAnalysis,
}) => {
  return (
    currentAnalysis.status === 'FAILED' ? (
        <div className="text-center py-16 px-6 bg-rose-50/50 dark:bg-rose-950/20 rounded-[3rem] border-2 border-dashed border-rose-200 dark:border-rose-900/50 max-w-2xl mx-auto shadow-sm animate-in fade-in">
            <div className="w-20 h-20 bg-rose-100 dark:bg-rose-900/40 rounded-full flex items-center justify-center mx-auto mb-6 shadow-inner text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-10 h-10" />
            </div>
            <h3 className="text-2xl font-black text-slate-900 dark:text-white mb-2">Analysis Execution Failed</h3>
            <p className="text-rose-600 dark:text-rose-400 font-semibold text-sm max-w-lg mx-auto leading-relaxed bg-white dark:bg-slate-900 px-4 py-3 rounded-xl border border-rose-200 dark:border-rose-800 shadow-sm mt-3">
                {currentAnalysis.error_message || "The fitting engine encountered an error while processing relaxation data."}
            </p>

            <div className="mt-6 text-left max-w-md mx-auto bg-slate-100/70 dark:bg-slate-800/60 p-4 rounded-xl text-xs text-slate-900 dark:text-slate-200 space-y-1.5 border border-slate-200/60 dark:border-slate-700/60">
                <p className="font-bold text-slate-900 dark:text-slate-200 mb-1">Troubleshooting suggestions:</p>
                <p>• Ensure the reference spectrum has completed peak-fitting with valid assignments.</p>
                <p>• For R1/T1: Ensure a valid VD List (variable delays) is configured in Spectra settings.</p>
                <p>• For R2/T2: Ensure VC List (loop counts) and Delay are configured in Spectra settings.</p>
                <p>• Verify that delay count matches the number of planes in pseudo-3D spectra.</p>
            </div>

            <div className="mt-8 flex items-center justify-center gap-4">
                <button
                    onClick={() => setActiveTab('log')}
                    className="px-6 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 text-slate-900 dark:text-slate-200 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 shadow-sm transition-all"
                >
                    View Analysis Log
                </button>
                <button
                    onClick={() => setShowRerunWarning(true)}
                    className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md shadow-indigo-600/20 transition-all active:scale-95"
                >
                    Rerun Analysis
                </button>
            </div>
        </div>
    ) : currentAnalysis.status === 'RUNNING' ? (
        <div className="text-center py-24 bg-slate-50 dark:bg-slate-900/50 rounded-[4rem] border-4 border-dashed border-slate-200 dark:border-slate-800">
            <div className="w-24 h-24 bg-white dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-8 shadow-xl">
                <Clock className="w-12 h-12 text-blue-700 animate-pulse" />
            </div>
            <h3 className="text-2xl font-black text-slate-900 dark:text-white mb-4">Fitting Engine Active</h3>
            <p className="text-slate-900 dark:text-slate-200 text-sm max-w-sm mx-auto leading-relaxed">
                The high-performance calculation engine is currently processing your relaxation data.
                <br/><span className="mt-2 block font-bold text-blue-700 dark:text-indigo-500 uppercase tracking-widest text-[10px]">Parallel Workers: {workers}</span>
            </p>
            <div className="mt-10 flex justify-center space-x-2">
                <div className="w-2 h-2 bg-blue-500 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
                <div className="w-2 h-2 bg-blue-500 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                <div className="w-2 h-2 bg-blue-500 rounded-full animate-bounce"></div>
            </div>
        </div>
    ) : (
        <div className="text-center py-24 bg-slate-50 dark:bg-slate-900/50 rounded-[4rem] border-4 border-dashed border-slate-200 dark:border-slate-800">
            <div className="w-24 h-24 bg-white dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-8 shadow-xl text-indigo-800 dark:text-indigo-700">
                <ActivityIcon className="w-12 h-12" />
            </div>
            <h3 className="text-2xl font-black text-slate-900 dark:text-white mb-3">Analysis Ready</h3>
            <p className="text-slate-900 dark:text-slate-200 text-sm max-w-sm mx-auto leading-relaxed mb-8">
                Spectra are selected. Click "Run Analysis" to start the relaxation fitting job.
            </p>
            <button
                onClick={handleRunAnalysis}
                disabled={isLoading || currentAnalysis.spectra.length === 0}
                className="px-8 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-lg shadow-indigo-600/20 text-xs font-black uppercase tracking-widest transition-all"
            >
                Run Analysis
            </button>
        </div>
    )
  );
};
