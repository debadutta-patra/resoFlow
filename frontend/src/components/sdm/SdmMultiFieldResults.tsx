import React from 'react';
import { ExperimentalBadge, Stat } from './SdmParts';
import { sectionCls } from './styles';
import type { MultiFieldResultsShape } from './types';

/**
 * Multi-field consistency results.
 *
 * A different shape from a single-field run -- per-field blocks and a
 * chi-square rather than one J triple with a covariance -- so it gets its own
 * view rather than being forced through the single-field one.
 */
export const SdmMultiFieldResults: React.FC<{ results: MultiFieldResultsShape }> = ({ results }) => {
  const s = results.summary;
  const flagged = results.residues.filter((r) => r.p_value < 0.05);

  return (
    <>
      <section className={sectionCls}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">
            Exchange test
          </h3>
          <ExperimentalBadge />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Stat label="Fields" value={results.fields_mhz.map((f) => f.toFixed(1)).join(' / ')} hint="MHz (¹H)" />
          <Stat label="Deg. of freedom" value={String(s.dof)} hint="n_fields − 1" />
          <Stat label="p < 0.05" value={`${s.n_exchange_flagged} / ${s.n_residues}`} hint="exchange implicated" />
          <Stat
            label="Median χ²"
            value={s.median_chi2 != null ? s.median_chi2.toFixed(2) : '—'}
          />
        </div>

        <div className="mt-5 p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700">
          <p className="text-xs font-bold text-amber-900 dark:text-amber-400 uppercase tracking-wider mb-1">
            What this test cannot see
          </p>
          <p className="text-xs text-amber-900 dark:text-amber-400 leading-relaxed">
            {results.multifield_caveat}
          </p>
        </div>

        <div className="mt-4 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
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
      </section>

      <section className={sectionCls}>
        <div className="flex items-center gap-3 mb-4">
          <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">
            Per-residue
          </h3>
          <ExperimentalBadge />
          <span className="text-xs text-slate-900 dark:text-slate-200">{flagged.length} flagged</span>
        </div>
        <div className="max-h-[520px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 z-10">
              <tr>
                {['Residue', 'J(0)', 'χ²', 'p', 'α'].map((h) => (
                  <th scope="col" key={h} className="px-4 py-3 font-black uppercase tracking-tighter text-[10px] text-slate-900 dark:text-slate-200">
                    {h}
                  </th>
                ))}
                {results.fields_mhz.map((f) => (
                  <th scope="col" key={f} className="px-4 py-3 font-black uppercase tracking-tighter text-[10px] text-slate-900 dark:text-slate-200">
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
                  <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-slate-200">{r.assignment}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{r.j0.toFixed(3)} ± {r.j0_err.toFixed(3)}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{r.chi2.toFixed(2)}</td>
                  <td className={`px-4 py-2.5 font-mono text-xs ${r.p_value < 0.05 ? 'font-bold text-amber-800 dark:text-amber-400' : ''}`}>
                    {r.p_value.toFixed(4)}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    {r.scaling_exponent ? r.scaling_exponent.alpha.toFixed(2) : '—'}
                  </td>
                  {r.per_field.map((entry) => (
                    <td key={entry.b0_h_mhz} className="px-4 py-2.5 font-mono text-xs">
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
            <p className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider mb-2">
              Excluded residues ({results.excluded_residues.length})
            </p>
            <ul className="space-y-1">
              {results.excluded_residues.map((item) => (
                <li key={item.residue} className="text-xs text-slate-900 dark:text-slate-200">
                  <strong>{item.residue}</strong> — {item.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </>
  );
};
