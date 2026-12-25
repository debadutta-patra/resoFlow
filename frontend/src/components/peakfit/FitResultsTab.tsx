/** Results of a peak fit: a plane, a peak, and how well its cluster was fitted there. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertCircle, Download, FileText, Loader2, Search } from 'lucide-react';
import ClusterFigure from './ClusterFigure';
import PeakTable from './PeakTable';
import PlaneBar from './PlaneBar';
import PlaneProfile from './PlaneProfile';
import LostPeaksNote from './LostPeaksNote';
import { useClusterSurface, useFittedPlanes } from '../../hooks/useFittedPlanes';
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
  type PeakSortKey,
} from '../../lib/peakFitResults';

const CARD = 'rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900';
const NOTE =
  'p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 text-xs text-amber-800 dark:text-amber-400';
const BUTTON =
  'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60';

/** Larger values first the first time a column of values is chosen. */
const TEXT_COLUMNS: PeakSortKey[] = ['assignment', 'cluster'];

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
  isExportingPdf: boolean;
  onExportPdf: () => void;
}

const FitResultsTab: React.FC<Props> = ({ base, spectrumName, rows, summary, log, isExportingPdf, onExportPdf }) => {
  const peaks = useMemo(() => peaksFromRows(rows), [rows]);
  const lost = useMemo(() => lostPeaks(peaks), [peaks]);
  const planeCount = useMemo(() => 1 + Math.max(0, ...rows.map(row => row.plane ?? 0)), [rows]);
  const { planes, error: planesError } = useFittedPlanes(base, rows);

  const [chosenPlane, setPlane] = useState(0);
  const plane = Math.min(chosenPlane, planeCount - 1);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: PeakSortKey; ascending: boolean }>({ key: 'assignment', ascending: true });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const listed = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    const matching = wanted ? peaks.filter(peak => peak.assignment.toLowerCase().includes(wanted)) : peaks;
    return sortPeaks(matching, sort.key, sort.ascending, plane, planes);
  }, [peaks, query, sort, plane, planes]);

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
    root.current?.querySelector(`[data-peak="${currentId}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [currentId]);

  if (rows.length === 0) {
    return (
      <div className="py-16 text-center text-slate-900 dark:text-slate-200">
        <Activity className="w-12 h-12 mx-auto mb-3" />
        <h3 className="text-lg font-medium">No fitting results</h3>
        <p className="text-sm mt-1">
          Go to the <strong>Spectra Viewer</strong> tab, configure fitting parameters, and click <strong>Run Fitting</strong>.
        </p>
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

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([resultsCsv(rows, planes, hasStatistics)], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `fit_results_${spectrumName}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-200">Results of the fit</h2>
        <div role="group" aria-label="Export" className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} onClick={exportCsv} title="Every peak in every plane">
            <Download className="w-4 h-4" /> Export CSV
          </button>
          <button
            type="button"
            className={BUTTON}
            onClick={onExportPdf}
            disabled={isExportingPdf}
            title="Data, fit and residuals of every cluster"
          >
            {isExportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
            Export PDF report
          </button>
        </div>
      </div>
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
          onSelect={(peak, next) => {
            setSelectedId(peak.id);
            choosePlane(next);
          }}
        />
      )}

      {stats.length > 0 && (
        <dl className="flex flex-wrap gap-3">
          {stats.map(([label, value]) => (
            <div
              key={label}
              className="flex-1 min-w-[7rem] px-3 py-2 text-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <dt className="text-xs text-slate-900 dark:text-slate-200">{label}</dt>
              <dd className="text-sm font-semibold text-slate-900 dark:text-slate-200">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <PlaneBar plane={plane} count={planeCount} axis={planes?.axis} onChange={choosePlane} />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-4 items-start">
        <div className="space-y-3 min-w-0">
          <label className="relative block">
            <span className="sr-only">Search peaks</span>
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-900 dark:text-slate-200" />
            <input
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search peaks"
              className="w-full pl-8 pr-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-200 placeholder:text-slate-900 dark:placeholder:text-slate-200"
            />
          </label>
          {(planesError || planes?.message) && <div className={NOTE}>No residuals: {planesError || planes?.message}</div>}
          <PeakTable
            peaks={listed}
            selectedId={currentId ?? null}
            plane={plane}
            planes={planes}
            sort={sort}
            onSort={key =>
              setSort(previous => ({
                key,
                ascending: previous.key === key ? !previous.ascending : TEXT_COLUMNS.includes(key),
              }))
            }
            onSelect={peak => setSelectedId(peak.id)}
            onSelectPlane={(peak, next) => {
              setSelectedId(peak.id);
              choosePlane(next);
            }}
          />
        </div>

        {selected && (
          <div className="space-y-4 min-w-0">
            <section aria-label="Fitted cluster" className={CARD}>
              <header className="px-4 pt-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-200">
                  {selected.assignment} · plane {plane}
                  {planeValue(plane, planes?.axis) && ` (${planeValue(plane, planes?.axis)})`}
                  {isLoading && <Loader2 aria-label="Loading" className="w-3.5 h-3.5 animate-spin" />}
                </h3>
                <p className="text-xs text-slate-900 dark:text-slate-200">
                  {quality.join(' · ')}
                  {quality.length > 0 && neighbours.length > 0 && <br />}
                  {neighbours.length > 0 &&
                    `Fitted together with ${neighbours.slice(0, 8).map(peak => peak.assignment).join(', ')}${
                      neighbours.length > 8 ? ` and ${neighbours.length - 8} more` : ''
                    }`}
                </p>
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
              <dl className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-3 border-t border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-200 tabular-nums">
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
                <h3 className="px-4 pt-3 text-sm font-semibold text-slate-900 dark:text-slate-200">
                  {selected.assignment} over the planes
                </h3>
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
