/**
 * Mapping Controls - numbering mode, chain selection, offset, auto-offset,
 * all-chains toggle, and the type-mismatch warning.
 */

import React from 'react';
import type {
  ViewerSettings,
  StructureModelInfo,
  MatchReport,
  MappedResidue,
  NumberingMode,
  StructureChainInfo,
} from '../../lib/structureViewer';
import { typeMismatches } from '../../lib/structureViewer';

interface MappingControlsProps {
  settings: ViewerSettings;
  matchReport: MatchReport | null;
  /** Chains of the selected structure file, in both numbering schemes. */
  chains: StructureChainInfo[];
  hasLabelNumbering: boolean;
  models: StructureModelInfo[];
  onModelChange: (model: number) => void;
  /** All mapped residues, used to detect NMR/structure type mismatches. */
  residues: MappedResidue[];
  onChainChange: (chain: string) => void;
  onNumberingChange: (numbering: NumberingMode) => void;
  onOffsetChange: (offset: number) => void;
  onAllChainsChange: (all: boolean) => void;
  onAutoOffset: () => void;
  isAutoOffsetLoading: boolean;
}

export const MappingControls: React.FC<MappingControlsProps> = ({
  settings,
  matchReport,
  chains,
  hasLabelNumbering,
  models,
  onModelChange,
  residues,
  onChainChange,
  onNumberingChange,
  onOffsetChange,
  onAllChainsChange,
  onAutoOffset,
  isAutoOffsetLoading,
}) => {
  const mismatches = typeMismatches(residues);
  const numberingLabel = settings.numbering === 'label' ? 'label' : 'auth';

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-4">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Residue Mapping</h3>

      {/* Numbering */}
      <div>
        <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">
          Residue numbering
        </label>
        <div
          role="group"
          aria-label="Residue numbering"
          className="flex rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden"
        >
          <button
            onClick={() => onNumberingChange('auth')}
            aria-pressed={settings.numbering === 'auth'}
            className={`flex-1 px-3 py-2 text-sm font-medium transition-colors ${
              settings.numbering === 'auth'
                ? 'bg-indigo-600 text-white'
                : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            auth_seq_id
          </button>
          <button
            onClick={() => onNumberingChange('label')}
            aria-pressed={settings.numbering === 'label'}
            disabled={!hasLabelNumbering}
            title={
              hasLabelNumbering
                ? 'Use label_seq_id (mmCIF label numbering)'
                : 'This file has no label_seq_id — PDB files only carry auth numbering'
            }
            className={`flex-1 px-3 py-2 text-sm font-medium transition-colors border-l border-slate-300 dark:border-slate-600 ${
              settings.numbering === 'label'
                ? 'bg-indigo-600 text-white'
                : hasLabelNumbering
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  : 'bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-slate-200 cursor-not-allowed'
            }`}
          >
            label_seq_id
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-900 dark:text-slate-200">
          {hasLabelNumbering
            ? 'The offset is applied in the selected numbering.'
            : 'PDB files have no label numbering; auth numbering is used.'}
        </p>
      </div>

      {/* Model: only meaningful for an ensemble */}
      {models.length > 1 && (
        <div>
          <label
            htmlFor="structure-model"
            className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
          >
            Model
          </label>
          <select
            id="structure-model"
            value={settings.model}
            onChange={e => onModelChange(Number(e.target.value))}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
          >
            {models.map(entry => (
              <option key={entry.model} value={entry.model}>
                Model {entry.model + 1} ({entry.residue_count} residues)
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-900 dark:text-slate-200">
            This file holds {models.length} models; the mapping uses the one selected.
          </p>
        </div>
      )}

      {/* Chain Selector */}
      <div>
        <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">
          Chain
        </label>
        <select
          value={settings.chain}
          onChange={e => onChainChange(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
        >
          {chains.length === 0 && <option value={settings.chain}>Chain {settings.chain}</option>}
          {chains.map(chain => (
            <option key={chain.id} value={chain.id}>
              Chain {chain.id} ({chain.residue_count} residues)
            </option>
          ))}
        </select>
      </div>

      {/* Offset */}
      <div>
        <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">
          Residue Number Offset ({numberingLabel})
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
          <span className="text-sm text-slate-900 dark:text-slate-200">
            (NMR residue + offset = {numberingLabel} residue)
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
            className="w-4 h-4 rounded border-slate-300 text-indigo-800 dark:text-indigo-700 focus:ring-indigo-500"
          />
          <span className="text-sm text-slate-900 dark:text-slate-200">
            Map to all chains (homo-oligomers)
          </span>
        </label>
      </div>

      {/* Auto Offset */}
      <div>
        <button
          onClick={onAutoOffset}
          disabled={isAutoOffsetLoading}
          className="w-full px-4 py-2 text-sm font-medium text-indigo-800 dark:text-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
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
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
              Auto-detect Offset
            </>
          )}
        </button>
        <p className="mt-1 text-xs text-slate-900 dark:text-slate-200">
          Matches residue types between the NMR sequence and the structure to find the best offset.
        </p>
      </div>

      {/* Type mismatch warning */}
      {mismatches.length > 0 && (
        <div
          role="status"
          className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 text-xs text-amber-800 dark:text-amber-400 space-y-1"
        >
          <p className="font-medium">
            {mismatches.length} mapped residue{mismatches.length === 1 ? '' : 's'} have a different
            residue type in the structure.
          </p>
          <p>
            The offset is probably wrong: check that NMR and structure residues are aligned.
          </p>
          <p className="font-mono break-words">
            {mismatches
              .slice(0, 8)
              .map(r => `${r.nmr_key} ${r.nmr_res_name ?? '?'} \u2260 ${r.struct_res_name}`)
              .join(', ')}
            {mismatches.length > 8 && ` \u2026 +${mismatches.length - 8} more`}
          </p>
        </div>
      )}

      {/* Match Report */}
      {matchReport && (
        <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-1">
          <p className="text-xs font-medium text-slate-900 dark:text-slate-200">Match Report</p>
          <div className="grid grid-cols-2 gap-1 text-xs">
            <span className="text-slate-900 dark:text-slate-200">NMR Residues:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.total_nmr}</span>
            <span className="text-slate-900 dark:text-slate-200">Structure Residues:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.total_struct}</span>
            <span className="text-slate-900 dark:text-slate-200">Mapped:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.matched}</span>
            <span className="text-slate-900 dark:text-slate-200">Type Matches:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.type_matches}</span>
            <span className="text-slate-900 dark:text-slate-200">Offset Used:</span>
            <span className="text-slate-900 dark:text-white font-mono">{matchReport.offset_used >= 0 ? '+' : ''}{matchReport.offset_used}</span>
            <span className="text-slate-900 dark:text-slate-200">Numbering:</span>
            <span className="text-slate-900 dark:text-white">
              {matchReport.numbering === 'label' ? 'label_seq_id' : 'auth_seq_id'}
              {matchReport.numbering_fallback ? ' (fallback from label)' : ''}
            </span>
            <span className="text-slate-900 dark:text-slate-200">All Chains:</span>
            <span className="text-slate-900 dark:text-white">{matchReport.all_chains ? 'Yes' : 'No'}</span>
          </div>
          {matchReport.unmatched_nmr.length > 0 && (
            <div className="text-xs text-amber-800 dark:text-amber-400">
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
