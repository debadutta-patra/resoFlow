import React from 'react';
import { ArrowRight, Database, FileText } from 'lucide-react';
import { exportProfilesPdf, exportRatesCsv } from '../../lib/relaxationExport';
import type { PeakResult, RelaxationAnalysis, RelaxationResults } from './types';

interface RelaxationResultsToolbarProps {
  projectUuid: string;
  currentAnalysis: RelaxationAnalysis;
  results: RelaxationResults;
  selectedPeak: PeakResult | null;
  plotColor: string;
  observedColor: string;
  ratesColor: string;
  excludedResidues: string[];
  handleUpdatePlotColor: (color: string) => Promise<void>;
  handleUpdateObservedColor: (color: string) => Promise<void>;
  handleUpdateRatesColor: (color: string) => Promise<void>;
}

/** Title of the chosen residue, exports and plot colours. */
export const RelaxationResultsToolbar: React.FC<RelaxationResultsToolbarProps> = ({
  projectUuid, currentAnalysis, results, selectedPeak, plotColor, observedColor, ratesColor,
  excludedResidues, handleUpdatePlotColor, handleUpdateObservedColor, handleUpdateRatesColor,
}) => {
  return (
    <div className="flex items-center justify-between mb-6">
        <div className="flex items-center space-x-2">
            <ArrowRight className="w-5 h-5 text-blue-700 dark:text-blue-500" />
            <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">
                {currentAnalysis.analysis_type === 'hetNOE' ? 'Analysis Results' : `${selectedPeak?.assignment || 'Peak'} ${currentAnalysis.analysis_type} Profile`}
            </h4>
        </div>
        <div className="flex items-center space-x-3">
            <button
                onClick={() => { if (results?.peak_results) exportRatesCsv(currentAnalysis, results, excludedResidues); }}
                className="flex items-center px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-200 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all"
            >
                <Database className="w-3 h-3 mr-2" />
                CSV Results
            </button>
            <button
                onClick={() => { if (results?.peak_results) exportProfilesPdf(currentAnalysis, results, excludedResidues, projectUuid); }}
                className="flex items-center px-4 py-2 bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-500 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all"
            >
                <FileText className="w-3 h-3 mr-2" />
                Export PDF
            </button>
                                             <div className="flex items-center space-x-4 pl-4 border-l border-slate-200 dark:border-slate-700 h-8">
                {currentAnalysis.analysis_type !== 'hetNOE' && (
                    <>
                        {/* Fit Color */}
                        <div className="flex items-center space-x-1 relative group" title="Model Fit Color">
                            <div className="w-4 h-4 rounded-full border border-slate-200 dark:border-slate-700 pointer-events-none" style={{ backgroundColor: plotColor }}></div>
                            <input type="color" value={plotColor} onChange={(e) => handleUpdatePlotColor(e.target.value)} className="w-4 h-4 opacity-0 absolute inset-0 cursor-pointer" />
                            <span className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase">Fit</span>
                        </div>
                        {/* Observed Color */}
                        <div className="flex items-center space-x-1 relative group" title="Observed Data Color">
                            <div className="w-4 h-4 rounded-full border border-slate-200 dark:border-slate-700 pointer-events-none" style={{ backgroundColor: observedColor }}></div>
                            <input type="color" value={observedColor} onChange={(e) => handleUpdateObservedColor(e.target.value)} className="w-4 h-4 opacity-0 absolute inset-0 cursor-pointer" />
                            <span className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase">Obs.</span>
                        </div>
                    </>
                )}
                {/* Rates Color */}
                <div className="flex items-center space-x-1 relative group" title="Rates Plot Color">
                    <div className="w-4 h-4 rounded-full border border-slate-200 dark:border-slate-700 pointer-events-none" style={{ backgroundColor: ratesColor }}></div>
                    <input type="color" value={ratesColor} onChange={(e) => handleUpdateRatesColor(e.target.value)} className="w-4 h-4 opacity-0 absolute inset-0 cursor-pointer" />
                    <span className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase">{currentAnalysis.analysis_type === 'hetNOE' ? 'Ratio' : 'Rates'}</span>
                </div>
            </div>
            {selectedPeak && currentAnalysis.analysis_type !== 'hetNOE' && (
                <div className="flex items-center space-x-6 border-l border-slate-200 dark:border-slate-700 pl-4">
                    <div className="text-right">
                        <p className="text-[10px] text-slate-900 dark:text-slate-200 font-bold uppercase tracking-widest leading-none">Reduced χ²</p>
                        <p className="text-xs font-mono font-bold dark:text-white mt-1">{selectedPeak.redchi.toFixed(3)}</p>
                    </div>
                    {selectedPeak.rmse !== undefined && (
                        <div className="text-right pl-4 border-l border-slate-100 dark:border-slate-800">
                            <p className="text-[10px] text-slate-900 dark:text-slate-200 font-bold uppercase tracking-widest leading-none">RMSE</p>
                            <p className="text-xs font-mono font-bold text-emerald-800 dark:text-emerald-500 mt-1">{selectedPeak.rmse.toExponential(2)}</p>
                        </div>
                    )}
                </div>
            )}
        </div>
    </div>
  );
};
