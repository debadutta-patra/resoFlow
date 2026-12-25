import React from 'react';
import type { ResultsView } from '../../hooks/useResultsView';
import { type ChemexResults, orderedResidues, selectStep } from '../../lib/chemexResults';
import type { NucleusInfo } from '../../lib/experimentPlugin';
import { applyGridCoordinatesToConfig, type ParameterConfig } from '../../lib/parameterConfig';
import type { CestPick } from '../cest/types';
import { KineticsCards } from '../chemex/KineticsCards';
import { ResidueResultsTable } from '../chemex/ResidueResultsTable';
import { ResultsHeader } from '../chemex/ResultsHeader';
import { StepNotReached } from '../chemex/StepNotReached';
import { GridSearchSection } from '../grid/GridSearchSection';
import StatisticsResultsSection from '../methods/StatisticsResultsSection';
import { ExchangeProfileView } from './ExchangeProfileView';
import { ExchangeThumbnails } from './ExchangeThumbnails';
import type { ExchangeAnalysis } from './types';

interface ExchangeResultsTabProps {
  analysis: ExchangeAnalysis;
  projectUuid: string;
  setSuccessMsg: React.Dispatch<React.SetStateAction<string>>;
  picks: Record<string, CestPick>;
  residueMapping: Record<string, string>;
  analysisResults: ChemexResults;
  selectedResidue: string;
  onSelectResidue: (residue: string) => void;
  selectedStep: string;
  fieldColors: Record<string, string>;
  setFieldColors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  view: ResultsView;
  nucleusInfo: NucleusInfo;
  parameterConfig: ParameterConfig;
  setParameterConfig: React.Dispatch<React.SetStateAction<ParameterConfig>>;
  onSelectStep: (stepName: string) => void;
}

/** Results of the chosen method step: kinetics, residue table, and the CEST and CPMG curves. */
export const ExchangeResultsTab: React.FC<ExchangeResultsTabProps> = ({
  analysis, projectUuid, setSuccessMsg, picks, residueMapping, analysisResults, selectedResidue,
  onSelectResidue, selectedStep, fieldColors, setFieldColors, view, nucleusInfo,
  parameterConfig, setParameterConfig, onSelectStep,
}) => {
  const step = selectStep(analysisResults, selectedStep);
  const labelOf = (residue: string) => analysisResults.residue_mapping?.[residue] || residueMapping[residue] || residue;
  const residues = step.residues;
  const resKeys = orderedResidues(
    residues,
    { query: view.searchQuery, column: view.sortColumn, direction: view.sortDirection },
    labelOf,
  );

  return (
    <div className="space-y-6 animate-in fade-in">
      <ResultsHeader
        analysis={analysis}
        projectUuid={projectUuid}
        analysisResults={analysisResults}
        selectedStep={selectedStep}
        view={view}
        onSelectStep={onSelectStep}
        step={step}
        title="Global Analysis Summary"
        reportPath={`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/report`}
        reportFileName={`exchange_${analysis.analysis_uuid}_report.pdf`}
      />

      {/* Step Statistics Drawer */}
      {view.showStepStats && (
        <div className="animate-in fade-in slide-in-from-top-2 duration-200">
          <StatisticsResultsSection
            projectUuid={projectUuid!}
            analysisUuid={analysis.analysis_uuid}
            uncertaintyStatistics={step.stepData?.statistical_analyses || (analysisResults as any)?.uncertainty_statistics}
            excludedResidues={parameterConfig.excludedResidues}
          />
        </div>
      )}

      {step.isMissing ? (
        <StepNotReached selectedStep={selectedStep} />
      ) : (
        <>
          <KineticsCards results={analysisResults} selectedStep={selectedStep} />

          {/* Collapsible Grid Search Section */}
          {step.stepData?.has_grid && (
            <GridSearchSection
              projectUuid={projectUuid!}
              analysisUuid={analysis.analysis_uuid}
              stepName={selectedStep || analysisResults.step_order?.[0] || 'STEP1'}
              onApplyStartingParameters={(coords) => {
                const { nextConfig, updatedCount } = applyGridCoordinatesToConfig(parameterConfig, coords, selectedResidue || undefined);
                if (updatedCount > 0) {
                  setParameterConfig(nextConfig);
                  setSuccessMsg(`Updated starting parameters with grid search minimum (${updatedCount} parameters updated).`);
                  setTimeout(() => setSuccessMsg(''), 5000);
                }
              }}
            />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <ResidueResultsTable
              selectedResidue={selectedResidue}
              onSelectResidue={onSelectResidue}
              fieldColors={fieldColors}
              setFieldColors={setFieldColors}
              view={view}
              labelOf={labelOf}
              resKeys={resKeys}
              colorsTitle="Fields & Colors"
              residues={residues}
            />

            {/* Right: Profile & Residuals Plot OR Thumbnail Grid (8 cols) */}
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm p-4">
              {view.viewMode === 'grid' ? (
                <ExchangeThumbnails
                  onSelectResidue={onSelectResidue}
                  fieldColors={fieldColors}
                  view={view}
                  labelOf={labelOf}
                  residues={residues}
                  resKeys={resKeys}
                />
              ) : (
                <ExchangeProfileView
                  picks={picks}
                  selectedResidue={selectedResidue}
                  fieldColors={fieldColors}
                  nucleusInfo={nucleusInfo}
                  parameterConfig={parameterConfig}
                  labelOf={labelOf}
                  residues={residues}
                  resKeys={resKeys}
                />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
