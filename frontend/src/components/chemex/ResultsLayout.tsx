import React from 'react';
import type { ResultsView } from '../../hooks/useResultsView';
import { type ChemexResults, orderedResidues, residuesAt, type ResidueResult, selectStep, stepConditions } from '../../lib/chemexResults';
import type { ConditionSet } from '../../lib/conditions';
import type { ExchangeExperiment } from '../../lib/exchangeResults';
import { CompletedWithWarnings, NoResults } from '../analysis/ResultsNotices';
import { GridSearchSection } from '../grid/GridSearchSection';
import StatisticsResultsSection from '../methods/StatisticsResultsSection';
import { DiagnosticPlots } from './DiagnosticPlots';
import { KineticsCards } from './KineticsCards';
import { ResidueResultsTable } from './ResidueResultsTable';
import { ResidueThumbnails } from './ResidueThumbnails';
import { ResultsHeader } from './ResultsHeader';
import { RunProvenance } from './RunProvenance';
import { StepNotReached } from './StepNotReached';

/** What every results tab gets from its page. */
export interface ResultsTabProps {
  analysis: { analysis_uuid: string; error_message?: string };
  projectUuid: string;
  status: string;
  results: ChemexResults;
  selectedStep: string;
  onSelectStep: (stepName: string) => void;
  selectedResidue: string;
  onSelectResidue: (residue: string) => void;
  fieldColors: Record<string, string>;
  setFieldColors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  view: ResultsView;
  excludedResidues?: string[];
  /** Take the best grid point as the new starting values. */
  onApplyGrid: (coords: Record<string, number>) => void;
}

interface ResultsLayoutProps extends ResultsTabProps {
  labelOf: (residue: string) => string;
  colorsTitle: string;
  reportPath: string;
  reportFileName: string;
  /** Whether the data give the shifts of the states and the sign of Δω. */
  hasShifts: boolean;
  isCpmg: (exp: ExchangeExperiment) => boolean;
  /** Messages about the fit, above the numbers. */
  notices?: React.ReactNode;
  /** Fitted curves of one residue. */
  renderProfile: (key: string, residue: ResidueResult | undefined, conditions: ConditionSet[]) => React.ReactNode;
  /** Plots of one kind of analysis only, below the ones that all have. */
  extraPlots?: (residues: Record<string, ResidueResult>, globals: Record<string, any>, conditions: ConditionSet[]) => React.ReactNode;
}

/** The results tab of every ChemEx page: numbers of the chosen step, residue table and profile side by side, plots over the sequence. */
export const ResultsLayout: React.FC<ResultsLayoutProps> = ({
  analysis, projectUuid, status, results, selectedStep, onSelectStep, selectedResidue,
  onSelectResidue, fieldColors, setFieldColors, view, excludedResidues, onApplyGrid, labelOf,
  colorsTitle, reportPath, reportFileName, hasShifts, isCpmg, notices, renderProfile, extraPlots,
}) => {
  const analysisUuid = analysis.analysis_uuid;
  const step = selectStep(results, selectedStep);
  const { residues } = step;
  const conditions = stepConditions(step);
  const resKeys = orderedResidues(
    residuesAt(residues, conditions[0]),
    { query: view.searchQuery, column: view.sortColumn, direction: view.sortDirection },
    labelOf,
  );
  const shown = residues[selectedResidue] ? selectedResidue : resKeys[0] ?? '';
  const isIndividual = results.fit_mode === 'individual' && !!shown;

  return (
    <div className="space-y-4">
      {status === 'COMPLETED_WITH_ERRORS' && (
        <CompletedWithWarnings message={analysis.error_message || 'Results bundle was partially generated. Raw ChemEx output files remain intact.'} />
      )}

      <ResultsHeader
        analysisUuid={analysisUuid}
        status={status}
        projectUuid={projectUuid}
        analysisResults={results}
        selectedStep={selectedStep}
        view={view}
        onSelectStep={onSelectStep}
        step={step}
        title={isIndividual ? `Metrics for ${labelOf(shown)}` : 'Global Analysis Summary'}
        reportPath={reportPath}
        reportFileName={reportFileName}
      />

      {view.showStepStats && (
        <StatisticsResultsSection
          projectUuid={projectUuid}
          analysisUuid={analysisUuid}
          stepName={selectedStep || undefined}
          uncertaintyStatistics={step.stepData?.statistical_analyses || results.uncertainty_statistics}
          excludedResidues={excludedResidues}
        />
      )}

      {notices}

      {step.isMissing ? (
        <StepNotReached selectedStep={selectedStep} />
      ) : Object.keys(residues).length === 0 ? (
        <NoResults runLabel="Run ChemEx" />
      ) : (
        <>
          <KineticsCards results={results} selectedStep={selectedStep} selectedResidue={shown} />

          {step.stepData?.has_grid && (
            <GridSearchSection
              projectUuid={projectUuid}
              analysisUuid={analysisUuid}
              stepName={selectedStep || results.step_order?.[0] || 'STEP1'}
              onApplyStartingParameters={onApplyGrid}
            />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <ResidueResultsTable
              selectedResidue={shown}
              onSelectResidue={onSelectResidue}
              fieldColors={fieldColors}
              setFieldColors={setFieldColors}
              view={view}
              labelOf={labelOf}
              resKeys={resKeys}
              colorsTitle={colorsTitle}
              residues={residues}
              conditions={conditions}
              hasShifts={hasShifts}
            />
            <div className="lg:col-span-7 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm p-4">
              {view.viewMode === 'grid' ? (
                <ResidueThumbnails
                  onSelectResidue={onSelectResidue}
                  fieldColors={fieldColors}
                  view={view}
                  labelOf={labelOf}
                  residues={residues}
                  resKeys={resKeys}
                  conditions={conditions}
                  isCpmg={isCpmg}
                  signedShift={hasShifts}
                />
              ) : (
                renderProfile(shown, residues[shown], conditions)
              )}
            </div>
          </div>

          <DiagnosticPlots labelOf={labelOf} residues={residues} conditions={conditions} signedShift={hasShifts} />
          {extraPlots?.(residues, step.globals, conditions)}
          {results.provenance && <RunProvenance provenance={results.provenance} view={view} />}
        </>
      )}
    </div>
  );
};
