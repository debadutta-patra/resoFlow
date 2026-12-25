/** Saved peak fits: one entry per peak, with its values in every plane. */

export interface FitResultRow {
  assignment?: string;
  clustid?: number;
  memcnt?: number;
  plane?: number;
  lineshape?: string;
  center_x_ppm?: number;
  center_y_ppm?: number;
  fwhm_x_hz?: number;
  fwhm_y_hz?: number;
  amp?: number;
  amp_err?: number | null;
  height?: number;
  height_err?: number | null;
  chisqr?: number;
  redchi?: number;
  /** Why the fit no longer describes this peak in this plane; absent when it does. */
  problem?: string;
  [key: string]: any;
}

export interface FittingSummary {
  total_peaks_fitted: number;
  total_clusters: number;
  total_planes: number;
  avg_chisqr: number;
  avg_redchi?: number | null;
  lineshape_used: string;
  fit_method_used: string;
  /** False for older fits, whose statistics are those of the last plane in every plane. */
  statistics_per_plane?: boolean;
}

export interface FitPeak {
  id: number;
  assignment: string;
  clusterId: number | null;
  /** Place among the peaks of its cluster, as in `FittedPlanes.residuals`. */
  clusterIndex: number;
  /** Peaks fitted together with this one, itself included. */
  clusterSize: number;
  planes: Map<number, FitResultRow>;
}

export interface PlaneAxis {
  name: string;
  unit: string;
  /** One value per plane; null is a reference plane. Null as a whole when no list matches. */
  values: (number | null)[] | null;
}

/** Data − fit, in the units of the spectrum. */
export interface PeakResiduals {
  /** At the top of the peak, one value per plane. */
  at_top: (number | null)[];
  /** The one farthest from zero in the window of the peak, over all planes. */
  largest: { plane: number; residual: number } | null;
  /** Quality factor, rms(data − fit) / rms(data) in that window over all planes; 0 is perfect. */
  q: number | null;
  /** The quality factor that noise alone would give. */
  q_noise: number | null;
}

export interface FittedPlanes {
  n_planes: number;
  axis: PlaneAxis;
  /** Per cluster, one entry per peak. */
  residuals: Record<string, PeakResiduals[]>;
  noise_sigma: number | null;
  message: string | null;
}

export type PeakSortKey =
  | 'assignment'
  | 'cluster'
  | 'height'
  | 'amp'
  | 'residual'
  | 'largest'
  | 'q'
  | 'center_x_ppm'
  | 'center_y_ppm'
  | 'fwhm_x_hz'
  | 'fwhm_y_hz';

/** One row per peak and plane, from the nested format or the older flat one. */
export function flattenResults(results: any[]): FitResultRow[] {
  return (results ?? []).flatMap(({ planes, ...shared }) =>
    Array.isArray(planes) ? planes.map((plane: any) => ({ ...shared, ...plane })) : [shared],
  );
}

export function peaksFromRows(rows: FitResultRow[]): FitPeak[] {
  const peaks: FitPeak[] = [];
  const byName = new Map<string, FitPeak[]>();
  const inCluster = new Map<number | null, number>();
  for (const row of rows) {
    const plane = row.plane ?? 0;
    const name = row.assignment ?? '—';
    const key = `${name}|${row.clustid ?? ''}`;
    const sameName = byName.get(key) ?? [];
    byName.set(key, sameName);
    // Two peaks may carry one name; a second value for a plane belongs to the other peak.
    let peak = sameName.find(candidate => !candidate.planes.has(plane));
    if (!peak) {
      const clusterId = row.clustid ?? null;
      const clusterIndex = inCluster.get(clusterId) ?? 0;
      inCluster.set(clusterId, clusterIndex + 1);
      peak = {
        id: peaks.length,
        assignment: name,
        clusterId,
        clusterIndex,
        clusterSize: row.memcnt ?? 1,
        planes: new Map(),
      };
      sameName.push(peak);
      peaks.push(peak);
    }
    peak.planes.set(plane, row);
  }
  return peaks;
}

export function residualsOf(planes: FittedPlanes | null, peak: FitPeak | null): PeakResiduals | undefined {
  return peak?.clusterId != null ? planes?.residuals[peak.clusterId]?.[peak.clusterIndex] : undefined;
}

/** Peaks the fit lost, each with the first plane it was lost in. */
export function lostPeaks(peaks: FitPeak[]): { peak: FitPeak; plane: number; planeCount: number }[] {
  return peaks.flatMap(peak => {
    const planes = [...peak.planes].filter(([, row]) => row.problem).map(([plane]) => plane);
    return planes.length ? [{ peak, plane: Math.min(...planes), planeCount: planes.length }] : [];
  });
}

const size = (value: number | null | undefined) => (value == null ? null : Math.abs(value));

function sortValue(peak: FitPeak, key: PeakSortKey, plane: number, planes: FittedPlanes | null) {
  switch (key) {
    case 'assignment':
      return peak.assignment;
    case 'cluster':
      return peak.clusterId;
    // By size: the sign says only on which side of the data the fit lies.
    case 'residual':
      return size(residualsOf(planes, peak)?.at_top[plane]);
    case 'largest':
      return size(residualsOf(planes, peak)?.largest?.residual);
    case 'q':
      return residualsOf(planes, peak)?.q ?? null;
    default:
      return peak.planes.get(plane)?.[key] ?? null;
  }
}

/** Sorted copy; peaks without a value stay at the end in both directions. */
export function sortPeaks(
  peaks: FitPeak[],
  key: PeakSortKey,
  ascending: boolean,
  plane: number,
  planes: FittedPlanes | null,
): FitPeak[] {
  const direction = ascending ? 1 : -1;
  return peaks
    .map(peak => ({ peak, value: sortValue(peak, key, plane, planes) }))
    .sort((a, b) => {
      if (a.value == null || b.value == null) {
        return Number(a.value == null) - Number(b.value == null) || a.peak.id - b.peak.id;
      }
      const order =
        typeof a.value === 'string'
          ? a.value.localeCompare(String(b.value), undefined, { numeric: true })
          : a.value - (b.value as number);
      return direction * order || a.peak.id - b.peak.id;
    })
    .map(({ peak }) => peak);
}

/** What the plane was recorded with, e.g. "106.5 ppm" or "reference"; empty when unknown. */
export function planeValue(plane: number, axis: PlaneAxis | undefined): string {
  if (!axis?.values || plane >= axis.values.length) return '';
  const value = axis.values[plane];
  return value == null ? 'reference' : `${Number(value.toPrecision(6))} ${axis.unit}`;
}

export function formatIntensity(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toExponential(2) : '—';
}

export function formatFixed(value: number | null | undefined, digits: number): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '—';
}

export function formatPercent(fraction: number | null | undefined): string {
  return typeof fraction === 'number' && Number.isFinite(fraction) ? `${(100 * fraction).toFixed(1)} %` : '—';
}

const CSV_COLUMNS = [
  'assignment', 'amp', 'amp_err', 'center_x_ppm', 'center_y_ppm', 'fwhm_x_hz', 'fwhm_y_hz', 'height',
  'height_err', 'lineshape', 'clustid', 'plane', 'sigma_x_ppm', 'sigma_y_ppm',
];

/** Every peak in every plane. Statistics that are not those of the plane are left out. */
export function resultsCsv(rows: FitResultRow[], planes: FittedPlanes | null, hasStatistics: boolean): string {
  const axis = planes?.axis;
  const residuals = new Map<FitResultRow, (number | null | undefined)[]>();
  for (const peak of peaksFromRows(rows)) {
    const own = residualsOf(planes, peak);
    for (const [plane, row] of peak.planes) residuals.set(row, [own?.at_top[plane], own?.q, own?.q_noise]);
  }
  const header = [
    ...CSV_COLUMNS,
    'chisqr',
    'redchi',
    'residual',
    'q_all_planes',
    'q_noise_only',
    'problem',
    axis?.values ? `${axis.name} (${axis.unit})` : 'plane_value',
  ];
  const lines = rows.map(row => {
    const plane = row.plane ?? 0;
    return [
      ...CSV_COLUMNS.map(column => row[column]),
      hasStatistics ? row.chisqr : null,
      hasStatistics ? row.redchi : null,
      ...(residuals.get(row) ?? [null, null, null]),
      row.problem,
      axis?.values?.[plane],
    ];
  });
  return [header, ...lines].map(cells => cells.map(csvCell).join(',')).join('\n');
}

function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
