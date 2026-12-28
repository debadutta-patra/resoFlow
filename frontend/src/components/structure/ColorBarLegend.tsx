/**
 * On-screen colour bar.
 *
 * Mirrors what the export composes (lib/legend.ts), so the legend you see is
 * the legend you download. Styled lightly so it reads over a light or dark
 * structure.
 */

import React, { useMemo } from 'react';
import type { MappedResidue, ViewerSettings } from '../../lib/structureViewer';
import { formatRangeBound, resolveColorSpec } from '../../lib/structureViewer';
import { legendColorAt, legendTicks, type LegendData } from '../../lib/legend';

interface ColorBarLegendProps {
  residues: MappedResidue[];
  settings: ViewerSettings;
  metricLabel: string;
  metricUnit: string;
}

export const ColorBarLegend: React.FC<ColorBarLegendProps> = ({
  residues,
  settings,
  metricLabel,
  metricUnit,
}) => {
  const spec = useMemo(() => resolveColorSpec(residues, settings), [residues, settings]);

  const data: LegendData = useMemo(
    () => ({
      min: spec.range.min,
      max: spec.range.max,
      signed: spec.range.diverging,
      log: spec.range.log,
      palette: spec.palette,
      reverse: settings.reverse,
      label: metricLabel,
      unit: metricUnit,
    }),
    [spec.range.min, spec.range.max, spec.range.diverging, spec.range.log, spec.palette, settings.reverse, metricLabel, metricUnit]
  );

  const gradient = useMemo(
    () =>
      'linear-gradient(90deg, ' +
      [0, 0.25, 0.5, 0.75, 1].map(t => legendColorAt(data, t)).join(', ') +
      ')',
    [data]
  );

  const ticks = legendTicks(data);
  const span = data.max - data.min || 1;

  return (
    <div
      className="pointer-events-none select-none rounded-lg bg-white/90 dark:bg-slate-900/85 shadow-sm border border-slate-200 dark:border-slate-700 px-3 py-2"
      style={{ maxWidth: 260 }}
      aria-hidden="true"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs font-semibold text-slate-900 dark:text-white">
          {metricLabel}
          {metricUnit ? ` (${metricUnit})` : ''}
        </span>
        <span className="text-[10px] text-slate-900 dark:text-slate-200">
          {data.palette}
          {data.reverse ? ' (reversed)' : ''}
        </span>
      </div>

      <div className="mt-1 h-2.5 w-full rounded-sm" style={{ background: gradient }} />

      <div className="relative mt-0.5 h-4">
        {ticks.map((tick, index) => {
          const ratio = (tick - data.min) / span;
          return (
            <span
              key={`${tick}-${index}`}
              className="absolute text-[10px] text-slate-900 dark:text-slate-200 font-mono"
              style={{
                left: `${ratio * 100}%`,
                transform:
                  index === 0
                    ? 'translateX(0)'
                    : index === ticks.length - 1
                      ? 'translateX(-100%)'
                      : 'translateX(-50%)',
              }}
            >
              {formatRangeBound(tick, data.log)}
            </span>
          );
        })}
        {data.log && (
          <span className="absolute left-1/2 -translate-x-1/2 text-[10px] text-slate-900 dark:text-slate-200">
            log scale
          </span>
        )}
      </div>
    </div>
  );
};

export default ColorBarLegend;
