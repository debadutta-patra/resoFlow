import React from 'react';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import type { ResultsView } from '../../hooks/useResultsView';
import type { RunProvenanceRecord } from '../../lib/chemexResults';

interface RunProvenanceProps {
  provenance: RunProvenanceRecord;
  view: Pick<ResultsView, 'showProvenance' | 'setShowProvenance'>;
}

const NOT_RECORDED = 'not recorded';

const formatDate = (iso: string | null | undefined) => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : NOT_RECORDED;
};

/** The arguments as one line that a shell reads back as the same arguments. */
const formatCommand = (args: string[] | undefined) =>
  args?.length ? args.map(a => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(' ') : NOT_RECORDED;

/** Engine version, date, command and seeds of the run, folded away by default. */
export const RunProvenance: React.FC<RunProvenanceProps> = ({ provenance, view }) => {
  const seeds = Object.entries(provenance.root_seeds ?? {});
  const Chevron = view.showProvenance ? ChevronUp : ChevronDown;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <button
        type="button"
        aria-expanded={view.showProvenance}
        onClick={() => view.setShowProvenance(prev => !prev)}
        className="w-full p-3 flex items-center justify-between text-xs font-bold text-slate-900 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-slate-900 dark:text-slate-200" />
          <span>Run Provenance & Execution Details</span>
        </div>
        <Chevron className="w-4 h-4 text-slate-900 dark:text-slate-200" />
      </button>
      {view.showProvenance && (
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 text-xs font-mono">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-900 dark:text-slate-200">
            <div><strong className="font-sans">ChemEx Version:</strong> {provenance.chemex_version || NOT_RECORDED}</div>
            <div><strong className="font-sans">Execution Date:</strong> {formatDate(provenance.created_at_utc)}</div>
            <div className="sm:col-span-2 break-all"><strong className="font-sans">Command:</strong> {formatCommand(provenance.arguments)}</div>
            {seeds.length > 0 && (
              <div className="sm:col-span-2"><strong className="font-sans">Random Seeds:</strong> {seeds.map(([step, seed]) => `${step}: ${seed}`).join(', ')}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
