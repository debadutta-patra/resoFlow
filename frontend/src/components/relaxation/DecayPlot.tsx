import React from 'react';
import { Activity as ActivityIcon } from 'lucide-react';
import Plot, { PLOT_COLORS } from '../Plot';
import type { PeakResult } from './types';

interface DecayPlotProps {
  selectedPeak: PeakResult | null;
  plotColor: string;
  observedColor: string;
}

/** Intensities of one residue over the delay, with the fitted decay. */
export const DecayPlot: React.FC<DecayPlotProps> = ({ selectedPeak, plotColor, observedColor }) => {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 p-8 flex flex-col justify-center min-h-[500px] shadow-sm relative overflow-hidden">
        <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
            <ActivityIcon className="w-64 h-64 text-slate-900 dark:text-white" />
        </div>
        {selectedPeak ? (
             <Plot
                data={[
                    {
                        x: selectedPeak.times,
                        y: selectedPeak.intensities,
                        type: 'scatter',
                        mode: 'markers' as 'markers',
                         name: 'Observed',
                         marker: { color: observedColor, size: 12, line: { color: 'white', width: 2 } },
                         error_y: {
                            type: 'data' as 'data',
                            array: selectedPeak.intensities_err || [],
                            visible: true,
                            color: observedColor,
                            thickness: 1,
                            width: 3
                         }
                     },
                    // Shaded Uncertainty Region
                    ...(selectedPeak.fit_times_dense && selectedPeak.fit_uncertainty_dense ? [
                        {
                            x: [...selectedPeak.fit_times_dense, ...[...selectedPeak.fit_times_dense].reverse()],
                            y: [
                                ...selectedPeak.fit_intensities_dense!.map((v, i) => v + selectedPeak.fit_uncertainty_dense![i]),
                                ...[...selectedPeak.fit_intensities_dense!.map((v, i) => v - selectedPeak.fit_uncertainty_dense![i])].reverse()
                            ],
                            fill: 'toself',
                            fillcolor: `${plotColor}33`, // Add alpha for shading
                            line: { color: 'transparent' },
                            name: 'Confidence Interval',
                            showlegend: false,
                            type: 'scatter' as 'scatter'
                        }
                     ] : []),
                     {
                         x: selectedPeak.fit_times_dense || Array.from({length: 100}, (_, i) => Math.min(...selectedPeak.times) + i * (Math.max(...selectedPeak.times) - Math.min(...selectedPeak.times)) / 99),
                         y: selectedPeak.fit_intensities_dense || Array.from({length: 100}, (_, i) => {
                             const t = Math.min(...selectedPeak.times) + i * (Math.max(...selectedPeak.times) - Math.min(...selectedPeak.times)) / 99;
                             return selectedPeak.amplitude * Math.exp(-selectedPeak.rate * t);
                         }),
                         type: 'scatter' as 'scatter',
                         mode: 'lines' as 'lines',
                         name: 'Model Fit',
                         line: { color: plotColor, width: 4, shape: 'spline' as 'spline' },
                     }
                 ] as any[]}
                layout={{
                    margin: { l: 80, r: 40, b: 80, t: 40 },
                    xaxis: {
                        title: { text: 'Relaxation Delay (ms)', font: { size: 12, weight: 900, family: 'Inter, sans-serif' }, standoff: 20 },
                        gridcolor: PLOT_COLORS.gridDark,
                    },
                    yaxis: {
                        title: { text: 'Peak Intensity', font: { size: 12, weight: 900, family: 'Inter, sans-serif' }, standoff: 20 },
                        gridcolor: PLOT_COLORS.gridDark,
                    },
                    legend: {
                        x: 0.95,
                        y: 0.95,
                        xanchor: 'right',
                        bgcolor: 'rgba(255,255,255,0.8)',
                        font: { weight: 600 }
                    },
                    hovermode: 'closest'
                }}
                style={{ width: "100%", height: "450px" }}
            />
        ) : (
            <div className="text-center space-y-4">
                <div className="w-16 h-16 bg-slate-50 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto">
                    <ActivityIcon className="w-8 h-8 text-slate-900 dark:text-slate-200" />
                </div>
                <p className="text-slate-900 dark:text-slate-200 font-bold text-sm tracking-widest uppercase">Select peak to view fit</p>
            </div>
        )}
    </div>
  );
};
