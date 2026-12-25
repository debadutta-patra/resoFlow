import React from 'react';
import { Check, Copy, Download, Loader2 } from 'lucide-react';
import type { RunProgress } from '../../lib/runProgress';

interface RunLogPanelProps {
  analysis: { name: string };
  status: string;
  isRunning: boolean;
  logs: string;
  copyFeedback: boolean;
  setCopyFeedback: React.Dispatch<React.SetStateAction<boolean>>;
  progressInfo: RunProgress | null;
  logRef: React.RefObject<HTMLPreElement | null>;
}

/** Live output of a ChemEx run, with its progress and buttons to copy or download it. */
export const RunLogPanel: React.FC<RunLogPanelProps> = ({
  analysis, status, isRunning, logs, copyFeedback, setCopyFeedback, progressInfo, logRef,
}) => {
  return (
    <div className="space-y-3 animate-in fade-in">
      {(status === 'RUNNING' || isRunning) && progressInfo && (
        <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/80 rounded-xl p-3.5 space-y-2 shadow-2xs">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700 dark:text-blue-500" />
              <span className="font-bold text-blue-900 dark:text-blue-500">
                {progressInfo.message || progressInfo.stage || "Fitting in progress..."}
              </span>
            </div>
            {progressInfo.percent !== undefined && (
              <span className="font-mono font-extrabold text-blue-800 dark:text-blue-500">
                {progressInfo.percent.toFixed(1)}%
              </span>
            )}
          </div>
          {progressInfo.percent !== undefined && (
            <div className="w-full bg-blue-200/60 dark:bg-blue-900/50 rounded-full h-2 overflow-hidden">
              <div
                className="bg-blue-600 dark:bg-blue-500 h-2 rounded-full transition-all duration-300 ease-out"
                style={{ width: `${Math.min(100, Math.max(0, progressInfo.percent))}%` }}
              />
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between bg-slate-100 dark:bg-slate-800/80 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${status === 'RUNNING' ? 'bg-emerald-500 animate-ping' : status === 'COMPLETED' ? 'bg-emerald-500' : status === 'FAILED' ? 'bg-rose-500' : 'bg-slate-400'}`} />
          <span className="font-semibold text-slate-900 dark:text-slate-200">
            {status === 'RUNNING' ? 'Live Execution Logs' : 'Process Execution Log'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              navigator.clipboard.writeText(logs);
              setCopyFeedback(true);
              setTimeout(() => setCopyFeedback(false), 2000);
            }}
            disabled={!logs}
            className="flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-slate-700 hover:bg-slate-50 dark:hover:bg-slate-600 text-slate-900 dark:text-slate-200 font-medium rounded-md border border-slate-200 dark:border-slate-600 transition-colors disabled:opacity-50"
            title="Copy logs to clipboard"
          >
            {copyFeedback ? <Check className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copyFeedback ? 'Copied!' : 'Copy'}</span>
          </button>
          <button
            onClick={() => {
              const blob = new Blob([logs], { type: 'text/plain' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `chemex_${analysis.name}_${new Date().toISOString().slice(0, 10)}.log`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            disabled={!logs}
            className="flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-slate-700 hover:bg-slate-50 dark:hover:bg-slate-600 text-slate-900 dark:text-slate-200 font-medium rounded-md border border-slate-200 dark:border-slate-600 transition-colors disabled:opacity-50"
            title="Download full log file"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </button>
        </div>
      </div>
      <pre
        ref={logRef}
        className="bg-slate-950 text-emerald-400 text-xs font-mono p-4 rounded-xl overflow-auto max-h-[600px] min-h-[400px] whitespace-pre-wrap border border-slate-800 shadow-inner"
      >
        {logs || 'No logs available yet. Click "Run ChemEx" to start fitting and stream real-time logs.'}
      </pre>
    </div>
  );
};
