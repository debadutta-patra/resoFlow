import React, { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import type { TableView } from '../../hooks/useTableView';
import { fieldColorAt } from '../../lib/fieldColors';
import { exportRatesCsv } from '../../lib/relaxationExport';
import {
  formatEstimate, NOE_LIMIT, orderedPeaks, type PeakSortColumn, quantityOf, rateOf, relativeError,
  relaxationSummary, residueLabel, timeOf,
} from '../../lib/relaxationResults';
import { NOISE_MODELS, shortName } from '../../lib/relaxationSetup';
import { ProfileHeading, SeriesChip, ValueChip } from '../analysis/ProfileHeading';
import { type ResidueColumn, ResidueTable, SeriesColors } from '../analysis/ResidueTable';
import { CompletedWithWarnings, NoResults } from '../analysis/ResultsNotices';
import { StatCard, StatRow } from '../analysis/StatCard';
import { DownloadAction, StatisticsToggle, SummaryAction, SummaryBar, SummaryField, summaryInputCls } from '../analysis/SummaryBar';
import StatisticsResultsSection from '../methods/StatisticsResultsSection';
import { DecayPlot } from './DecayPlot';
import { SequencePlot } from './SequencePlot';
import type { PeakResult, PlotColors, RatePlotErrorType, RelaxationAnalysis, RelaxationResults } from './types';

interface RelaxationResultsTabProps {
  analysis: RelaxationAnalysis;
  projectUuid: string;
  status: string;
  results: RelaxationResults | null;
  isLoading: boolean;
  view: TableView<PeakSortColumn>;
  /** Assignment of the chosen residue. */
  selected: string;
  onSelect: (assignment: string) => void;
  errorType: RatePlotErrorType;
  onErrorType: (type: RatePlotErrorType) => void;
  /** The user's own colours; the others have the default. */
  colors: Partial<PlotColors>;
  onColors: (colors: Partial<PlotColors>) => void;
  /** Assignments of the residues left out. */
  excluded: string[];
  onToggleExclusion: (assignment: string) => void;
  onError: (message: string) => void;
}

const ERROR_BARS: Array<[RatePlotErrorType, string]> = [
  ['covariance', 'Covariance (LSQ)'],
  ['interval_95', '95% Confidence Interval'],
  ['interval_68', '68% Confidence Interval'],
  ['none', 'None (values only)'],
];

function redchiColor({ redchi }: PeakResult): string {
  if (redchi > 2) return 'text-red-600 dark:text-red-500 font-bold';
  return redchi > 1.2 ? 'text-amber-800 dark:text-amber-400' : 'text-emerald-800 dark:text-emerald-500';
}

const fixed = (value: number | null, digits: number, unit = '') => (value == null ? '—' : `${value.toFixed(digits)}${unit && ` ${unit}`}`);

/** The results of a T1, T2 or hetNOE analysis: summary, residue table, and the decay and sequence plots. */
export const RelaxationResultsTab: React.FC<RelaxationResultsTabProps> = ({
  analysis, projectUuid, status, results, isLoading, view, selected, onSelect, errorType, onErrorType, colors,
  onColors, excluded, onToggleExclusion, onError,
}) => {
  const [showStatistics, setShowStatistics] = useState(false);
  if (!results?.peak_results?.length) return <NoResults runLabel="Run Analysis" isLoading={isLoading} />;

  const quantity = quantityOf(analysis.analysis_type);
  const { isRatio, name, unit, time } = quantity;
  const peaks = results.peak_results;
  const rows = orderedPeaks(peaks, { query: view.query, column: view.sortColumn, direction: view.sortDirection }, errorType);
  const peak = peaks.find(p => p.assignment === selected) ?? orderedPeaks(peaks, { query: '', column: 'res', direction: 'asc' }, errorType)[0];
  const rate = rateOf(peak, errorType);
  const s = relaxationSummary(peaks, excluded, errorType);
  const hasResampled = peaks.some(p => p.rate_err_resampled !== undefined || p.interval_95?.length === 2);
  const colorOf = (id: keyof PlotColors) => colors[id] ?? fieldColorAt(0);

  const columns: ResidueColumn<PeakResult, Exclude<PeakSortColumn, 'res'>>[] = isRatio
    ? [
        { id: 'rate', label: name, value: p => formatEstimate(rateOf(p, errorType)) },
        { id: 'error', label: 'Error (%)', title: 'Error in percent of the ratio', value: p => fixed(relativeError(rateOf(p, errorType)), 1) },
      ]
    : [
        { id: 'rate', label: `${name} (${unit})`, headerClassName: 'normal-case', value: p => formatEstimate(rateOf(p, errorType)) },
        { id: 'time', label: `${time} (ms)`, headerClassName: 'normal-case', value: p => formatEstimate(timeOf(rateOf(p, errorType))) },
        { id: 'redchi', label: 'Red. χ²', title: 'Reduced χ² fit quality', value: p => p.redchi.toFixed(2), className: redchiColor },
      ];

  return (
    <div className="space-y-4">
      {status === 'COMPLETED_WITH_ERRORS' && (
        <CompletedWithWarnings message={analysis.error_message || 'Some results could not be written. The log has the details.'} />
      )}

      <SummaryBar
        title={`${isRatio ? name : time} Analysis Summary`}
        actions={
          <>
            <DownloadAction
              icon={FileText}
              path={`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/report.pdf?style=publication`}
              fileName={`${analysis.analysis_type.toLowerCase()}_${analysis.analysis_uuid}_report.pdf`}
              title="Tables, the sequence plot and the fitted profile of every residue"
              onError={onError}
            >
              Report (PDF)
            </DownloadAction>
            <SummaryAction icon={Download} primary onClick={() => exportRatesCsv(analysis, results, excluded)}>
              Download {isRatio ? 'Ratios' : 'Rates'} (CSV)
            </SummaryAction>
          </>
        }
      >
        <SummaryField label="Error bars:">
          <select value={errorType} onChange={e => onErrorType(e.target.value as RatePlotErrorType)} className={`${summaryInputCls} cursor-pointer`}>
            <option value="resampled">Resampled SD {hasResampled ? '(Bootstrap/MC)' : '(SD)'}</option>
            {ERROR_BARS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </SummaryField>
        {results.uncertainty_statistics && (
          <StatisticsToggle label="Statistics" open={showStatistics} onToggle={() => setShowStatistics(prev => !prev)} />
        )}
      </SummaryBar>

      {showStatistics && results.uncertainty_statistics && (
        <StatisticsResultsSection
          projectUuid={projectUuid}
          analysisUuid={analysis.analysis_uuid}
          uncertaintyStatistics={results.uncertainty_statistics}
          excludedResidues={excluded}
        />
      )}

      <StatRow>
        <StatCard label="Residues">{s.included} / {s.total}</StatCard>
        <StatCard label={`Median ${name}`}>{fixed(s.rate, 2, unit)}</StatCard>
        {!isRatio && <StatCard label={`Median ${time}`}>{fixed(s.time, 0, 'ms')}</StatCard>}
        <StatCard label="10–90 % range">{fixed(s.range[0], 2)} – {fixed(s.range[1], 2, unit)}</StatCard>
        {isRatio ? (
          <StatCard label={`Below ${NOE_LIMIT}`}>{s.belowLimit} {s.belowLimit === 1 ? 'residue' : 'residues'}</StatCard>
        ) : (
          <>
            <StatCard label="Median reduced χ²">{fixed(s.redchi, 2)}</StatCard>
            <StatCard label="Delays" detail={s.distinctDelays < s.delays ? `${s.distinctDelays} different` : undefined}>{s.delays}</StatCard>
          </>
        )}
        <StatCard label="Median error">{fixed(s.error, 1, '%')}</StatCard>
        <StatCard label="Noise model">{shortName(NOISE_MODELS, results.noise_model || 'lineshape')}</StatCard>
      </StatRow>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <ResidueTable
          rows={rows}
          total={peaks.length}
          keyOf={p => p.assignment}
          labelOf={p => residueLabel(p.assignment)}
          columns={columns}
          sortColumn={view.sortColumn}
          sortDirection={view.sortDirection}
          onSort={view.toggleSort}
          query={view.query}
          onQuery={view.setQuery}
          selected={peak.assignment}
          onSelect={onSelect}
          inclusion={{
            label: 'In fit',
            isIncluded: p => !excluded.includes(p.assignment),
            onToggle: p => onToggleExclusion(p.assignment),
          }}
          fillsColumn
          note={
            <>
              {isRatio ? 'Ratio of saturated to reference peak intensity, with noise propagated.' : `${time} = 1/${name}. Errors follow the Error bars setting above.`}
              {' '}Residues left out are not in the summary, and the next run skips them.
            </>
          }
        >
          <SeriesColors
            title="Colors"
            colors={
              isRatio
                ? [{ id: 'ratesColor', label: name, color: colorOf('ratesColor') }]
                : [
                    { id: 'observedColor', label: 'Measured', color: colorOf('observedColor') },
                    { id: 'plotColor', label: 'Fit', color: colorOf('plotColor') },
                    { id: 'ratesColor', label: `${name} over sequence`, color: colorOf('ratesColor') },
                  ]
            }
            onChange={(id, color) => onColors({ ...colors, [id]: color })}
            onReset={() => onColors({})}
          />
        </ResidueTable>

        <div className="lg:col-span-7 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm p-4 space-y-2">
          <ProfileHeading
            title={residueLabel(peak.assignment)}
            caption={
              isRatio
                ? `hetNOE over the sequence; the dashed line is the ${NOE_LIMIT} limit used by spectral density mapping. Click a point to open that residue.`
                : 'Peak intensity against relaxation delay, with the fitted single exponential and its 1σ interval'
            }
          >
            <SeriesChip color={colorOf('ratesColor')}>{name}: {formatEstimate(rate, unit)}</SeriesChip>
            {!isRatio && (
              <>
                <ValueChip>{time}: {formatEstimate(timeOf(rate), 'ms')}</ValueChip>
                <ValueChip title="Reduced χ² of the fit">χ²ᵣ: {peak.redchi.toFixed(2)}</ValueChip>
                {peak.rmse !== undefined && <ValueChip title="Root mean square distance of the points from the fit, in intensity units">RMSE: {peak.rmse.toExponential(2)}</ValueChip>}
              </>
            )}
          </ProfileHeading>
          {!isRatio && (
            <>
              <DecayPlot peak={peak} fitColor={colorOf('plotColor')} observedColor={colorOf('observedColor')} />
              <h5 className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] font-bold text-slate-900 dark:text-slate-200 tracking-wider">
                {name} OVER THE SEQUENCE · CLICK A POINT TO OPEN THAT RESIDUE
              </h5>
            </>
          )}
          <SequencePlot
            peaks={peaks.filter(p => !excluded.includes(p.assignment))}
            quantity={quantity}
            selected={peak}
            onSelect={onSelect}
            color={colorOf('ratesColor')}
            errorType={errorType}
            height={isRatio ? 545 : 200}
          />
        </div>
      </div>
    </div>
  );
};
