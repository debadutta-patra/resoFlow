/** Results of a peak fit: a plane, a peak, and how well its cluster was fitted there. */
import React, { useEffect, useMemo, useRef } from 'react';
import { AlertCircle, AlertTriangle, Download, FileText, Loader2 } from 'lucide-react';
import { ProfileHeading } from '../analysis/ProfileHeading';
import { type ResidueColumn, ResidueTable } from '../analysis/ResidueTable';
import { StatCard, StatRow } from '../analysis/StatCard';
import { SummaryAction, SummaryBar } from '../analysis/SummaryBar';
import ClusterFigure from './ClusterFigure';
import PlaneBar from './PlaneBar';
import PlaneProfile from './PlaneProfile';
import LostPeaksNote from './LostPeaksNote';
import { useClusterSurface, useFittedPlanes } from '../../hooks/useFittedPlanes';
import type { FitResultsView, PeakColumn } from '../../hooks/useFitResultsView';
import { saveBlob } from '../../lib/download';
import {
  formatFixed,
  formatIntensity,
  formatPercent,
  lostPeaks,
  peaksFromRows,
  planeValue,
  residualsOf,
  resultsCsv,
  sortPeaks,
  type FitPeak,
  type FitResultRow,
  type FittingSummary,
} from '../../lib/peakFitResults';

const CARD = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm';
const NOTE =
  'p-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 text-xs text-amber-800 dark:text-amber-400';

const ROW_NAMES = { many: 'Peaks', one: 'Peak', search: 'Filter peaks (e.g. 13SER)...', noMatch: 'No peak matches the search.' };

const size = (value: number | null) => (value == null ? null : Math.abs(value));

function median(values: (number | null)[]): number | undefined {
  const known = values.filter((value): value is number => value != null).sort((a, b) => a - b);
  return known[Math.floor(known.length / 2)];
}

interface Props {
  /** `/api/projects/…/spectra/…/fitting` */
  base: string;
  spectrumName: string;
  rows: FitResultRow[];
  summary: FittingSummary | null;
  log: string;
  view: FitResultsView;
  isExportingPdf: boolean;
  onExportPdf: () => void;
}

const FitResultsTab: React.FC<Props> = ({ base, spectrumName, rows, summary, log, view, isExportingPdf, onExportPdf }) => {
  const peaks = useMemo(() => peaksFromRows(rows), [rows]);
  const lost = useMemo(() => lostPeaks(peaks), [peaks]);
  const planeCount = useMemo(() => 1 + Math.max(0, ...rows.map(row => row.plane ?? 0)), [rows]);
  const { planes, error: planesError } = useFittedPlanes(base, rows);

  const { table, selectedId, setSelectedId, setPlane } = view;
  const plane = Math.min(view.plane, planeCount - 1);
  const root = useRef<HTMLDivElement>(null);

  const listed = useMemo(() => {
    const wanted = table.query.trim().toLowerCase();
    const matching = wanted ? peaks.filter(peak => peak.assignment.toLowerCase().includes(wanted)) : peaks;
    const key = table.sortColumn === 'res' ? 'assignment' : table.sortColumn;
    return sortPeaks(matching, key, table.sortDirection === 'asc', plane, planes);
  }, [peaks, table.query, table.sortColumn, table.sortDirection, plane, planes]);

  const selected: FitPeak | null = peaks.find(peak => peak.id === selectedId) ?? listed[0] ?? null;
  const { surface, error: surfaceError, isLoading } = useClusterSurface(
    base,
    rows,
    selected?.clusterId ?? null,
    plane,
    planeCount,
  );

  const currentId = selected?.id;
  useEffect(() => {
    root.current?.querySelector(`[data-row="${currentId}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [currentId]);

  if (rows.length === 0) {
    return (
      <div className="p-12 text-center bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-900 dark:text-slate-200">
        <p className="font-semibold text-sm">No fit results found.</p>
        <p className="text-xs mt-1">Load the peaks in Spectra Viewer and press Fit All Clusters; Logs tells how the last fit went.</p>
      </div>
    );
  }

  const hasStatistics = summary?.statistics_per_plane === true;
  const allResiduals = Object.values(planes?.residuals ?? {}).flat();
  const stats: [string, string | number][] = summary
    ? [
        ['Peaks', peaks.length],
        ['Clusters', summary.total_clusters],
        ['Planes', summary.total_planes],
        ['Median Q', formatPercent(median(allResiduals.map(peak => peak.q)))],
        ['Median |residual|', formatIntensity(median(allResiduals.flatMap(peak => peak.at_top.map(size))))],
        ['Noise', formatIntensity(planes?.noise_sigma)],
        ...(hasStatistics ? ([['Mean reduced χ²', formatFixed(summary.avg_redchi, 2)]] as [string, string][]) : []),
        ['Lineshape', summary.lineshape_used],
        ['Method', summary.fit_method_used],
      ]
    : [];

  const choosePlane = (next: number) => setPlane(Math.max(0, Math.min(planeCount - 1, next)));

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof HTMLInputElement) return;
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      choosePlane(plane + step);
    } else {
      const next = listed[listed.findIndex(peak => peak.id === currentId) + step];
      if (next) setSelectedId(next.id);
    }
  };

  const showPeak = (peak: FitPeak, next: number) => {
    setSelectedId(peak.id);
    choosePlane(next);
  };

  const columns: ResidueColumn<FitPeak, Exclude<PeakColumn, 'res'>>[] = [
    { id: 'height', label: 'Height', title: 'In the chosen plane', value: peak => formatIntensity(peak.planes.get(plane)?.height), cellTitle: peak => `± ${formatIntensity(peak.planes.get(plane)?.height_err)}` },
    {
      id: 'q',
      label: 'Q',
      title: 'Quality factor over all planes: rms(data − fit) / rms(data). 0 % is perfect. Point at a value to see what noise alone would give.',
      value: peak => formatPercent(residualsOf(planes, peak)?.q),
      cellTitle: peak => `Noise alone would give ${formatPercent(residualsOf(planes, peak)?.q_noise)}`,
    },
    { id: 'residual', label: 'Residual', title: 'Data − fit at the top of the peak, in the chosen plane. Sorted by size, ignoring the sign.', value: peak => formatIntensity(residualsOf(planes, peak)?.at_top[plane]) },
    {
      id: 'largest',
      label: 'Largest residual',
      title: 'Largest data − fit anywhere in the window of the peak, over all planes, and its plane',
      value: peak => {
        const largest = residualsOf(planes, peak)?.largest;
        return largest ? (
          <button
            type="button"
            title={`Show plane ${largest.plane}`}
            onClick={event => {
              event.stopPropagation();
              showPeak(peak, largest.plane);
            }}
            className="px-1 -mx-1 rounded underline decoration-dotted underline-offset-2 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            {formatIntensity(largest.residual)} (plane {largest.plane})
          </button>
        ) : '—';
      },
    },
    { id: 'cluster', label: 'Cluster', title: 'Cluster, and how many peaks were fitted together', value: peak => `${peak.clusterId ?? '—'}${peak.clusterSize > 1 ? ` (${peak.clusterSize} peaks)` : ''}` },
  ];
  const moreColumns: typeof columns = [
    { id: 'amp', label: 'Amplitude', title: 'Fitted volume in the chosen plane', value: peak => formatIntensity(peak.planes.get(plane)?.amp), cellTitle: peak => `± ${formatIntensity(peak.planes.get(plane)?.amp_err)}` },
    { id: 'center_x_ppm', label: 'X (ppm)', headerClassName: 'normal-case', value: peak => formatFixed(peak.planes.get(plane)?.center_x_ppm, 4) },
    { id: 'center_y_ppm', label: 'Y (ppm)', headerClassName: 'normal-case', value: peak => formatFixed(peak.planes.get(plane)?.center_y_ppm, 4) },
    { id: 'fwhm_x_hz', label: 'FWHM X (Hz)', headerClassName: 'normal-case', value: peak => formatFixed(peak.planes.get(plane)?.fwhm_x_hz, 2) },
    { id: 'fwhm_y_hz', label: 'FWHM Y (Hz)', headerClassName: 'normal-case', value: peak => formatFixed(peak.planes.get(plane)?.fwhm_y_hz, 2) },
  ];

  const valueOfPlane = planeValue(plane, planes?.axis);
  const row = selected?.planes.get(plane);
  const current = surface?.cluster_id === selected?.clusterId && surface?.plane === plane ? surface : null;
  const residuals = residualsOf(planes, selected);
  const residual = residuals?.at_top[plane];
  const quality = [
    residual != null && `residual ${formatIntensity(residual)} at the top of the peak`,
    current?.largest_residual != null &&
      `largest residual of the cluster ${(100 * current.largest_residual).toFixed(1)} % of the strongest point`,
    hasStatistics && row?.redchi != null && `reduced χ² ${row.redchi.toFixed(2)}`,
  ].filter(Boolean);
  const neighbours = peaks.filter(peak => peak.clusterId === selected?.clusterId && peak.id !== selected?.id);

  return (
    <div ref={root} tabIndex={-1} onKeyDown={onKeyDown} className="space-y-4 focus:outline-none">
      <SummaryBar
        title="Peak Fitting Summary"
        actions={
          <>
            <SummaryAction icon={FileText} busy={isExportingPdf} title="Data, fit and residuals of every cluster" onClick={onExportPdf}>
              Report (PDF)
            </SummaryAction>
            <SummaryAction
              icon={Download}
              primary
              title="Every peak in every plane"
              onClick={() => saveBlob(new Blob([resultsCsv(rows, planes, hasStatistics)], { type: 'text/csv' }), `fit_results_${spectrumName}.csv`)}
            >
              Export Peaks (CSV)
            </SummaryAction>
          </>
        }
      />
      {log && <div className={NOTE}>{log}</div>}
      {summary && !hasStatistics && (
        <div className={NOTE}>
          This fit was saved with the χ² of its last plane in every plane, so χ² is not shown. Run the fit again to get it
          for each plane. Heights and amplitudes are not affected. If position or width was free to change between planes,
          only their values in the first plane were saved, so the model and residuals of the other planes are off.
        </div>
      )}

      {lost.length > 0 && (
        <LostPeaksNote
          className={NOTE}
          lost={lost}
          onSelect={showPeak}
        />
      )}

      {stats.length > 0 && (
        <StatRow>
          {stats.map(([label, value]) => <StatCard key={label} label={label}>{value}</StatCard>)}
        </StatRow>
      )}

      <PlaneBar plane={plane} count={planeCount} axis={planes?.axis} onChange={choosePlane} />

      {(planesError || planes?.message) && <div className={NOTE}>No residuals: {planesError || planes?.message}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <ResidueTable
          names={ROW_NAMES}
          rows={listed}
          total={peaks.length}
          keyOf={peak => String(peak.id)}
          labelOf={peak => (
            <>
              {peak.assignment}
              {peak.planes.get(plane)?.problem && (
                <AlertTriangle
                  role="img"
                  aria-label="Peak lost in this plane"
                  className="inline w-3.5 h-3.5 ml-1.5 -mt-0.5 text-amber-800 dark:text-amber-400"
                />
              )}
            </>
          )}
          columns={columns}
          moreColumns={moreColumns}
          sortColumn={table.sortColumn}
          sortDirection={table.sortDirection}
          onSort={table.toggleSort}
          query={table.query}
          onQuery={table.setQuery}
          selected={String(currentId ?? '')}
          onSelect={key => setSelectedId(Number(key))}
          rowTitle={peak => peak.planes.get(plane)?.problem}
          fillsColumn
          note="Height, residual and amplitude are those of the chosen plane. ↑ and ↓ go through the peaks, ← and → through the planes."
        />

        {selected && (
          <div className="lg:col-span-7 space-y-4 min-w-0">
            <section aria-label="Fitted cluster" className={CARD}>
              <header className="p-4 pb-1">
                <ProfileHeading
                  title={`${selected.assignment} · plane ${plane}${valueOfPlane && ` (${valueOfPlane})`}`}
                  caption={quality.join(' · ')}
                >
                  {isLoading && <Loader2 aria-label="Loading" className="w-3.5 h-3.5 animate-spin" />}
                </ProfileHeading>
                {neighbours.length > 0 && (
                  <p className="mt-1 text-[10px] font-medium text-slate-900 dark:text-slate-200 italic">
                    Fitted together with {neighbours.slice(0, 8).map(peak => peak.assignment).join(', ')}
                    {neighbours.length > 8 && ` and ${neighbours.length - 8} more`}
                  </p>
                )}
                {row?.problem && (
                  <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-400">
                    {row.problem} Do not use its height and amplitude.
                  </p>
                )}
              </header>
              {surfaceError ? (
                <p className="flex items-start gap-1.5 px-4 py-6 text-xs text-red-700 dark:text-red-500">
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" /> {surfaceError}
                </p>
              ) : surface ? (
                <div className={surface.cluster_id === selected.clusterId ? undefined : 'opacity-30'}>
                  <ClusterFigure surface={surface} chosen={selected.assignment} />
                </div>
              ) : (
                <div className="h-[506px]" />
              )}
              <dl className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-200 tabular-nums">
                {[
                  ['Q (all planes)', `${formatPercent(residuals?.q)}, noise alone ${formatPercent(residuals?.q_noise)}`],
                  ['Height', `${formatIntensity(row?.height)} ± ${formatIntensity(row?.height_err)}`],
                  ['Amplitude', `${formatIntensity(row?.amp)} ± ${formatIntensity(row?.amp_err)}`],
                  ['Position', `${formatFixed(row?.center_x_ppm, 3)}, ${formatFixed(row?.center_y_ppm, 2)} ppm`],
                  ['FWHM', `${formatFixed(row?.fwhm_x_hz, 1)} × ${formatFixed(row?.fwhm_y_hz, 1)} Hz`],
                ].map(([label, value]) => (
                  <div key={label} className="flex gap-1.5">
                    <dt className="font-semibold">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            {planeCount > 1 && (
              <section aria-label="Height over the planes" className={CARD}>
                <h4 className="px-4 pt-4 text-sm font-bold text-slate-900 dark:text-slate-200">
                  {selected.assignment} over the planes
                </h4>
                <PlaneProfile peak={selected} plane={plane} planes={planes} onSelectPlane={choosePlane} />
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default FitResultsTab;
