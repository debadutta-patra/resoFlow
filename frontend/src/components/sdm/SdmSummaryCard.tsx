import React from 'react';
import { ExperimentalBadge, Stat } from './SdmParts';
import { sectionCls } from './styles';
import type { SdmResults } from './types';

export const SdmSummaryCard: React.FC<{ results: SdmResults; experimental: boolean }> = ({
  results,
  experimental,
}) => {
  const s = results.summary;
  const band = s.systematic_band;
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  return (
    <section className={sectionCls}>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">
          Summary
        </h3>
        {experimental && <ExperimentalBadge />}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Stat
          label="τm estimate"
          value={s.tau_c_estimate_ns != null ? `${s.tau_c_estimate_ns.toFixed(2)} ns` : '—'}
          hint="root of the J(ωN)–J(0) cubic"
        />
        <Stat label="Residues mapped" value={String(s.n_residues)} />
        <Stat label="Flagged" value={String(s.n_flagged)} hint="advisory, not dropped" />
        <Stat
          label="Excluded"
          value={String(
            s.n_excluded + (s.n_excluded_by_noe ?? 0) + (s.n_excluded_by_user ?? 0),
          )}
          hint={[
            s.n_excluded ? `${s.n_excluded} missing a source` : null,
            s.n_excluded_by_noe
              ? `${s.n_excluded_by_noe} hetNOE < ${s.noe_threshold}`
              : null,
            s.n_excluded_by_user ? `${s.n_excluded_by_user} by hand` : null,
          ].filter(Boolean).join(', ') || 'none'}
        />
      </div>

      <div className="mt-5 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
        <p className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider mb-1">
          Systematic band from the constants choice
        </p>
        <p className="text-xs text-slate-900 dark:text-slate-200 leading-relaxed">
          J(0) ±{pct(band.j0_fractional)}, J(ω<sub>N</sub>) ±{pct(band.j_wn_fractional)},
          J(0.87ω<sub>H</sub>) ±{pct(band.j_h_fractional)} &nbsp;({band.description}).
          This shifts every residue coherently in the same direction and is
          <strong> not</strong> included in the per-residue error bars, which carry
          statistical uncertainty only.
        </p>
      </div>

      {s.correlation_fit && (
        <div className="mt-4 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
          <p className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider mb-1">
            τm from the J(ω<sub>N</sub>)–J(0) correlation
          </p>
          <p className="text-xs text-slate-900 dark:text-slate-200 leading-relaxed">
            Least-squares fit J(ω<sub>N</sub>) = αJ(0) + β with{' '}
            <strong>α = {s.correlation_fit.alpha.toFixed(4)}</strong>,{' '}
            <strong>β = {s.correlation_fit.beta_ns_rad.toFixed(4)} ns rad⁻¹</strong>,{' '}
            r = {s.correlation_fit.r.toFixed(3)} (r² ={' '}
            {(100 * s.correlation_fit.r ** 2).toFixed(1)}%). Substituting the
            rigid-rotor forms gives a cubic in τ<sub>m</sub> with roots{' '}
            {s.correlation_fit.roots_ns.map((t) => t.toFixed(2)).join(', ')} ns.
          </p>
          <p className="mt-1.5 text-[11px] text-slate-900 dark:text-slate-200">
            {s.correlation_fit.selected_reason}
          </p>
          <p className="mt-1.5 text-[11px] text-slate-900 dark:text-slate-200">
            A weak r is normal — the residues crowd into a narrow range of J(0) —
            and does not by itself invalidate τ<sub>m</sub>. It is shown because
            τ<sub>m</sub> comes from that line alone.
          </p>
        </div>
      )}

      <p className="mt-3 text-[11px] text-slate-900 dark:text-slate-200">
        {results.b0_h_mhz.toFixed(2)} MHz (¹H) · variant <code>{results.variant}</code> ·
        r<sub>NH</sub> {String(results.constants_snapshot.r_nh_angstrom)} Å ·
        Δσ {String(results.constants_snapshot.delta_sigma_ppm)} ppm ·
        errors <code>{results.error_method}</code>
      </p>
    </section>
  );
};
