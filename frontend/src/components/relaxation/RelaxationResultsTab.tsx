import React from 'react';
import { AlertCircle, X } from 'lucide-react';
import StatisticsResultsSection from '../methods/StatisticsResultsSection';
import { DecayPlot } from './DecayPlot';
import { RatePlot } from './RatePlot';
import { RateTable } from './RateTable';
import { RelaxationResultsToolbar } from './RelaxationResultsToolbar';
import { RelaxationRunState } from './RelaxationRunState';
import type { PeakResult, RatePlotErrorType, RelaxationAnalysis, RelaxationResults } from './types';

interface RelaxationResultsTabProps {
  projectUuid: string;
  setActiveTab: React.Dispatch<React.SetStateAction<"info" | "params" | "results" | "log">>;
  currentAnalysis: RelaxationAnalysis;
  isLoading: boolean;
  error: string;
  setError: React.Dispatch<React.SetStateAction<string>>;
  results: RelaxationResults | null;
  selectedPeak: PeakResult | null;
  setSelectedPeak: React.Dispatch<React.SetStateAction<PeakResult | null>>;
  workers: number;
  plotColor: string;
  observedColor: string;
  ratesColor: string;
  ratePlotErrorType: RatePlotErrorType;
  excludedResidues: string[];
  setShowRerunWarning: React.Dispatch<React.SetStateAction<boolean>>;
  handleUpdatePlotColor: (color: string) => Promise<void>;
  handleUpdateObservedColor: (color: string) => Promise<void>;
  handleUpdateRatesColor: (color: string) => Promise<void>;
  handleUpdateRatePlotErrorType: (type: RatePlotErrorType) => Promise<void>;
  handleToggleResidueExclusion: (assignment: string) => Promise<void>;
  handleRunAnalysis: () => Promise<void>;
}

/** The fitted rates, or the state of a run that has none yet. */
export const RelaxationResultsTab: React.FC<RelaxationResultsTabProps> = ({
  projectUuid, setActiveTab, currentAnalysis, isLoading, error, setError, results, selectedPeak,
  setSelectedPeak, workers, plotColor, observedColor, ratesColor, ratePlotErrorType,
  excludedResidues, setShowRerunWarning, handleUpdatePlotColor, handleUpdateObservedColor,
  handleUpdateRatesColor, handleUpdateRatePlotErrorType, handleToggleResidueExclusion,
  handleRunAnalysis,
}) => {
  return (
    <div className="space-y-10 animate-in slide-in-from-bottom-2 duration-500">
        {error && (
            <div className="p-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl flex items-start justify-between text-red-700 dark:text-red-500 text-sm animate-in shake shadow-sm">
                <div className="flex items-start space-x-3 flex-1">
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-500" />
                    <div className="font-medium leading-relaxed">{error}</div>
                </div>
                <button
                    onClick={() => setError('')}
                    className="p-1 -mr-1 -mt-1 text-red-500 dark:text-red-500 hover:text-red-600 dark:hover:text-red-300 rounded-lg transition-colors"
                >
                    <X className="w-4 h-4" />
                </button>
            </div>
        )}
        {(currentAnalysis.status === 'COMPLETED' || currentAnalysis.status === 'COMPLETED_WITH_ERRORS') && results ? (
            <>
            {currentAnalysis.status === 'COMPLETED_WITH_ERRORS' && (
              <div className="mb-6 p-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-800 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-amber-900 dark:text-amber-400 text-sm">
                    Fit completed with warnings / post-processing issues
                  </div>
                  <div className="text-xs text-amber-800 dark:text-amber-400 mt-1">
                    {currentAnalysis.error_message || 'Results bundle was partially generated. Raw ChemEx output files remain intact.'}
                  </div>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
               {/* Results Table and Map */}
                <div className="lg:col-span-12 xl:col-span-4 space-y-6">
                    <RateTable
                      currentAnalysis={currentAnalysis}
                      results={results}
                      selectedPeak={selectedPeak}
                      setSelectedPeak={setSelectedPeak}
                      ratePlotErrorType={ratePlotErrorType}
                      excludedResidues={excludedResidues}
                      handleToggleResidueExclusion={handleToggleResidueExclusion}
                    />
               </div>

               {/* Decay Plot and Metadata */}
               <div className="lg:col-span-12 xl:col-span-8 space-y-6">
                    <section className="h-full">
                        <RelaxationResultsToolbar
                          projectUuid={projectUuid}
                          currentAnalysis={currentAnalysis}
                          results={results}
                          selectedPeak={selectedPeak}
                          plotColor={plotColor}
                          observedColor={observedColor}
                          ratesColor={ratesColor}
                          excludedResidues={excludedResidues}
                          handleUpdatePlotColor={handleUpdatePlotColor}
                          handleUpdateObservedColor={handleUpdateObservedColor}
                          handleUpdateRatesColor={handleUpdateRatesColor}
                        />
                    {currentAnalysis.analysis_type !== 'hetNOE' && (
                        <DecayPlot
                          selectedPeak={selectedPeak}
                          plotColor={plotColor}
                          observedColor={observedColor}
                        />
                    )}
                        <RatePlot
                          currentAnalysis={currentAnalysis}
                          results={results}
                          setSelectedPeak={setSelectedPeak}
                          ratesColor={ratesColor}
                          ratePlotErrorType={ratePlotErrorType}
                          excludedResidues={excludedResidues}
                          handleUpdateRatePlotErrorType={handleUpdateRatePlotErrorType}
                        />
                    </section>
               </div>

                {results.uncertainty_statistics && (
                    <div className="lg:col-span-12 mt-4 animate-in fade-in slide-in-from-top-2 duration-200">
                        <StatisticsResultsSection
                            projectUuid={projectUuid!}
                            analysisUuid={currentAnalysis.analysis_uuid}
                            uncertaintyStatistics={results.uncertainty_statistics}
                            excludedResidues={excludedResidues}
                        />
                    </div>
                )}
            </div>
            </>
        ) : (
        <RelaxationRunState
          setActiveTab={setActiveTab}
          currentAnalysis={currentAnalysis}
          isLoading={isLoading}
          workers={workers}
          setShowRerunWarning={setShowRerunWarning}
          handleRunAnalysis={handleRunAnalysis}
        />
        )}
    </div>
  );
};
