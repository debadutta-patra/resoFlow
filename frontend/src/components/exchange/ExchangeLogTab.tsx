import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { ExchangeAnalysis } from './types';

interface ExchangeLogTabProps {
  analysis: ExchangeAnalysis;
  logs: string;
  logContainerRef: React.RefObject<HTMLDivElement | null>;
  fetchLogs: () => Promise<void>;
}

/** Output of the engine, refreshed while the fit runs. */
export const ExchangeLogTab: React.FC<ExchangeLogTabProps> = ({
  analysis, logs, logContainerRef, fetchLogs,
}) => {
  return (
    <div className="space-y-4 animate-in fade-in">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 font-mono text-xs overflow-hidden flex flex-col h-[600px]">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800 mb-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="text-emerald-800 dark:text-emerald-500 font-bold uppercase tracking-widest flex items-center gap-2">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>{analysis.status}</span>
            </span>
            <span className="text-slate-900 dark:text-slate-200">•</span>
            <span className="text-slate-900 dark:text-slate-200">UUID: {analysis.analysis_uuid}</span>
          </div>
          <button
            onClick={fetchLogs}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-900 dark:text-slate-200 rounded-lg transition-colors"
            title="Refresh logs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div ref={logContainerRef} className="flex-1 overflow-y-auto space-y-1 text-slate-900 dark:text-slate-200 pr-2 custom-scrollbar-terminal">
          <pre className="whitespace-pre-wrap leading-relaxed">
            {logs || '> Waiting for ChemEx logs...'}
          </pre>
        </div>
      </div>
    </div>
  );
};
