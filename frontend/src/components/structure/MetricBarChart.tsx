/**
 * Metric Bar Chart - Plotly bar chart along sequence with linked hover/click.
 */

import React, { useMemo } from 'react';
import Plot from '../Plot';
import type { MappedResidue, ViewerSettings } from '../../lib/structureViewer';
import { getColorForValue, computeValueRange, normalizeValue } from '../../lib/structureViewer';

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
  // Group by structure residue position for bar chart
  const barData = useMemo(() => {
    const grouped = new Map<number, MappedResidue[]>();
    for (const r of residues) {
      const list = grouped.get(r.struct_res_num) || [];
      list.push(r);
      grouped.set(r.struct_res_num, list);
    }
    
    return Array.from(grouped.entries())
      .sort(([a], [b]) => a - b)
      .map(([pos, items]) => {
        const withData = items.filter(i => i.has_data);
        const value = withData.length > 0 
          ? Math.max(...withData.map(i => Math.abs(i.value || 0)))
          : null;
        const hasData = value !== null;
        const first = items[0];
        
        return {
          position: pos,
          label: String(pos),
          value,
          has_data: hasData,
          color: hasData 
            ? getColorForValue(
                value !== null ? value : 0,
                settings.palette as any,
                true
              ) 
            : '#94a3b8',
          residue: first,
        };
      });
  }, [residues, settings]);
  
  const { min, max } = useMemo(
    () => computeValueRange(residues, settings.scale, settings.use_abs_for_thickness),
    [residues, settings.scale, settings.use_abs_for_thickness]
  );
  
  const barsWithColors = useMemo(() => 
    barData.map(bar => ({
      ...bar,
      color: bar.has_data && bar.value !== null
        ? getColorForValue(
            normalizeValue(bar.value, settings.scale, min, max, settings.use_abs_for_thickness),
            settings.palette as any,
            true
          )
        : '#94a3b8',
    })), [barData, settings.palette, settings.scale, min, max, settings.use_abs_for_thickness]);
  
  const xValues = barsWithColors.map(b => b.position);
  const yValues = barsWithColors.map(b => b.value ?? 0);
  const colors = barsWithColors.map(b => b.color);
  
  function getLineColors(
    bars: { position: number }[],
    selected: MappedResidue | null,
    highlighted: MappedResidue | null
  ): string[] {
    return bars.map(b => 
      selected && selected.struct_res_num === b.position ? '#ef4444' :
      highlighted && highlighted.struct_res_num === b.position ? '#6366f1' :
      'transparent'
    );
  }

  function getLineWidths(
    bars: { position: number }[],
    selected: MappedResidue | null,
    highlighted: MappedResidue | null
  ): number[] {
    return bars.map(b => 
      selected && selected.struct_res_num === b.position ? 2 :
      highlighted && highlighted.struct_res_num === b.position ? 1.5 : 0
    );
  }
  
  const lineColors = getLineColors(barsWithColors, selectedResidue ?? null, highlightedResidue ?? null);
  const lineWidths = getLineWidths(barsWithColors, selectedResidue ?? null, highlightedResidue ?? null);
  
  const labels = barsWithColors.map(b => 
    b.has_data 
      ? b.residue.nmr_key + ' (' + b.residue.struct_res_name + (b.residue.struct_ins_code || '') + ') ' + (b.value?.toFixed(2) ?? '') + ' ' + metricUnit
      : b.residue.nmr_key + ' - No data'
  );
  
  // Build trace object step by step to avoid TypeScript issues
  const traceMarker = {
    color: colors,
    line: {
      color: lineColors,
      width: lineWidths,
    },
    opacity: barsWithColors.map(b => b.has_data ? 0.9 : 0.4),
    hoverinfo: 'text' as const,
    hovertext: labels,
    customdata: barsWithColors.map(b => b.residue.nmr_key),
  };
  
  const trace = {
    x: xValues,
    y: yValues,
    type: 'bar' as const,
    marker: traceMarker,
  };
  
  const titleText = metricUnit ? metricLabel + ' (' + metricUnit + ')' : metricLabel;
  
  const layout = {
    title: titleText,
    xaxis: {
      title: 'Residue Position',
      type: 'category' as const,
      tickangle: -45,
      automargin: true,
    },
    yaxis: {
      title: metricUnit ? metricUnit : 'Value',
      zeroline: false,
    },
    margin: { l: 60, r: 20, b: 80, t: 40 },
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
      const nmrKey = point.customdata;
      const residue = residues.find(r => r.nmr_key === nmrKey);
      onHover?.(residue || null);
    } else {
      onHover?.(null);
    }
  };
  
  const handleClick = (event: any) => {
    if (event.points && event.points.length > 0) {
      const point = event.points[0];
      const nmrKey = point.customdata;
      const residue = residues.find(r => r.nmr_key === nmrKey);
      onClick?.(residue || null);
    }
  };
  
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
        {metricUnit ? metricLabel + ' (' + metricUnit + ')' : metricLabel}
      </h3>
      <Plot
        data={[trace]}
        layout={layout}
        config={config}
        style={{ height: 300 }}
        onHover={handleHover}
        onUnhover={() => onHover?.(null)}
        onClick={handleClick}
      />
      <div className="mt-2 flex items-center gap-4 text-xs text-slate-500">
        <span>
          <span className="inline-block w-3 h-3 rounded mr-1" style={{ backgroundColor: '#6366f1' }}></span>
          Hovered
        </span>
        <span>
          <span className="inline-block w-3 h-3 rounded mr-1" style={{ backgroundColor: '#ef4444' }}></span>
          Selected
        </span>
        <span>
          <span className="inline-block w-3 h-3 rounded mr-1" style={{ backgroundColor: '#94a3b8' }}></span>
          No data
        </span>
      </div>
    </div>
  );
};

export default MetricBarChart;