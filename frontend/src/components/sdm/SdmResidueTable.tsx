import React from 'react';
import { Database, Eye, EyeOff, FileText } from 'lucide-react';
import type { SdmResidue, SortKey } from '../../lib/spectralDensity';
import { ExperimentalBadge } from './SdmParts';
import { inputCls, sectionCls } from './styles';

interface ResidueTableProps {
  residues: SdmResidue[];
  total: number;
  excluded: Array<{ residue: string; res_num: number | null; reason: string }>;
  flagDescriptions: Record<string, string>;
  query: string;
  onQuery: (v: string) => void;
  flaggedOnly: boolean;
  onFlaggedOnly: (v: boolean) => void;
  sortKey: SortKey;
  sortDir: 'asc' | 'desc';
  onSort: (key: SortKey) => void;
  experimental: boolean;
  projectUuid: string;
  analysisUuid: string;
  excludedResidues: string[];
  onToggleExclusion: (assignment: string) => void;
  noeThreshold: string;
  onNoeThreshold: (value: string) => void;
}

const COLUMNS: Array<[SortKey, string]> = [
  ['res_num', 'Res #'],
  ['assignment', 'Assignment'],
  ['j0', 'J(0)'],
  ['j_wn', 'J(ωN)'],
  ['j_h', 'J(0.87ωH)'],
  ['r1', 'R₁'],
  ['r2', 'R₂'],
  ['noe', 'NOE'],
  ['tau_c', 'τc (ns)'],
];

export const SdmResidueTable: React.FC<ResidueTableProps> = ({
  residues, total, excluded, flagDescriptions, query, onQuery,
  flaggedOnly, onFlaggedOnly, sortKey, sortDir, onSort, experimental,
  projectUuid, analysisUuid, excludedResidues, onToggleExclusion,
  noeThreshold, onNoeThreshold,
}) => (
  <section className={sectionCls}>
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="flex items-center gap-3">
        <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">
          Residues
        </h3>
        {experimental && <ExperimentalBadge />}
        <span className="text-xs text-slate-900 dark:text-slate-200">{residues.length} of {total}</span>
      </div>
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1.5 text-xs text-slate-900 dark:text-slate-200 whitespace-nowrap">
          hetNOE ≥
          <input
            className={`${inputCls} w-20`}
            value={noeThreshold}
            onChange={(e) => onNoeThreshold(e.target.value)}
            aria-label="hetNOE exclusion threshold"
            title="Residues below this are excluded. Leave blank to disable."
          />
        </label>
        <input
          className={`${inputCls} w-48`}
          placeholder="Filter residues…"
          aria-label="Filter residues"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
        <label className="flex items-center gap-1.5 text-xs text-slate-900 dark:text-slate-200">
          <input
            type="checkbox"
            checked={flaggedOnly}
            onChange={(e) => onFlaggedOnly(e.target.checked)}
          />
          Flagged only
        </label>
        <a
          href={`/api/projects/${projectUuid}/analysis/${analysisUuid}/sdm/export.csv`}
          className="flex items-center px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-200 rounded-lg text-[10px] font-black uppercase tracking-widest"
        >
          <Database className="w-3 h-3 mr-2" />
          CSV
        </a>
        <a
          href={`/api/projects/${projectUuid}/analysis/${analysisUuid}/sdm/report`}
          className="flex items-center px-4 py-2 bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-500 rounded-lg text-[10px] font-black uppercase tracking-widest"
        >
          <FileText className="w-3 h-3 mr-2" />
          Report
        </a>
      </div>
    </div>

    <div className="max-h-[520px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
      <table className="w-full text-left text-sm border-collapse">
        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 z-10">
          <tr>
            <th scope="col" className="px-4 py-3 w-12"><span className="sr-only">Included</span></th>
            {COLUMNS.map(([key, label]) => (
              <th scope="col" key={key} aria-sort={sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined} className="px-4 py-3">
                <button
                  onClick={() => onSort(key)}
                  className="font-black uppercase tracking-tighter text-[10px] text-slate-900 dark:text-slate-200 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {label}{sortKey === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ''}
                </button>
              </th>
            ))}
            <th scope="col" className="px-4 py-3 font-black uppercase tracking-tighter text-[10px] text-slate-900 dark:text-slate-200">
              Flags
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {residues.map((r) => {
            const isExcluded = excludedResidues.includes(r.assignment);
            return (
            <tr
              key={r.assignment}
              className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${isExcluded ? 'opacity-40' : ''}`}
            >
              <td className="px-4 py-2.5">
                <button
                  onClick={() => onToggleExclusion(r.assignment)}
                  aria-label={`${isExcluded ? 'Include' : 'Exclude'} ${r.assignment}`}
                  title={isExcluded
                    ? 'Excluded — omitted from the summary and the τc estimate'
                    : 'Included'}
                >
                  {isExcluded
                    ? <EyeOff className="w-4 h-4 text-slate-900 dark:text-slate-200" />
                    : <Eye className="w-4 h-4 text-emerald-800 dark:text-emerald-700" />}
                </button>
              </td>
              <td className="px-4 py-2.5 text-slate-900 dark:text-slate-200">{r.res_num ?? '—'}</td>
              <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-slate-200">{r.assignment}</td>
              <td className="px-4 py-2.5 font-mono text-xs">{r.j0.toFixed(3)} ± {r.j0_err.toFixed(3)}</td>
              <td className="px-4 py-2.5 font-mono text-xs">{r.j_wn.toFixed(4)} ± {r.j_wn_err.toFixed(4)}</td>
              <td className="px-4 py-2.5 font-mono text-xs">{r.j_h.toExponential(2)}</td>
              <td className="px-4 py-2.5 font-mono text-xs">{r.r1.toFixed(3)}</td>
              <td className="px-4 py-2.5 font-mono text-xs">{r.r2.toFixed(3)}</td>
              <td className="px-4 py-2.5 font-mono text-xs">{r.noe.toFixed(3)}</td>
              <td className="px-4 py-2.5 font-mono text-xs">
                {r.tau_c != null ? (r.tau_c * 1e9).toFixed(2) : '—'}
              </td>
              <td className="px-4 py-2.5 text-[10px] text-amber-800 dark:text-amber-400">
                {(r.flags ?? []).join(', ')}
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>

    {Object.keys(flagDescriptions).length > 0 && (
      <div className="mt-4">
        <p className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider mb-2">
          Flag meanings
        </p>
        <ul className="space-y-1.5">
          {Object.entries(flagDescriptions).map(([flag, description]) => (
            <li key={flag} className="text-xs text-slate-900 dark:text-slate-200">
              <code className="text-amber-800 dark:text-amber-400">{flag}</code> — {description}
            </li>
          ))}
        </ul>
      </div>
    )}

    {excluded.length > 0 && (
      <div className="mt-5">
        <p className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider mb-2">
          Excluded residues ({excluded.length})
        </p>
        <ul className="space-y-1">
          {excluded.map((item) => (
            <li key={item.residue} className="text-xs text-slate-900 dark:text-slate-200">
              <strong>{item.residue}</strong> — {item.reason}
            </li>
          ))}
        </ul>
      </div>
    )}
  </section>
);
