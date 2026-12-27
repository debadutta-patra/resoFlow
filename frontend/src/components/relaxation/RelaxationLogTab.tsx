import React from 'react';
import { Check, Copy } from 'lucide-react';
import type { RelaxationAnalysis } from './types';

interface RelaxationLogTabProps {
  currentAnalysis: RelaxationAnalysis;
  logs: string;
  copiedLogs: boolean;
  handleCopyLogs: () => void;
}

/** Output of the fitting run. */
export const RelaxationLogTab: React.FC<RelaxationLogTabProps> = ({
  currentAnalysis, logs, copiedLogs, handleCopyLogs,
}) => {
  return (
    <div className="animate-in slide-in-from-bottom-2 duration-500">
        <div className="bg-slate-900 rounded-[2.5rem] p-10 font-mono text-sm overflow-hidden border border-slate-800 shadow-2xl relative">
            <div className="flex items-center justify-between mb-8 border-b border-slate-800 pb-6">
                <div className="flex items-center space-x-4">
                    <div className={`w-3 h-3 rounded-full ${currentAnalysis.status === 'RUNNING' ? 'bg-amber-500 animate-pulse' : currentAnalysis.status === 'FAILED' ? 'bg-rose-500' : 'bg-emerald-500'}`}></div>
                    <span className="text-slate-900 dark:text-slate-200 text-xs font-bold uppercase tracking-wider">
                        {currentAnalysis.analysis_type} Relaxation Log
                    </span>
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${currentAnalysis.status === 'COMPLETED' ? 'bg-emerald-900/50 text-emerald-800 dark:text-emerald-500' : currentAnalysis.status === 'FAILED' ? 'bg-rose-900/50 text-rose-400' : 'bg-blue-900/50 text-blue-700 dark:text-blue-500'}`}>
                        {currentAnalysis.status}
                    </span>
                </div>
                <div className="flex items-center space-x-3">
                    {logs && (
                        <button
                            onClick={handleCopyLogs}
                            className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-900 dark:text-slate-200 rounded-lg text-xs flex items-center gap-1.5 transition-colors"
                        >
                            {copiedLogs ? <Check className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedLogs ? 'Copied' : 'Copy Log'}</span>
                        </button>
                    )}
                    <span className="text-emerald-500/40 text-[10px] font-black tracking-[0.2em] flex items-center">
                        <div className="w-1 h-1 bg-emerald-500 rounded-full mr-3 animate-ping"></div>
                        STREAMING_STDOUT
                    </span>
                </div>
            </div>

            {currentAnalysis.error_message && (
                <div className="mb-6 p-4 bg-rose-950/40 border border-rose-800/60 rounded-xl text-rose-300 text-xs font-mono">
                    <span className="font-bold text-rose-400">Error: </span>
                    {currentAnalysis.error_message}
                </div>
            )}

            <div className="max-h-[500px] overflow-y-auto custom-scrollbar-terminal pr-6">
                <pre className="text-emerald-500/80 leading-loose whitespace-pre-wrap">
                    {logs || (currentAnalysis.status === 'PENDING' || currentAnalysis.status === 'NOT_STARTED' ? "> Machine ready.\n> Waiting for user analysis execution... " : `> Job: ${currentAnalysis.analysis_uuid}\n> Waiting for log output...`)}
                </pre>
                {currentAnalysis.status === 'RUNNING' && (
                    <div className="mt-6 flex items-center text-slate-900 dark:text-slate-200 font-bold italic">
                        <span className="animate-pulse mr-3 text-emerald-800 dark:text-emerald-700">_</span>
                        <span className="text-xs uppercase tracking-widest">Fitting peaks in parallel via Celery worker...</span>
                    </div>
                )}
            </div>
        </div>
    </div>
  );
};
