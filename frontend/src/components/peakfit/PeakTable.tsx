/** One row per fitted peak, with its values in the chosen plane. */
import React from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import {
  formatFixed,
  formatIntensity,
  formatPercent,
  residualsOf,
  type FitPeak,
  type FittedPlanes,
  type PeakSortKey,
} from '../../lib/peakFitResults';

const COLUMNS: { key: PeakSortKey; label: string; title?: string }[] = [
  { key: 'assignment', label: 'Peak' },
  { key: 'height', label: 'Height', title: 'In the chosen plane' },
  { key: 'q', label: 'Q', title: 'Quality factor over all planes: rms(data − fit) / rms(data). 0 % is perfect. Point at a value to see what noise alone would give.' },
  { key: 'residual', label: 'Residual', title: 'Data − fit at the top of the peak, in the chosen plane. Sorted by size, ignoring the sign.' },
  { key: 'largest', label: 'Largest residual', title: 'Largest data − fit anywhere in the window of the peak, over all planes, and its plane' },
  { key: 'cluster', label: 'Cluster', title: 'Cluster, and how many peaks were fitted together' },
  { key: 'amp', label: 'Amplitude', title: 'Fitted volume in the chosen plane' },
  { key: 'center_x_ppm', label: 'X (ppm)' },
  { key: 'center_y_ppm', label: 'Y (ppm)' },
  { key: 'fwhm_x_hz', label: 'FWHM X (Hz)' },
  { key: 'fwhm_y_hz', label: 'FWHM Y (Hz)' },
];

interface Props {
  peaks: FitPeak[];
  selectedId: number | null;
  plane: number;
  planes: FittedPlanes | null;
  sort: { key: PeakSortKey; ascending: boolean };
  onSort: (key: PeakSortKey) => void;
  onSelect: (peak: FitPeak) => void;
  onSelectPlane: (peak: FitPeak, plane: number) => void;
}

const PeakTable: React.FC<Props> = ({ peaks, selectedId, plane, planes, sort, onSort, onSelect, onSelectPlane }) => (
  <div className="overflow-auto max-h-[44rem] rounded-lg border border-slate-200 dark:border-slate-700">
    <table className="w-full text-xs tabular-nums">
      <thead className="bg-slate-100 dark:bg-slate-800 sticky top-0 z-10">
        <tr>
          {COLUMNS.map(({ key, label, title }) => (
            <th scope="col"
              key={key}
              aria-sort={sort.key === key ? (sort.ascending ? 'ascending' : 'descending') : undefined}
              className="text-left font-semibold whitespace-nowrap"
            >
              <button
                type="button"
                title={title}
                onClick={() => onSort(key)}
                className="flex items-center gap-1 w-full px-2.5 py-2 text-slate-900 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                {label}
                {sort.key === key && (sort.ascending ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {peaks.map(peak => {
          const row = peak.planes.get(plane);
          const residuals = residualsOf(planes, peak);
          const largest = residuals?.largest;
          const isSelected = peak.id === selectedId;
          return (
            <tr
              key={peak.id}
              data-peak={peak.id}
              aria-selected={isSelected}
              onClick={() => onSelect(peak)}
              className={`cursor-pointer whitespace-nowrap text-slate-900 dark:text-slate-200 ${
                isSelected ? 'bg-blue-50 dark:bg-indigo-900/50 font-semibold border-l-2 border-l-blue-600 dark:border-l-indigo-400' : 'hover:bg-blue-50/60 dark:hover:bg-indigo-900/20'
              }`}
            >
              <td className="px-2.5 py-1.5 font-medium" title={row?.problem}>
                {peak.assignment}
                {row?.problem && (
                  <AlertTriangle
                    role="img"
                    aria-label="Peak lost in this plane"
                    className="inline w-3.5 h-3.5 ml-1.5 -mt-0.5 text-amber-800 dark:text-amber-400"
                  />
                )}
              </td>
              <td className="px-3 py-2" title={`± ${formatIntensity(row?.height_err)}`}>{formatIntensity(row?.height)}</td>
              <td className="px-3 py-2" title={`Noise alone would give ${formatPercent(residuals?.q_noise)}`}>
                {formatPercent(residuals?.q)}
              </td>
              <td className="px-3 py-2">{formatIntensity(residuals?.at_top[plane])}</td>
              <td className="px-3 py-1">
                {largest ? (
                  <button
                    type="button"
                    title={`Show plane ${largest.plane}`}
                    onClick={event => {
                      event.stopPropagation();
                      onSelectPlane(peak, largest.plane);
                    }}
                    className="px-1 -mx-1 py-1 rounded underline decoration-dotted underline-offset-2 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    {formatIntensity(largest.residual)} (plane {largest.plane})
                  </button>
                ) : (
                  '—'
                )}
              </td>
              <td className="px-3 py-2">
                {peak.clusterId ?? '—'}
                {peak.clusterSize > 1 && ` (${peak.clusterSize} peaks)`}
              </td>
              <td className="px-3 py-2" title={`± ${formatIntensity(row?.amp_err)}`}>{formatIntensity(row?.amp)}</td>
              <td className="px-3 py-2">{formatFixed(row?.center_x_ppm, 4)}</td>
              <td className="px-3 py-2">{formatFixed(row?.center_y_ppm, 4)}</td>
              <td className="px-3 py-2">{formatFixed(row?.fwhm_x_hz, 2)}</td>
              <td className="px-3 py-2">{formatFixed(row?.fwhm_y_hz, 2)}</td>
            </tr>
          );
        })}
        {peaks.length === 0 && (
          <tr>
            <td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-slate-900 dark:text-slate-200">
              No peak matches the search.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  </div>
);

export default PeakTable;
