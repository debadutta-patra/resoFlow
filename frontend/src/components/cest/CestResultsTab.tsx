import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { ResultsView } from '../../hooks/useResultsView';
import { type ChemexResults, orderedResidues, selectStep } from '../../lib/chemexResults';
import type { NucleusInfo } from '../../lib/experimentPlugin';
import { applyGridCoordinatesToConfig, type ParameterConfig } from '../../lib/parameterConfig';
import { KineticsCards } from '../chemex/KineticsCards';
import { ResidueResultsTable } from '../chemex/ResidueResultsTable';
import { ResultsHeader } from '../chemex/ResultsHeader';
import { StepNotReached } from '../chemex/StepNotReached';
import { GridSearchSection } from '../grid/GridSearchSection';
import StatisticsResultsSection from '../methods/StatisticsResultsSection';
import { CestDiagnosticPlots } from './CestDiagnosticPlots';
import { CestProfileView } from './CestProfileView';
import { CestThumbnails } from './CestThumbnails';
import { RunProvenance } from './RunProvenance';
import type { CestAnalysis, CestPick, CestProfile } from './types';

interface CestResultsTabProps {
  analysis: CestAnalysis;
  projectUuid: string;
  status: string;
  setSuccessMsg: React.Dispatch<React.SetStateAction<string>>;
  picks: Record<string, CestPick>;
  parameterConfig: ParameterConfig;
  setParameterConfig: React.Dispatch<React.SetStateAction<ParameterConfig>>;
  analysisResults: ChemexResults;
  selectedStep: string;
  selectedResidue: string;
  onSelectResidue: (residue: string) => void;
  fieldColors: Record<string, string>;
  setFieldColors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  view: ResultsView;
  nucleusInfo: NucleusInfo;
  onSelectStep: (stepName: string) => void;
  currentProfile: CestProfile;
}

/** Results of the chosen method step: kinetics, residue table, profiles and diagnostics. */
export const CestResultsTab: React.FC<CestResultsTabProps> = ({
  analysis, projectUuid, status, setSuccessMsg, picks, parameterConfig, setParameterConfig,
  analysisResults, selectedStep, selectedResidue, onSelectResidue, fieldColors,
  setFieldColors, view, nucleusInfo, onSelectStep, currentProfile,
}) => {
  const step = selectStep(analysisResults, selectedStep);
  const labelOf = (residue: string) => analysisResults.residue_mapping?.[residue] || residue;
  const resKeys = orderedResidues(
    step.residues,
    { query: view.searchQuery, column: view.sortColumn, direction: view.sortDirection },
    labelOf,
  );
  const title = analysisResults.fit_mode === 'individual' && selectedResidue
    ? `Metrics for ${labelOf(selectedResidue)}`
    : 'Global Analysis Summary';
  const reportPath = `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/report`;
  const reportFileName = `cest_${analysis.analysis_uuid}_report.pdf`;
  const colorsTitle = 'B₁ Fields & Colors';
  const residues = step.residues;

  return (
    <div className="space-y-6 animate-in fade-in">
      {status === 'COMPLETED_WITH_ERRORS' && (
        <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-800 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-amber-900 dark:text-amber-400 text-sm">
              Fit completed with warnings / post-processing issues
            </div>
            <div className="text-xs text-amber-800 dark:text-amber-400 mt-1">
              {analysis.error_message || 'Results bundle was partially generated. Raw ChemEx output files remain intact.'}
            </div>
          </div>
        </div>
      )}

      {/* Results Header & Controls */}
      <ResultsHeader
        analysis={analysis}
        projectUuid={projectUuid}
        analysisResults={analysisResults}
        selectedStep={selectedStep}
        view={view}
        onSelectStep={onSelectStep}
        step={step}
        title={title}
        reportPath={reportPath}
        reportFileName={reportFileName}
      />

      {/* Step Statistics Drawer (§2) */}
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

      {/* Missing Step Empty State */}
      {step.isMissing ? (
        <StepNotReached selectedStep={selectedStep} />
      ) : (
        <>
          {/* Summary Cards Grid (§1.3, §3.1) */}
          <KineticsCards results={analysisResults} selectedStep={selectedStep} />

          {/* Collapsible Grid Search Section (Rendered only when current step has_grid) */}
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

          {/* Main Layout: Left Residues Table & Right Profile / Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Residues Table Panel (4 cols) */}
            <ResidueResultsTable
              selectedResidue={selectedResidue}
              onSelectResidue={onSelectResidue}
              fieldColors={fieldColors}
              setFieldColors={setFieldColors}
              view={view}
              labelOf={labelOf}
              resKeys={resKeys}
              colorsTitle={colorsTitle}
              residues={residues}
            />

            {/* Right: Profile & Residuals Plot OR Thumbnail Grid (8 cols) */}
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm p-4">
              {view.viewMode === 'grid' ? (
                /* Thumbnail Grid View (§4 Small Multiples) */
                <CestThumbnails
                  onSelectResidue={onSelectResidue}
                  fieldColors={fieldColors}
                  view={view}
                  labelOf={labelOf}
                  resKeys={resKeys}
                  residues={residues}
                />
              ) : (
                /* Single Detailed Residue Profile & Residuals (§3.3, §3.5) */
                <CestProfileView
                  picks={picks}
                  parameterConfig={parameterConfig}
                  selectedResidue={selectedResidue}
                  fieldColors={fieldColors}
                  nucleusInfo={nucleusInfo}
                  currentProfile={currentProfile}
                  labelOf={labelOf}
                  resKeys={resKeys}
                  residues={residues}
                />
              )}
            </div>
          </div>

          {/* Bottom Diagnostic Plots (Three Scatter Panels, §1.2, §3.2) */}
          <CestDiagnosticPlots labelOf={labelOf} residues={residues} />

          {/* Provenance Accordion (§5) */}
          {analysisResults.provenance && (
            <RunProvenance analysisResults={analysisResults} view={view} />
          )}
        </>
      )}
    </div>
  );
};
