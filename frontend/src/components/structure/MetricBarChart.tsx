/**
 * Metric Bar Chart - Plotly bar chart along sequence with linked hover/click.
 */

import React, { useMemo } from 'react';
import Plot from '../Plot';
import type { MappedResidue, ViewerSettings } from '../../lib/structureViewer';
import {
  resolveColorSpec,
  buildBarSeries,
  statusColor,
  statusColorsFromSettings,
  STATUS_LABELS,
} from '../../lib/structureViewer';
import { StatusLegend } from './StatusLegend';

interface MetricBarChartProps {
  residues: MappedResidue[];
  settings: ViewerSettings;
  metricLabel: string;
  metricUnit: string;
  highlightedResidue?: MappedResidue | null;
  selectedResidue?: MappedResidue | null;
  onHover?: (residue: MappedResidue | null) => void;
  onClick?: (residue: MappedResidue | null) => void;
}

export const MetricBarChart: React.FC<MetricBarChartProps> = ({
  residues,
  settings,
  metricLabel,
  metricUnit,
  highlightedResidue,
  selectedResidue,
  onHover,
  onClick,
}) => {
  // One bar per (chain, residue). Grouping by number alone would merge chains
  // in a homo-oligomer and silently drop one chain's value.
  const barData = useMemo(() => buildBarSeries(residues), [residues]);

  // Same resolver as the 3D view and the table, so bar colours cannot drift.
  const colorSpec = useMemo(() => resolveColorSpec(residues, settings), [residues, settings]);
  const statusColors = useMemo(() => statusColorsFromSettings(settings), [settings]);

  const barsWithColors = useMemo(
    () =>
      barData.map(bar => ({
        ...bar,
        color:
          bar.value !== null && bar.residue.status === 'ok'
            ? colorSpec.colorFor(bar.value)
            : statusColor(bar.residue.status, statusColors),
      })),
    [barData, colorSpec, statusColors]
  );

  const xValues = barsWithColors.map(b => b.label);
  const yValues = barsWithColors.map(b => b.value ?? 0);
  const colors = barsWithColors.map(b => b.color);
  
  const residueKey = (r: MappedResidue | null | undefined): string | null =>
    r ? `${r.chain}|${r.struct_res_num}` : null;

  function getLineColors(
    bars: { key: string }[],
    selected: MappedResidue | null,
    highlighted: MappedResidue | null
  ): string[] {
    const selectedKey = residueKey(selected);
    const highlightedKey = residueKey(highlighted);
    return bars.map(b =>
      selectedKey === b.key ? '#ef4444' :
      highlightedKey === b.key ? '#6366f1' :
      'transparent'
    );
  }

  function getLineWidths(
    bars: { key: string }[],
    selected: MappedResidue | null,
    highlighted: MappedResidue | null
  ): number[] {
    const selectedKey = residueKey(selected);
    const highlightedKey = residueKey(highlighted);
    return bars.map(b =>
      selectedKey === b.key ? 2 :
      highlightedKey === b.key ? 1.5 : 0
    );
  }

  const lineColors = getLineColors(barsWithColors, selectedResidue ?? null, highlightedResidue ?? null);
  const lineWidths = getLineWidths(barsWithColors, selectedResidue ?? null, highlightedResidue ?? null);

  const formatValue = (value: number | null, error: number | null | undefined): string => {
    if (value === null) return 'no data';
    const rounded = value.toFixed(2);
    return error !== null && error !== undefined ? `${rounded} \u00B1 ${error.toFixed(2)}` : rounded;
  };

  const labels = barsWithColors.map(b =>
    b.residue.status === 'ok' && b.value !== null
      ? b.residue.nmr_key + ' (' + b.residue.struct_res_name + (b.residue.struct_ins_code || '') + ') ' +
        formatValue(b.value, b.residue.error) + ' ' + metricUnit
      : b.residue.nmr_key + ' - ' + STATUS_LABELS[b.residue.status]
  );

  // Error bars only when the metric actually carries uncertainties.
  const errors = barsWithColors.map(b =>
    b.value !== null && b.residue.error !== null && Number.isFinite(b.residue.error)
      ? (b.residue.error as number)
      : null
  );
  const hasErrors = errors.some(e => e !== null);

  // Build trace object step by step to avoid TypeScript issues
  const traceMarker = {
    color: colors,
    line: {
      color: lineColors,
      width: lineWidths,
    },
    opacity: barsWithColors.map(b => (b.value !== null ? 0.9 : 0.4)),
    hoverinfo: 'text' as const,
    hovertext: labels,
    customdata: barsWithColors.map(b => b.residue.nmr_key),
  };
  
  const trace = {
    x: xValues,
    y: yValues,
    type: 'bar' as const,
    marker: traceMarker,
    ...(hasErrors
      ? {
          error_y: {
            type: 'data' as const,
            array: errors,
            visible: true,
            color: '#64748b',
            thickness: 1,
            width: 2,
          },
        }
      : {}),
  };
  
  const layout = {
    // The card header already shows the metric; a Plotly title would only
    // steal height from a short panel.
    title: undefined,
    bargap: 0.35,
    xaxis: {
      title: 'Residue Position',
      type: 'category' as const,
      tickangle: -45,
      automargin: true,
      // With many residues Plotly thins the labels itself; the hover text
      // always carries the full identity.
      tickmode: 'auto' as const,
    },
    yaxis: {
      title: metricUnit ? metricUnit : 'Value',
      // A signed metric is meaningless without its zero line.
      zeroline: colorSpec.range.diverging,
      zerolinecolor: '#94a3b8',
    },
    margin: { l: 56, r: 16, b: 64, t: 8 },
    dragmode: false as const,
    hovermode: 'closest' as const,
  };
  
  const config = {
    responsive: true,
    displaylogo: false,
    modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d'],
  };
  
  const handleHover = (event: any) => {
    if (event.points && event.points.length > 0) {
      const point = event.points[0];
      // Index into barsWithColors, not a lookup by nmr_key: with map-all-chains
      // the same key exists once per chain and find() would always return A.
      const bar = barsWithColors[point.pointNumber as number];
      onHover?.(bar?.residue ?? null);
    } else {
      onHover?.(null);
    }
  };
  
  const handleClick = (event: any) => {
    if (event.points && event.points.length > 0) {
      const point = event.points[0];
      const bar = barsWithColors[point.pointNumber as number];
      onClick?.(bar?.residue ?? null);
    }
  };
  
  return (
    <div className="h-full flex flex-col bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
      <h3 className="flex-none text-sm font-semibold text-slate-900 dark:text-white mb-1">
        {metricUnit ? metricLabel + ' (' + metricUnit + ')' : metricLabel}
      </h3>
      <div className="flex-1 min-h-0">
        <Plot
          data={[trace]}
          layout={layout}
          config={config}
          style={{ width: '100%', height: '100%' }}
          onHover={handleHover}
          onUnhover={() => onHover?.(null)}
          onClick={handleClick}
        />
      </div>
      <div className="flex-none mt-1 flex items-center gap-4 text-xs text-slate-900 dark:text-slate-200 flex-wrap">
        <span>
          <span className="inline-block w-3 h-3 rounded mr-1" style={{ backgroundColor: '#6366f1' }}></span>
          Hovered
        </span>
        <span>
          <span className="inline-block w-3 h-3 rounded mr-1" style={{ backgroundColor: '#ef4444' }}></span>
          Selected
        </span>
        <StatusLegend />
      </div>
    </div>
  );
};

export default MetricBarChart;