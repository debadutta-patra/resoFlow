import React, { useMemo, useRef, useState } from 'react';
import { useTheme } from '../../context/ThemeContext';
import type { SpectrumData, SpectrumViewer } from '../../hooks/useSpectrumViewer';
import Plot, { PLOT_COLORS } from '../Plot';

/** Place of the peak markers among the traces; the contours come before them. */
const PEAK_TRACE = 2;

/** The spectrum as contours, with the loaded peaks and their fitting windows. A click selects a peak. */
const ContourPlot: React.FC<{ viewer: SpectrumViewer; data: SpectrumData }> = ({ viewer, data }) => {
  const { peaks, selected, setSelected, config, xRange, setXRange, yRange, setYRange } = viewer;
  const isDark = useTheme().theme === 'dark';
  const [dragMode, setDragMode] = useState<any>('zoom');
  const lastSelection = useRef(0);

  const traces = useMemo(() => {
    const contour = (x: SpectrumData['xs_pos'], y: SpectrumData['ys_pos'], color: string, name: string) => ({
      x, y, name, mode: 'lines', type: 'scattergl', line: { width: 0.6, color }, hoverinfo: 'skip',
    });
    const all: any[] = [
      contour(data.xs_pos, data.ys_pos, PLOT_COLORS.primary, 'Positive'),
      contour(data.xs_neg, data.ys_neg, PLOT_COLORS.secondary, 'Negative'),
    ];
    if (peaks.length > 0) {
      all.push({
        x: peaks.map(peak => peak.X_PPM),
        y: peaks.map(peak => peak.Y_PPM),
        text: peaks.map(peak => peak.ASS || ''),
        name: 'Peaks',
        mode: 'markers+text',
        type: 'scatter',
        marker: { color: PLOT_COLORS.success, size: 6, symbol: 'cross', line: { width: 1, color: isDark ? '#10b981' : '#065f46' } },
        selected: { marker: { color: PLOT_COLORS.warning, size: 10 } },
        unselected: { marker: { opacity: 0.6 } },
        selectedpoints: selected,
        textposition: 'top center',
        textfont: { size: 11, color: isDark ? '#f1f5f9' : '#374151', weight: 'bold' },
        hovertemplate: '%{text}<br>X: %{x:.4f} ppm<br>Y: %{y:.4f} ppm<extra></extra>',
      });
    }
    return all;
  }, [data, peaks, selected, isDark]);

  const layout = useMemo(() => {
    const chosen = new Set(selected);
    const axis = (label: string, range: [number, number] | null) => ({
      title: { text: label },
      range: range || undefined,
      autorange: range ? (false as any) : ('reversed' as any),
      showgrid: false,
    });
    return {
      margin: { l: 60, r: 30, t: 30, b: 60 },
      xaxis: axis(data.xlabel || '', xRange),
      yaxis: axis(data.ylabel || '', yRange),
      dragmode: dragMode,
      shapes: peaks.map((peak, i) => {
        const [x, y] = [peak.X_PPM || 0, peak.Y_PPM || 0];
        const rx = peak.X_RADIUS_PPM || config.x_radius_ppm || 0.02;
        const ry = peak.Y_RADIUS_PPM || config.y_radius_ppm || 0.2;
        const color = chosen.has(i) ? PLOT_COLORS.warning : PLOT_COLORS.success;
        return {
          type: 'circle' as const,
          xref: 'x' as const,
          yref: 'y' as const,
          x0: x - rx,
          x1: x + rx,
          y0: y - ry,
          y1: y + ry,
          line: { color: `${color}${chosen.has(i) ? 'b3' : '59'}`, width: 1, dash: 'dot' as const },
          fillcolor: `${color}${chosen.has(i) ? '33' : '26'}`,
        };
      }),
      uirevision: 'constant',
    };
  }, [data, xRange, yRange, dragMode, peaks, selected, config.x_radius_ppm, config.y_radius_ppm]);

  const showAll = () => {
    setXRange(null);
    setYRange(null);
    setSelected([]);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3">
        <h5 className="text-xs font-bold text-slate-900 dark:text-slate-200">Contours</h5>
        <button
          type="button"
          onClick={showAll}
          className="text-xs font-semibold px-2.5 py-1 -my-1 bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 text-slate-900 dark:text-slate-200 rounded-lg border border-slate-200 dark:border-slate-600 transition-colors"
        >
          Reset Zoom &amp; Selection
        </button>
      </div>
      <Plot
        data={traces}
        layout={layout}
        style={{ width: '100%', height: '950px' }}
        onRelayout={(event: any) => {
          if (event.dragmode) setDragMode(event.dragmode);
          if (event['xaxis.range[0]'] !== undefined) setXRange([event['xaxis.range[0]'], event['xaxis.range[1]']]);
          if (event['yaxis.range[0]'] !== undefined) setYRange([event['yaxis.range[0]'], event['yaxis.range[1]']]);
          if (event['xaxis.autorange'] === true) showAll();
        }}
        onSelected={(event: any) => {
          lastSelection.current = Date.now();
          if (!event?.points) return;
          setSelected(
            event.points
              .filter((point: any) => point.curveNumber === PEAK_TRACE && point.pointIndex != null)
              .map((point: any) => point.pointIndex),
          );
        }}
        onClick={(event: any) => {
          // The end of a box selection also arrives as a click.
          if (Date.now() - lastSelection.current < 300) return;
          const point = event.points?.[0];
          setSelected(point?.curveNumber === PEAK_TRACE && point.pointIndex != null ? [point.pointIndex] : []);
        }}
      />
    </div>
  );
};

export default ContourPlot;
