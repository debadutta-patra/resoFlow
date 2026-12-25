import React from 'react';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import type { ResultsView } from '../../hooks/useResultsView';
import type { ChemexResults } from '../../lib/chemexResults';

interface RunProvenanceProps {
  analysisResults: ChemexResults;
  view: ResultsView;
}

/** Engine version, command and seed of the run, folded away by default. */
export const RunProvenance: React.FC<RunProvenanceProps> = ({ analysisResults, view }) => {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs">
      <button
        type="button"
        onClick={() => view.setShowProvenance(prev => !prev)}
        className="w-full p-3 flex items-center justify-between text-xs font-bold text-slate-900 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-slate-900 dark:text-slate-200" />
          <span>Run Provenance & Execution Details</span>
        </div>
        {view.showProvenance ? <ChevronUp className="w-4 h-4 text-slate-900 dark:text-slate-200" /> : <ChevronDown className="w-4 h-4 text-slate-900 dark:text-slate-200" />}
      </button>
      {view.showProvenance && (
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 text-xs font-mono space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-900 dark:text-slate-200">
            <div><strong className="text-slate-900 dark:text-slate-200 font-sans">ChemEx Version:</strong> {analysisResults.provenance.chemex_version || '2026.6.1'}</div>
            <div><strong className="text-slate-900 dark:text-slate-200 font-sans">Execution Date:</strong> {analysisResults.provenance.date || '—'}</div>
            <div className="sm:col-span-2"><strong className="text-slate-900 dark:text-slate-200 font-sans">Command:</strong> {analysisResults.provenance.command || 'chemex fit'}</div>
            {analysisResults.provenance.root_seed && (
              <div><strong className="text-slate-900 dark:text-slate-200 font-sans">Root Seed:</strong> {analysisResults.provenance.root_seed}</div>
            )}
            {analysisResults.provenance.git_commit && (
              <div><strong className="text-slate-900 dark:text-slate-200 font-sans">Git Commit:</strong> {analysisResults.provenance.git_commit}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
