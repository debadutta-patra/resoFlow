import React from 'react';
import { residueLabel } from '../../lib/relaxationResults';
import { SectionTitle } from '../analysis/SectionTitle';
import { StatCard, StatRow } from '../analysis/StatCard';
import { sectionCls } from '../chemex/styles';
import { ExcludedList, ExperimentalNotice, SdmSummaryBar } from './SdmParts';
import type { MultiFieldResultsShape } from './types';

/**
 * Multi-field consistency results.
 *
 * A different shape from a single-field run -- per-field blocks and a
 * chi-square rather than one J triple with a covariance -- so it gets its own
 * view rather than being forced through the single-field one.
 */
export const SdmMultiFieldResults: React.FC<{
  results: MultiFieldResultsShape;
  analysis: { analysis_uuid: string; name: string };
  projectUuid: string;
  onError: (message: string) => void;
}> = ({ results, analysis, projectUuid, onError }) => {
  const s = results.summary;
  const flagged = results.residues.filter((r) => r.p_value < 0.05);

  return (
    <div className="space-y-4">
      <ExperimentalNotice text={results.experimental_notice} />
      <SdmSummaryBar title="Exchange test summary" projectUuid={projectUuid} analysis={analysis} experimental onError={onError} />

      <StatRow>
        <StatCard label="Fields" detail="MHz (¹H)">{results.fields_mhz.map((f) => f.toFixed(1)).join(' / ')}</StatCard>
        <StatCard label="Deg. of freedom" detail="fields − 1">{s.dof}</StatCard>
        <StatCard label="p < 0.05" detail="exchange implicated">{s.n_exchange_flagged} / {s.n_residues}</StatCard>
        <StatCard label="Median χ²">{s.median_chi2 != null ? s.median_chi2.toFixed(2) : '—'}</StatCard>
      </StatRow>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700">
          <p className="text-xs font-bold text-amber-900 dark:text-amber-400 uppercase tracking-wider mb-1">
            What this test cannot see
          </p>
          <p className="text-xs text-amber-900 dark:text-amber-400 leading-relaxed">
            {results.multifield_caveat}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
          {s.scaling_available ? (
            <p className="text-xs text-slate-900 dark:text-slate-200 leading-relaxed">
              <strong>Scaling exponent.</strong> Median α ={' '}
              {s.median_alpha != null ? s.median_alpha.toFixed(2) : '—'}. α is fitted
              freely in [0, 2] and reported, never fixed at 2 — R<sub>ex</sub> ∝ B₀²
              holds only in the fast-exchange limit, and α is itself the diagnostic
              of the exchange time scale.
            </p>
          ) : (
            <p className="text-xs text-slate-900 dark:text-slate-200 leading-relaxed">
              <strong>No scaling exponent.</strong> {s.scaling_unavailable_reason}
            </p>
          )}
        </div>
      </div>

      <div className={sectionCls}>
        <SectionTitle accent="bg-amber-500">{`Residues (${flagged.length} flagged)`}</SectionTitle>
        <div className="max-h-[492px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <table className="w-full text-left text-xs border-collapse tabular-nums">
            <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-900 dark:text-slate-200 tracking-wider border-b border-slate-200 dark:border-slate-700 z-10">
              <tr>
                {['Residue', 'J(0)', 'χ²', 'p', 'α'].map((h) => (
                  <th scope="col" key={h} className="px-3 py-2">
                    {h}
                  </th>
                ))}
                {results.fields_mhz.map((f) => (
                  <th scope="col" key={f} className="px-3 py-2">
                    R₂ resid. @{f.toFixed(0)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {results.residues.map((r) => (
                <tr
                  key={r.assignment}
                  className={r.p_value < 0.05 ? 'bg-amber-50/60 dark:bg-amber-900/10' : ''}
                >
                  <td className="px-3 py-2 font-bold text-slate-900 dark:text-slate-200">{residueLabel(r.assignment)}</td>
                  <td className="px-3 py-2 font-mono">{r.j0.toFixed(3)} ± {r.j0_err.toFixed(3)}</td>
                  <td className="px-3 py-2 font-mono">{r.chi2.toFixed(2)}</td>
                  <td className={`px-3 py-2 font-mono ${r.p_value < 0.05 ? 'font-bold text-amber-800 dark:text-amber-400' : ''}`}>
                    {r.p_value.toFixed(4)}
                  </td>
                  <td className="px-3 py-2 font-mono">
                    {r.scaling_exponent ? r.scaling_exponent.alpha.toFixed(2) : '—'}
                  </td>
                  {r.per_field.map((entry) => (
                    <td key={entry.b0_h_mhz} className="px-3 py-2 font-mono">
                      {entry.r2_residual.toFixed(3)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-slate-900 dark:text-slate-200">
          J(0) in ns rad⁻¹. R₂ residuals are determined only up to a field-independent
          constant that J(0) has absorbed — differences between fields are meaningful,
          absolute values are not.
        </p>

        {results.excluded_residues.length > 0 && (
          <div className="mt-5">
            <SectionTitle accent="bg-slate-400">{`Residues without a mapping (${results.excluded_residues.length})`}</SectionTitle>
            <ExcludedList items={results.excluded_residues} />
          </div>
        )}
      </div>
    </div>
  );
};
