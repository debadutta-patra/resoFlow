/**
 * Mapping Controls - Chain selection, offset, auto-offset, all-chains toggle.
 */

import React from 'react';
import type { ViewerSettings, MatchReport } from '../../lib/structureViewer';

interface MappingControlsProps {
  settings: ViewerSettings;
  matchReport: MatchReport | null;
  chains: string[];
  onChainChange: (chain: string) => void;
  onOffsetChange: (offset: number) => void;
  onAllChainsChange: (all: boolean) => void;
  onAutoOffset: () => void;
  isAutoOffsetLoading: boolean;
}

export const MappingControls: React.FC<MappingControlsProps> = ({
  settings,
  matchReport,
  chains,
  onChainChange,
  onOffsetChange,
  onAllChainsChange,
  onAutoOffset,
  isAutoOffsetLoading,
}) => {
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-4">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Residue Mapping</h3>
      
      {/* Chain Selector */}
      <div>
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
          Chain
        </label>
        <select
          value={settings.chain}
          onChange={e => onChainChange(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
        >
          {chains.map(chain => (
            <option key={chain} value={chain}>
              Chain {chain}
            </option>
          ))}
        </select>
      </div>
      
      {/* Offset */}
      <div>
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
          Residue Number Offset
        </label>
        <div className="flex items-center gap-2">
          <input
            type="number"
            value={settings.offset}
            onChange={e => onOffsetChange(parseInt(e.target.value) || 0)}
            className="w-24 px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
            min="-500"
            max="500"
          />
          <span className="text-sm text-slate-500">
            (NMR residue + offset = Structure residue)
          </span>
        </div>
      </div>
      
      {/* All Chains Toggle */}
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.all_chains}
            onChange={e => onAllChainsChange(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span className="text-sm text-slate-700 dark:text-slate-300">
            Map to all chains (homo-oligomers)
          </span>
        </label>
      </div>
      
      {/* Auto Offset */}
      <div>
        <button
          onClick={onAutoOffset}
          disabled={isAutoOffsetLoading}
          className="w-full px-4 py-2 text-sm font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {isAutoOffsetLoading ? (
            <>
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              Detecting...
            </>
          ) : (
            <>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
              Auto-detect Offset
            </>
          )}
        </button>
        <p className="mt-1 text-xs text-slate-500">
          Matches residue types between NMR sequence and structure to find best offset.
        </p>
      </div>
      
      {/* Match Report */}
      {matchReport && (
        <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-1">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Match Report</p>
          <div className="grid grid-cols-2 gap-1 text-xs">
            <span className="text-slate-500">NMR Residues:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.total_nmr}</span>
            <span className="text-slate-500">Structure Residues:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.total_struct}</span>
            <span className="text-slate-500">Mapped:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.matched}</span>
            <span className="text-slate-500">Type Matches:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.type_matches}</span>
            <span className="text-slate-500">Offset Used:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.offset_used >= 0 ? '+' : ''}{matchReport.offset_used}</span>
            <span className="text-slate-500">All Chains:</span>
            <span className="text-slate-900 dark:text-white">{matchReport.all_chains ? 'Yes' : 'No'}</span>
          </div>
          {matchReport.unmatched_nmr.length > 0 && (
            <div className="text-xs text-amber-600 dark:text-amber-400">
              Unmatched NMR: {matchReport.unmatched_nmr.slice(0, 10).join(', ')}
              {matchReport.unmatched_nmr.length > 10 && '...'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default MappingControls;