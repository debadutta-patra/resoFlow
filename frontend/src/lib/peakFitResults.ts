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

export interface FittedPlanes {
  n_planes: number;
  axis: PlaneAxis;
  /** Per cluster, the RMS residual of each plane in units of the noise. */
  misfits: Record<string, (number | null)[]>;
  message: string | null;
}

export type PeakSortKey =
  | 'assignment'
  | 'cluster'
  | 'height'
  | 'amp'
  | 'misfit'
  | 'worst'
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
  for (const row of rows) {
    const plane = row.plane ?? 0;
    const name = row.assignment ?? '—';
    const key = `${name}|${row.clustid ?? ''}`;
    const sameName = byName.get(key) ?? [];
    byName.set(key, sameName);
    // Two peaks may carry one name; a second value for a plane belongs to the other peak.
    let peak = sameName.find(candidate => !candidate.planes.has(plane));
    if (!peak) {
      peak = {
        id: peaks.length,
        assignment: name,
        clusterId: row.clustid ?? null,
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

export function misfitAt(planes: FittedPlanes | null, clusterId: number | null, plane: number): number | null {
  return (clusterId != null && planes?.misfits[clusterId]?.[plane]) || null;
}

export function worstMisfit(
  planes: FittedPlanes | null,
  clusterId: number | null,
): { plane: number; misfit: number } | null {
  let worst: { plane: number; misfit: number } | null = null;
  (clusterId != null ? planes?.misfits[clusterId] : undefined)?.forEach((misfit, plane) => {
    if (misfit != null && (!worst || misfit > worst.misfit)) worst = { plane, misfit };
  });
  return worst;
}

/** Peaks the fit lost, each with the first plane it was lost in. */
export function lostPeaks(peaks: FitPeak[]): { peak: FitPeak; plane: number; planeCount: number }[] {
  return peaks.flatMap(peak => {
    const planes = [...peak.planes].filter(([, row]) => row.problem).map(([plane]) => plane);
    return planes.length ? [{ peak, plane: Math.min(...planes), planeCount: planes.length }] : [];
  });
}

function sortValue(peak: FitPeak, key: PeakSortKey, plane: number, planes: FittedPlanes | null) {
  switch (key) {
    case 'assignment':
      return peak.assignment;
    case 'cluster':
      return peak.clusterId;
    case 'misfit':
      return misfitAt(planes, peak.clusterId, plane);
    case 'worst':
      return worstMisfit(planes, peak.clusterId)?.misfit ?? null;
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

const CSV_COLUMNS = [
  'assignment', 'amp', 'amp_err', 'center_x_ppm', 'center_y_ppm', 'fwhm_x_hz', 'fwhm_y_hz', 'height',
  'height_err', 'lineshape', 'clustid', 'plane', 'sigma_x_ppm', 'sigma_y_ppm',
];

/** Every peak in every plane. Statistics that are not those of the plane are left out. */
export function resultsCsv(rows: FitResultRow[], planes: FittedPlanes | null, hasStatistics: boolean): string {
  const axis = planes?.axis;
  const header = [
    ...CSV_COLUMNS,
    'chisqr',
    'redchi',
    'misfit_x_noise',
    'problem',
    axis?.values ? `${axis.name} (${axis.unit})` : 'plane_value',
  ];
  const lines = rows.map(row => {
    const plane = row.plane ?? 0;
    return [
      ...CSV_COLUMNS.map(column => row[column]),
      hasStatistics ? row.chisqr : null,
      hasStatistics ? row.redchi : null,
      misfitAt(planes, row.clustid ?? null, plane),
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
