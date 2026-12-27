import React from 'react';
import type { LoadedPeak, SpectrumViewer } from '../../hooks/useSpectrumViewer';

const HEADERS = ['Fit', '#', 'Res #', 'Res Name', 'Assignment', 'X (ppm)', 'Y (ppm)', 'X Radius', 'Y Radius', 'Cluster', 'Peaks'];

interface NumberCellProps {
  label: string;
  value: number | string;
  step: string;
  onChange: (value: number) => void;
}

const NumberCell: React.FC<NumberCellProps> = ({ label, value, step, onChange }) => (
  <td className="px-2 py-1">
    <input
      type="number"
      step={step}
      aria-label={label}
      value={value}
      onChange={event => onChange(parseFloat(event.target.value))}
      onClick={event => event.stopPropagation()}
      className="w-20 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-blue-500 focus:outline-none"
    />
  </td>
);

/** The peaks that a fit will use: which are left out, where they are, and how large their windows are. */
const LoadedPeaks: React.FC<{ viewer: SpectrumViewer }> = ({ viewer }) => {
  const { peaks, setPeaks, selected, setSelected, setXRange, setYRange, config, excluded, isExcluded, toggleExclusion, includeAll } = viewer;

  const change = (index: number, patch: Partial<LoadedPeak>) =>
    setPeaks(previous => previous.map((peak, i) => (i === index ? { ...peak, ...patch } : peak)));
  /** Peaks that are fitted together have one window size. */
  const changeCluster = (cluster: number | undefined, patch: Partial<LoadedPeak>) =>
    setPeaks(previous => previous.map(peak => (cluster != null && peak.CLUSTID === cluster ? { ...peak, ...patch } : peak)));

  const zoomTo = (peak: LoadedPeak, index: number) => {
    const dx = (peak.X_RADIUS_PPM || config.x_radius_ppm) * 8;
    const dy = (peak.Y_RADIUS_PPM || config.y_radius_ppm) * 8;
    setSelected([index]);
    setXRange([peak.X_PPM + dx, peak.X_PPM - dx]);
    setYRange([peak.Y_PPM + dy, peak.Y_PPM - dy]);
  };

  return (
    <section aria-label="Loaded Peaks" className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-3">
        <h5 className="text-xs font-bold text-slate-900 dark:text-slate-200 flex items-center gap-1.5">
          <span>Loaded Peaks</span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-slate-200">{peaks.length}</span>
        </h5>
        {excluded.length > 0 && (
          <div className="flex items-center gap-2 text-[10px]">
            <span className="font-bold uppercase text-rose-700 dark:text-rose-400">
              {excluded.length} residue{excluded.length === 1 ? '' : 's'} excluded
            </span>
            <button type="button" onClick={includeAll} className="text-blue-700 dark:text-blue-400 hover:underline">Include all</button>
          </div>
        )}
      </div>
      <div className="overflow-auto max-h-[330px]">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider border-b border-slate-200 dark:border-slate-700 z-10">
            <tr>
              {HEADERS.map(label => <th key={label} scope="col" className={`px-2 first:px-3 py-2 whitespace-nowrap ${label.includes('ppm') ? 'normal-case' : ''}`}>{label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums whitespace-nowrap">
            {peaks.map((peak, i) => {
              const out = isExcluded(peak);
              const name = peak.ASS || `peak ${i + 1}`;
              return (
                <tr
                  key={i}
                  onClick={() => zoomTo(peak, i)}
                  className={`cursor-pointer transition-colors ${
                    selected.includes(i)
                      ? 'bg-blue-50 dark:bg-indigo-900/50 text-slate-900 dark:text-white font-semibold border-l-2 border-l-blue-600 dark:border-l-indigo-400'
                      : 'hover:bg-blue-50/60 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-200'
                  } ${out ? '[&>td:not([data-switch])]:opacity-50' : ''}`}
                >
                  <td data-switch className="px-3 py-1.5" onClick={event => event.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={!out}
                      onChange={() => toggleExclusion(peak)}
                      aria-label={`Fit ${name}`}
                      title={out ? 'Include this residue in the fit again' : 'Exclude this residue from the fit'}
                      className="w-3.5 h-3.5 accent-blue-600 cursor-pointer align-middle"
                    />
                  </td>
                  <td className="px-2 py-1.5">{i + 1}</td>
                  <td className="px-2 py-1.5">{peak.RES_NUM ?? '—'}</td>
                  <td className="px-2 py-1.5">{peak.RES_NAME ?? '—'}</td>
                  <td className="px-2 py-1.5 font-sans font-semibold">{peak.ASS || '—'}</td>
                  <NumberCell label={`X of ${name}`} step="0.001" value={peak.X_PPM != null ? peak.X_PPM.toFixed(4) : ''} onChange={value => change(i, { X_PPM: value })} />
                  <NumberCell label={`Y of ${name}`} step="0.001" value={peak.Y_PPM != null ? peak.Y_PPM.toFixed(4) : ''} onChange={value => change(i, { Y_PPM: value })} />
                  <NumberCell label={`X radius of ${name}`} step="0.001" value={peak.X_RADIUS_PPM ?? config.x_radius_ppm} onChange={value => changeCluster(peak.CLUSTID, { X_RADIUS_PPM: value })} />
                  <NumberCell label={`Y radius of ${name}`} step="0.01" value={peak.Y_RADIUS_PPM ?? config.y_radius_ppm} onChange={value => changeCluster(peak.CLUSTID, { Y_RADIUS_PPM: value })} />
                  <td className="px-2 py-1.5">{peak.CLUSTID ?? '—'}</td>
                  <td className="px-2 py-1.5">{peak.MEMCNT ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="p-2.5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-[10px] text-slate-900 dark:text-slate-200 italic">
        Click a row to zoom to its peak. Positions and radii can be edited; a radius applies to the whole cluster.
      </div>
    </section>
  );
};

export default LoadedPeaks;
