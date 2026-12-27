import React from 'react';
import { Loader2, Play, RotateCcw, Square } from 'lucide-react';
import type { BaselineRolesState } from '../../hooks/useBaselineRoles';
import type { LastRunMethod } from '../../hooks/useLastRunMethod';
import type { SavedMethodState } from '../../hooks/useMethodEditor';
import type { ProjectSettingsState } from '../../hooks/useProjectSettings';
import type { ResolvedRolesState } from '../../hooks/useResolvedRoles';
import type { RunOverviewState } from '../../hooks/useRunOverview';
import type { LineageInfo } from '../../lib/chemexRun';
import type { CommittedStepSummary } from '../../lib/committedResults';
import type { ChemexEndpointFamily } from '../../lib/experimentPlugin';
import type { MethodConfig, Step } from '../../lib/methodConfig';
import type { QuickFix } from '../../lib/methodQuickFixes';
import type { MethodTemplate } from '../../lib/methodTemplates';
import type { ValidationError } from '../../lib/methodValidation';
import type { ParameterConfig } from '../../lib/parameterConfig';
import type { RunProgress } from '../../lib/runProgress';
import type { StepTiming } from '../../lib/searchEstimate';
import {
  ConfigChangedBadge,
  LastCommittedBadge,
  LineageBadge,
  LiveRunBadge,
  StaleStartingValuesBadge,
} from '../chemex/RunStatusBadges';
import SaveButton from '../chemex/SaveButton';
import StartingValuesMenu from '../chemex/StartingValuesMenu';
import { btnPrimary, btnSecondary, formatRunStatus, RUN_STATUS_COLORS } from '../chemex/styles';
import type { AvailableParamMeta } from '../methods/ParameterTable';
import type { ExchangeAnalysis, ExchangeTab } from './types';

interface ExchangeRunBarProps {
  analysis: ExchangeAnalysis;
  projectUuid: string;
  status: string;
  setActiveTab: React.Dispatch<React.SetStateAction<ExchangeTab>>;
  isFitting: boolean;
  isCancelling: boolean;
  isRestoring: boolean;
  lastCommitted: CommittedStepSummary | null;
  progressInfo: RunProgress | null;
  notify: (msg: string, ms?: number) => void;
  parameterConfig: ParameterConfig;
  setParameterConfig: React.Dispatch<React.SetStateAction<ParameterConfig>>;
  runLocked: boolean;
  methodEditor: { projectUuid: string; analysisUuid: string; projectSettings: ProjectSettingsState; family: ChemexEndpointFamily; model: string; parameterToml: string | undefined; methodConfig: MethodConfig; setMethodConfig: (next: MethodConfig) => void; methodToml: string; setMethodToml: React.Dispatch<React.SetStateAction<string>>; isRawEditMode: boolean; enterRawMode: () => void; toggleRawMode: () => void; applyRawToml: () => void; discardRawToml: () => void; unparsedTomlLines: string[]; activeStepIdx: number; setActiveStepIdx: React.Dispatch<React.SetStateAction<number>>; activeStep: Step; handleStepChange: (updated: Step) => void; stepHandlers: { onSelectStep: React.Dispatch<React.SetStateAction<number>>; onAddStep: () => void; onDuplicateStep: (idx: number) => void; onDeleteStep: (idx: number) => void; onRenameStep: (idx: number, name: string) => void; onAddRefineStep: (idx: number) => void; onReorderSteps: (from: number, to: number) => void; }; applyTemplate: (template: MethodTemplate) => void; importToml: (text: string) => string | null; availableParamsMeta: AvailableParamMeta[]; baselineRoles: BaselineRolesState; resolvedRoles: ResolvedRolesState; stepTimings: StepTiming[]; runWorkers: number | null; testTimings: { residue: string; steps: StepTiming[]; } | null; refreshTimings: () => void; lastRunMethod: LastRunMethod; runOverview: RunOverviewState; previousMethod: boolean; knownParamNames: string[]; validationErrors: ValidationError[]; dismissedIssues: (ValidationError & { dismissKey: string; })[]; applyQuickFix: (fix: QuickFix) => void; restoreIssue: (stepId: string, key: string) => void; undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; blockingErrors: ValidationError[]; effectiveMethodToml: string; methodConfigForSave: MethodConfig & { rawOverride?: string; }; restore: (saved: SavedMethodState) => boolean; };
  staleParamCount: number;
  isConfigChangedSinceRun: boolean;
  lineageInfo: LineageInfo | null;
  sourceRunStillExists: boolean;
  unsaved: boolean;
  saveConfig: () => Promise<void>;
  handleStartFit: () => Promise<void>;
  handleCancelFit: () => Promise<void>;
  handleContinueRun: () => Promise<void>;
  handleRestoreBackup: () => Promise<void>;
}

/** Status of the run and its warnings, and the buttons that stop, restore, save and start a fit. */
export const ExchangeRunBar: React.FC<ExchangeRunBarProps> = ({
  analysis, projectUuid, status, setActiveTab, isFitting, isCancelling, isRestoring,
  lastCommitted, progressInfo, notify, parameterConfig, setParameterConfig, runLocked,
  methodEditor, staleParamCount, isConfigChangedSinceRun, lineageInfo, sourceRunStillExists,
  unsaved, saveConfig, handleStartFit, handleCancelFit, handleContinueRun, handleRestoreBackup,
}) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">{analysis.name}</h2>
        <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${RUN_STATUS_COLORS[status] || RUN_STATUS_COLORS.NOT_STARTED}`}>
          {formatRunStatus(status)}
        </span>
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold tracking-wider uppercase border bg-indigo-50 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-500 border-indigo-200 dark:border-indigo-800">
          Combined Exchange (CEST + CPMG)
        </span>
        {runLocked && progressInfo && <LiveRunBadge progress={progressInfo} />}
        <StaleStartingValuesBadge count={staleParamCount} noun="pick" onClick={() => setActiveTab('parameters')} />
        <ConfigChangedBadge show={isConfigChangedSinceRun} />
        <LineageBadge lineage={lineageInfo} projectUuid={projectUuid} sourceExists={sourceRunStillExists} />
        {lastCommitted && (
          <LastCommittedBadge stepName={lastCommitted.name} redchi={lastCommitted.redchi} at={analysis.completed_at} />
        )}
      </div>

      {/* Global Action Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        {(status === 'RUNNING' || status === 'PENDING' || status === 'CANCELLING') && (
          <button
            onClick={handleCancelFit}
            disabled={isCancelling || status === 'CANCELLING'}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 dark:text-red-500 text-xs font-bold rounded-lg border border-red-200 transition-all shadow-sm disabled:opacity-50"
          >
            <Square size={13} fill="currentColor" /> {isCancelling || status === 'CANCELLING' ? 'Cancelling...' : 'Stop Run'}
          </button>
        )}

        <StartingValuesMenu
          overview={methodEditor.runOverview.overview}
          parameterConfig={parameterConfig}
          onApply={(next, message) => {
            setParameterConfig(next);
            notify(message, 5000);
          }}
          onContinueFromRun={status === 'COMPLETED' ? handleContinueRun : undefined}
          disabled={isFitting}
        />

        {analysis.has_backup && (
          <button
            onClick={handleRestoreBackup}
            disabled={isRestoring || isFitting}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 dark:text-amber-700 text-xs font-bold rounded-lg border border-amber-200 dark:border-amber-300 transition-all disabled:opacity-50"
            title="Swap the current results with the previous run's results (backup). Starting values are not changed."
          >
            <RotateCcw size={13} />
            <span>Restore previous results</span>
          </button>
        )}

        <SaveButton dirty={unsaved} onSave={saveConfig} className={btnSecondary} />

        <button
          onClick={handleStartFit}
          disabled={isFitting || status === 'RUNNING' || status === 'PENDING' || methodEditor.blockingErrors.length > 0}
          title={methodEditor.blockingErrors.length > 0 ? `Cannot run: ${methodEditor.blockingErrors[0].message}` : undefined}
          className={`${btnPrimary} flex items-center gap-1`}
        >
          {isFitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
          <span>{isFitting ? 'Running...' : 'Run ChemEx'}</span>
        </button>
      </div>
    </div>
  );
};
