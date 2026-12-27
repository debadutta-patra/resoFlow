import React from 'react';
import { Flag, Info } from 'lucide-react';
import type { TableView } from '../../hooks/useTableView';
import { fieldColorAt } from '../../lib/fieldColors';
import { residueLabel } from '../../lib/relaxationResults';
import { filterResidues, includedResidues, type SdmResidue, sortResidues, type SortKey } from '../../lib/spectralDensity';
import { formatUncertainty } from '../../lib/uncertaintyFormatter';
import { ProfileHeading, SeriesChip } from '../analysis/ProfileHeading';
import { type ResidueColumn, ResidueTable } from '../analysis/ResidueTable';
import { SectionTitle } from '../analysis/SectionTitle';
import { StatCard, StatRow } from '../analysis/StatCard';
import { SummaryField, summaryInputCls } from '../analysis/SummaryBar';
import { sectionCls } from '../chemex/styles';
import { ExcludedList, ExperimentalNotice, SdmSummaryBar } from './SdmParts';
import { CorrelationPlot, ProfilePlots } from './SdmPlots';
import type { SdmResults as Results } from './types';

export type SdmSortColumn = 'res' | Exclude<SortKey, 'res_num' | 'assignment'> | 'flags';
type Column = ResidueColumn<SdmResidue, Exclude<SdmSortColumn, 'res'>>;

interface SdmResultsProps {
  analysis: { analysis_uuid: string; name: string };
  projectUuid: string;
  results: Results;
  experimental: boolean;
  view: TableView<SdmSortColumn>;
  flaggedOnly: boolean;
  onFlaggedOnly: (flaggedOnly: boolean) => void;
  /** Assignment of the chosen residue. */
  selected: string;
  onSelect: (assignment: string) => void;
  /** Assignments the user has left out. */
  excludedResidues: string[];
  onToggleExclusion: (assignment: string) => void;
  noeThreshold: string;
  onNoeThreshold: (value: string) => void;
  onError: (message: string) => void;
}

const withError = (value: number, error: number) => formatUncertainty(value, error).formatted;

const DENSITIES: Column[] = [
  { id: 'j0', label: 'J(0)', value: r => withError(r.j0, r.j0_err) },
  { id: 'j_wn', label: <>J(ω<sub>N</sub>)</>, headerClassName: 'normal-case', value: r => withError(r.j_wn, r.j_wn_err) },
  { id: 'j_h', label: <>J(0.87ω<sub>H</sub>)</>, headerClassName: 'normal-case', value: r => withError(r.j_h, r.j_h_err) },
];

const INPUTS: Column[] = [
  { id: 'r1', label: 'R₁ (s⁻¹)', headerClassName: 'normal-case', value: r => withError(r.r1, r.r1_err) },
  { id: 'r2', label: 'R₂ (s⁻¹)', headerClassName: 'normal-case', value: r => withError(r.r2, r.r2_err) },
  { id: 'noe', label: 'hetNOE', headerClassName: 'normal-case', value: r => withError(r.noe, r.noe_err) },
  { id: 'tau_c', label: 'τc (ns)', headerClassName: 'normal-case', value: r => (r.tau_c != null ? (r.tau_c * 1e9).toFixed(2) : '—') },
  { id: 'flags', label: 'Flags', sortable: false, value: r => (r.flags ?? []).join(', '), className: () => 'text-amber-800 dark:text-amber-400' },
];

const percent = (fraction: number) => `${(fraction * 100).toFixed(1)}%`;
const textCls = 'text-xs text-slate-900 dark:text-slate-200 leading-relaxed';

/** Results of a mapping at one field: summary, residue table and densities side by side, and the J(0)–J(ωN) correlation. */
export const SdmResults: React.FC<SdmResultsProps> = ({
  analysis, projectUuid, results, experimental, view, flaggedOnly, onFlaggedOnly, selected, onSelect,
  excludedResidues, onToggleExclusion, noeThreshold, onNoeThreshold, onError,
}) => {
  const { summary: s, residues, constants_snapshot: constants } = results;
  const sortKey: SortKey = view.sortColumn === 'res' || view.sortColumn === 'flags' ? 'res_num' : view.sortColumn;
  const rows = sortResidues(filterResidues(residues, view.query, flaggedOnly), sortKey, view.sortDirection);
  // Plots draw only the included residues, so what is drawn matches the summary.
  const included = includedResidues(residues);
  const residue = residues.find(r => r.assignment === selected) ?? sortResidues(included, 'res_num', 'asc')[0] ?? residues[0];

  const excludedByReason = [
    s.n_excluded ? `${s.n_excluded} missing a source` : null,
    s.n_excluded_by_noe ? `${s.n_excluded_by_noe} hetNOE < ${s.noe_threshold ?? noeThreshold}` : null,
    s.n_excluded_by_user ? `${s.n_excluded_by_user} by hand` : null,
  ].filter(Boolean);
  const flags = Object.entries(s.flag_descriptions);
  const fit = s.correlation_fit;

  return (
    <div className="space-y-4">
      {experimental && <ExperimentalNotice text={results.experimental_notice} />}

      <SdmSummaryBar title="Spectral density summary" projectUuid={projectUuid} analysis={analysis} experimental={experimental} onError={onError}>
        <SummaryField label="Keep hetNOE ≥">
          <input
            className={`${summaryInputCls} w-14`}
            value={noeThreshold}
            onChange={e => onNoeThreshold(e.target.value)}
            aria-label="hetNOE exclusion threshold"
            title="Residues below this are left out. Leave it blank to keep all."
          />
        </SummaryField>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-200 cursor-pointer">
          <input type="checkbox" checked={flaggedOnly} onChange={e => onFlaggedOnly(e.target.checked)} className="w-3.5 h-3.5 accent-blue-600" />
          Flagged only
        </label>
      </SdmSummaryBar>

      <StatRow>
        <StatCard label="τm estimate" detail={s.tau_c_estimate_ns != null ? 'from the J(ωN)–J(0) line' : undefined}>
          {s.tau_c_estimate_ns != null ? `${s.tau_c_estimate_ns.toFixed(2)} ns` : '—'}
        </StatCard>
        <StatCard label="Residues mapped">{s.n_residues}</StatCard>
        <StatCard label="Flagged" detail="kept">{s.n_flagged}</StatCard>
        <StatCard label="Excluded" detail={excludedByReason.length > 1 ? excludedByReason.join(', ') : excludedByReason[0]?.replace(/^\d+ /, '')}>
          {s.n_excluded + (s.n_excluded_by_noe ?? 0) + (s.n_excluded_by_user ?? 0)}
        </StatCard>
        <StatCard label="Constants" detail={results.variant}>
          {String(constants.r_nh_angstrom)} Å · {String(constants.delta_sigma_ppm).replace('-', '−')} ppm
        </StatCard>
        <StatCard label="Errors">{results.error_method === 'monte_carlo' ? 'Monte Carlo' : 'Analytic'}</StatCard>
        <StatCard label="Field">{results.b0_h_mhz.toFixed(2)} MHz</StatCard>
      </StatRow>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <ResidueTable
          rows={rows}
          total={residues.length}
          keyOf={r => r.assignment}
          labelOf={r => (
            <span className="inline-flex items-center gap-1">
              {residueLabel(r.assignment)}
              {r.flags?.length > 0 && <Flag className="w-3 h-3 text-amber-800 dark:text-amber-400" aria-label={`Flagged: ${r.flags.join(', ')}`} />}
            </span>
          )}
          columns={DENSITIES}
          moreColumns={INPUTS}
          sortColumn={view.sortColumn}
          sortDirection={view.sortDirection}
          onSort={view.toggleSort}
          query={view.query}
          onQuery={view.setQuery}
          selected={residue?.assignment ?? ''}
          onSelect={onSelect}
          rowTitle={r => r.flags?.map(flag => s.flag_descriptions[flag] ?? flag).join('\n') || undefined}
          inclusion={{
            label: 'In map',
            isIncluded: r => !r.excluded && !excludedResidues.includes(r.assignment),
            lockedBy: r => (r.excluded && !excludedResidues.includes(r.assignment) ? r.exclusion_reason ?? 'Left out by the hetNOE limit' : null),
            onToggle: r => onToggleExclusion(r.assignment),
          }}
          fillsColumn
          note="Densities in ns rad⁻¹. Greyed residues are left out of the summary and the plots. Scroll sideways for R₁, R₂, hetNOE, τc and the flags."
        />
        <div className="lg:col-span-7 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm p-4 space-y-2">
          <ProfileHeading title="Spectral densities" caption="The three densities over the sequence, in ns rad⁻¹. Click a point to choose that residue.">
            {residue && (
              <>
                <SeriesChip color={fieldColorAt(0)}>{residueLabel(residue.assignment)} J(0): {withError(residue.j0, residue.j0_err)}</SeriesChip>
                <SeriesChip color={fieldColorAt(1)}>J(ω<sub>N</sub>): {withError(residue.j_wn, residue.j_wn_err)}</SeriesChip>
                <SeriesChip color={fieldColorAt(2)}>J(0.87ω<sub>H</sub>): {withError(residue.j_h, residue.j_h_err)}</SeriesChip>
              </>
            )}
          </ProfileHeading>
          <ProfilePlots residues={included} selected={residue?.assignment} onSelect={onSelect} />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className={`${sectionCls} lg:col-span-7 min-w-0`}>
          <SectionTitle accent="bg-indigo-500">J(0) vs J(ωN)</SectionTitle>
          {/* The caveat sits next to the plot, not only in the docs: J(0) is
              where exchange lands and what users over-interpret. */}
          <div className="mb-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-700 dark:text-blue-500" />
            <p className={textCls}>{results.j0_caveat}</p>
          </div>
          <CorrelationPlot
            residues={included}
            omegaN={Number(results.physics_snapshot?.omega_n_rad_s ?? 0)}
            fit={fit ?? null}
            tauCNs={s.tau_c_estimate_ns}
            selected={residue?.assignment}
            onSelect={onSelect}
          />
          <p className="mt-2 text-[11px] text-slate-900 dark:text-slate-200">
            Ellipses are 1σ contours from the full covariance, not independent error bars: J(0) and J(ω<sub>N</sub>) are
            correlated by construction.
          </p>
        </div>

        <div className="lg:col-span-5 min-w-0 space-y-4">
          {fit && (
            <div className={sectionCls}>
              <SectionTitle accent="bg-amber-500">τm from the correlation</SectionTitle>
              <p className={textCls}>
                Least-squares fit J(ω<sub>N</sub>) = αJ(0) + β with <strong>α = {fit.alpha.toFixed(4)}</strong>,{' '}
                <strong>β = {fit.beta_ns_rad.toFixed(4)} ns rad⁻¹</strong>, r = {fit.r.toFixed(3)} (r² = {percent(fit.r ** 2)}).
                Substituting the rigid-rotor forms gives a cubic in τ<sub>m</sub> with roots{' '}
                {fit.roots_ns.map(t => t.toFixed(2)).join(', ')} ns.
              </p>
              <p className="mt-1.5 text-[11px] text-slate-900 dark:text-slate-200">{fit.selected_reason}</p>
              <p className="mt-1.5 text-[11px] text-slate-900 dark:text-slate-200">
                A weak r is normal, because the residues crowd into a narrow range of J(0), and does not by itself invalidate
                τ<sub>m</sub>. It is shown because τ<sub>m</sub> comes from that line alone.
              </p>
            </div>
          )}

          <div className={sectionCls}>
            <SectionTitle accent="bg-slate-400">Systematic band from the constants choice</SectionTitle>
            <p className={textCls}>
              J(0) ±{percent(s.systematic_band.j0_fractional)}, J(ω<sub>N</sub>) ±{percent(s.systematic_band.j_wn_fractional)},
              J(0.87ω<sub>H</sub>) ±{percent(s.systematic_band.j_h_fractional)} ({s.systematic_band.description}). This shifts
              every residue in the same direction and is <strong>not</strong> included in the error bars of the residues, which
              carry statistical uncertainty only.
            </p>
          </div>

          {flags.length > 0 && (
            <div className={sectionCls}>
              <SectionTitle accent="bg-amber-500">Flag meanings</SectionTitle>
              <ul className="space-y-1.5">
                {flags.map(([flag, description]) => (
                  <li key={flag} className="text-xs text-slate-900 dark:text-slate-200">
                    <code className="text-amber-800 dark:text-amber-400">{flag}</code>: {description}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {results.excluded_residues.length > 0 && (
            <div className={sectionCls}>
              <SectionTitle accent="bg-slate-400">{`Residues without a mapping (${results.excluded_residues.length})`}</SectionTitle>
              <ExcludedList items={results.excluded_residues} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
