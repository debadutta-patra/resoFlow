import React from 'react';
import { BarChart2 } from 'lucide-react';
import Plot from '../Plot';
import type { PeakResult, RatePlotErrorType, RelaxationAnalysis, RelaxationResults } from './types';

interface RatePlotProps {
  currentAnalysis: RelaxationAnalysis;
  results: RelaxationResults;
  setSelectedPeak: React.Dispatch<React.SetStateAction<PeakResult | null>>;
  ratesColor: string;
  ratePlotErrorType: RatePlotErrorType;
  excludedResidues: string[];
  handleUpdateRatePlotErrorType: (type: RatePlotErrorType) => Promise<void>;
}

/** Rate against residue number; a click picks the residue. */
export const RatePlot: React.FC<RatePlotProps> = ({
  currentAnalysis, results, setSelectedPeak, ratesColor, ratePlotErrorType, excludedResidues,
  handleUpdateRatePlotErrorType,
}) => {
  const filteredRatePeaks = results.peak_results.filter(p => p.res_num != null && !excludedResidues.includes(p.assignment));
  const isHetNOE = currentAnalysis.analysis_type === 'hetNOE';
  const rateUnit = isHetNOE ? '' : ' s⁻¹';
  const rateLabel = isHetNOE ? 'Ratio' : 'Rate';
  const hasResampledData = results.peak_results.some(p => p.rate_err_resampled !== undefined || (p.interval_95 && p.interval_95.length === 2));

  const getRateErrorConfig = () => {
      if (ratePlotErrorType === 'none') {
          return { visible: false };
      }
      if (ratePlotErrorType === 'covariance') {
          return {
              type: 'data' as const,
              array: filteredRatePeaks.map(p => p.rate_err_cov ?? p.rate_err),
              visible: true,
              color: ratesColor,
              thickness: 1.5,
              width: 3
          };
      }
      if (ratePlotErrorType === 'interval_95') {
          return {
              type: 'data' as const,
              symmetric: false,
              array: filteredRatePeaks.map(p => p.interval_95 && p.interval_95.length === 2 ? Math.max(0, p.interval_95[1] - p.rate) : 1.95996 * (p.rate_err_resampled ?? p.rate_err)),
              arrayminus: filteredRatePeaks.map(p => p.interval_95 && p.interval_95.length === 2 ? Math.max(0, p.rate - p.interval_95[0]) : 1.95996 * (p.rate_err_resampled ?? p.rate_err)),
              visible: true,
              color: ratesColor,
              thickness: 1.5,
              width: 3
          };
      }
      if (ratePlotErrorType === 'interval_68') {
          return {
              type: 'data' as const,
              symmetric: false,
              array: filteredRatePeaks.map(p => p.interval_68 && p.interval_68.length === 2 ? Math.max(0, p.interval_68[1] - p.rate) : (p.rate_err_resampled ?? p.rate_err)),
              arrayminus: filteredRatePeaks.map(p => p.interval_68 && p.interval_68.length === 2 ? Math.max(0, p.rate - p.interval_68[0]) : (p.rate_err_resampled ?? p.rate_err)),
              visible: true,
              color: ratesColor,
              thickness: 1.5,
              width: 3
          };
      }
      return {
          type: 'data' as const,
          array: filteredRatePeaks.map(p => p.rate_err_resampled ?? p.rate_err),
          visible: true,
          color: ratesColor,
          thickness: 1.5,
          width: 3
      };
  };

  const rateHoverTexts = filteredRatePeaks.map(p => {
      let errInfo = '';
      if (ratePlotErrorType === 'resampled') {
          const val = p.rate_err_resampled ?? p.rate_err;
          errInfo = `<br>Uncertainty (SD): ±${val.toFixed(4)}${rateUnit}`;
      } else if (ratePlotErrorType === 'covariance') {
          const val = p.rate_err_cov ?? p.rate_err;
          errInfo = `<br>Uncertainty (Cov): ±${val.toFixed(4)}${rateUnit}`;
      } else if (ratePlotErrorType === 'interval_95') {
          if (p.interval_95 && p.interval_95.length === 2) {
              errInfo = `<br>95% CI: [${p.interval_95[0].toFixed(4)}, ${p.interval_95[1].toFixed(4)}]${rateUnit}`;
          } else {
              errInfo = `<br>95% CI: ±${(1.95996 * p.rate_err).toFixed(4)}${rateUnit}`;
          }
      } else if (ratePlotErrorType === 'interval_68') {
          if (p.interval_68 && p.interval_68.length === 2) {
              errInfo = `<br>68% CI: [${p.interval_68[0].toFixed(4)}, ${p.interval_68[1].toFixed(4)}]${rateUnit}`;
          } else {
              errInfo = `<br>68% CI: ±${p.rate_err.toFixed(4)}${rateUnit}`;
          }
      }
      return `<b>${p.assignment}</b>${p.res_num ? ` (Res ${p.res_num})` : ''}<br>${rateLabel}: ${p.rate.toFixed(4)}${rateUnit}${errInfo}`;
  });

  return (
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 p-8 shadow-sm relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
              <div className="flex items-center space-x-2">
                  <BarChart2 className="w-5 h-5 text-indigo-800 dark:text-indigo-700" />
                  <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">
                      {isHetNOE ? 'hetNOE Ratio' : currentAnalysis.analysis_type + ' Rates'} vs. Residue sequence
                  </h4>
              </div>
              <div className="flex items-center space-x-3">
                  <label className="text-[10px] font-black text-slate-900 dark:text-slate-200 uppercase tracking-widest">
                      Error Bar:
                  </label>
                  <select
                      value={ratePlotErrorType}
                      onChange={(e) => handleUpdateRatePlotErrorType(e.target.value as RatePlotErrorType)}
                      className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-none transition-all cursor-pointer shadow-xs"
                  >
                      <option value="resampled">
                          Resampled SD {hasResampledData ? '(Bootstrap/MC)' : '(SD)'}
                      </option>
                      <option value="covariance">Covariance (LSQ)</option>
                      <option value="interval_95">95% Confidence Interval</option>
                      <option value="interval_68">68% Confidence Interval</option>
                      <option value="none">None (Points only)</option>
                  </select>
              </div>
          </div>
          <Plot
              data={[{
                  x: filteredRatePeaks.map(p => p.res_num as number),
                  y: filteredRatePeaks.map(p => p.rate),
                  error_y: getRateErrorConfig(),
                  type: 'scatter' as 'scatter',
                  mode: 'markers' as 'markers',
                  text: rateHoverTexts,
                  hoverinfo: 'text',
                  marker: {
                      color: ratesColor,
                      size: 10,
                      line: { color: 'white', width: 2 }
                  },
              }] as any[]}
              layout={{
                  margin: { l: 60, r: 20, b: 60, t: 20 },
                  xaxis: {
                      title: { text: 'Residue Number', font: { size: 10, weight: 800 } },
                      tickfont: { size: 9 }
                  },
                  yaxis: {
                      title: { text: isHetNOE ? 'Ratio' : `Rate (s⁻¹)`, font: { size: 10, weight: 800 } },
                      tickfont: { size: 9 }
                  },
                  hovermode: 'closest'
              }}
              onClick={(data: any) => {
                  if (data?.points?.[0]) {
                      const idx = data.points[0].pointIndex;
                      const clicked = filteredRatePeaks[idx];
                      if (clicked) setSelectedPeak(clicked);
                  }
              }}
              style={{ width: "100%", height: "350px" }}
          />
      </div>
  );
};
