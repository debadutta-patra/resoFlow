import React from 'react';
import { CheckCircle2, Loader2, Play, RotateCcw, Square } from 'lucide-react';
import type { SavedParameterState } from '../../hooks/useParameterEditor';
import type { RunOverviewState } from '../../hooks/useRunOverview';
import type { ParamDefaultsLookup } from '../../lib/chemexDefaults';
import type { LineageInfo } from '../../lib/chemexRun';
import type { CommittedStepSummary } from '../../lib/committedResults';
import type { ValidationError } from '../../lib/methodValidation';
import type { ParameterConfig, ProfileRef } from '../../lib/parameterConfig';
import { FIT_MODE_HELP, type RunProgress } from '../../lib/runProgress';
import {
  ConfigChangedBadge,
  FitModeHelp,
  LastCommittedBadge,
  LineageBadge,
  LiveRunBadge,
  StaleStartingValuesBadge,
} from '../chemex/RunStatusBadges';
import SaveButton from '../chemex/SaveButton';
import StartingValuesMenu from '../chemex/StartingValuesMenu';
import { btnOutlined, btnPrimary, formatRunStatus, RUN_STATUS_COLORS } from '../chemex/styles';
import type { AvailableParamMeta } from '../methods/ParameterTable';
import type { CpmgAnalysis } from './types';

interface CpmgRunBarProps {
  projectUuid: string;
  analysis: CpmgAnalysis;
  setActiveTab: React.Dispatch<React.SetStateAction<"experiments" | "dispersion" | "parameters" | "methods" | "logs" | "results">>;
  status: string;
  fitMode: "global" | "individual";
  setFitMode: React.Dispatch<React.SetStateAction<"global" | "individual">>;
  isFitting: boolean;
  isCancelling: boolean;
  progressInfo: RunProgress | null;
  generatedExperiments: any[];
  notify: (msg: string, ms?: number) => void;
  parameterEditor: { parameterConfig: ParameterConfig; setParameterConfig: React.Dispatch<React.SetStateAction<ParameterConfig>>; replaceConfig: (next: ParameterConfig, unparsed?: string[]) => void; rawParamToml: string; setRawParamToml: React.Dispatch<React.SetStateAction<string>>; isRawParamEditMode: boolean; enterRawMode: () => void; toggleRawMode: () => void; applyRawToml: () => void; discardRawToml: () => void; unparsedParamTomlLines: string[]; isExcluded: (resKey: string) => boolean; toggleExclude: (resKey: string) => void; addExcluded: (resKeys: string[]) => void; setExcluded: (resKeys: string[]) => void; staleResidues: string[]; startingValues: Record<string, number>; effectiveParameterToml: string; parameterConfigForSave: ParameterConfig; toToml: (cfg: ParameterConfig) => string; defaults: ParamDefaultsLookup; setCatalog: React.Dispatch<React.SetStateAction<AvailableParamMeta[] | null>>; catalog: AvailableParamMeta[] | null; addNotice: (message: string) => void; notices: string[]; dismissNotices: () => void; restore: (saved: SavedParameterState, restoreProfiles?: ProfileRef[]) => boolean; };
  parameterConfig: ParameterConfig;
  setParameterConfig: React.Dispatch<React.SetStateAction<ParameterConfig>>;
  blockingErrors: ValidationError[];
  runOverview: RunOverviewState;
  lastCommitted: CommittedStepSummary | null;
  hasBackup: boolean;
  isConfigChangedSinceRun: boolean;
  lineageInfo: LineageInfo | null;
  sourceRunStillExists: boolean;
  unsaved: boolean;
  saveConfig: () => Promise<void>;
  handleRestore: () => Promise<void>;
  handleRunFitting: () => Promise<void>;
  handleStop: () => Promise<void>;
  handleContinueRun: () => Promise<void>;
}

/** Status of the run and its warnings, and the buttons that stop, restore, save and start a fit. */
export const CpmgRunBar: React.FC<CpmgRunBarProps> = ({
  projectUuid, analysis, setActiveTab, status, fitMode, setFitMode, isFitting, isCancelling,
  progressInfo, generatedExperiments, notify, parameterEditor, parameterConfig,
  setParameterConfig, blockingErrors, runOverview, lastCommitted, hasBackup,
  isConfigChangedSinceRun, lineageInfo, sourceRunStillExists, unsaved, saveConfig, handleRestore,
  handleRunFitting, handleStop, handleContinueRun,
}) => {
  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className={`px-3 py-1 rounded-full text-xs font-bold border flex items-center gap-1.5 ${RUN_STATUS_COLORS[status] || RUN_STATUS_COLORS.NOT_STARTED}`}>
          {(status === "RUNNING" || status === "CANCELLING" || isFitting) && <Loader2 className="w-3 h-3 animate-spin" />}
          {status === "COMPLETED" && <CheckCircle2 className="w-3 h-3 text-emerald-800 dark:text-emerald-700" />}
          <span>{formatRunStatus(status)}</span>
        </span>

        {(status === "RUNNING" || status === "CANCELLING" || isFitting) && progressInfo && <LiveRunBadge progress={progressInfo} />}

        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold tracking-wider uppercase border ${
          fitMode === 'global'
            ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-500 dark:border-blue-800'
            : 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-900/20 dark:text-indigo-500 dark:border-indigo-800'
        }`}>
          {fitMode} Fit
        </span>

        <StaleStartingValuesBadge count={parameterEditor.staleResidues.length} noun="peak-fit shift" onClick={() => setActiveTab("parameters")} />
        <ConfigChangedBadge show={isConfigChangedSinceRun} />
        <LineageBadge lineage={lineageInfo} projectUuid={projectUuid} sourceExists={sourceRunStillExists} />

        {lastCommitted && (
          <LastCommittedBadge stepName={lastCommitted.name} redchi={lastCommitted.redchi} at={analysis.completed_at} />
        )}
      </div>

      {/* Global Action Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        {(status === "RUNNING" || status === "CANCELLING" || isFitting) && (
          <button
            onClick={handleStop}
            disabled={isCancelling || status === "CANCELLING"}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 dark:text-red-500 text-xs font-bold rounded-lg border border-red-200 transition-all shadow-sm disabled:opacity-50"
          >
            <Square size={13} fill="currentColor" />
            <span>{isCancelling || status === "CANCELLING" ? "Cancelling..." : "Stop Run"}</span>
          </button>
        )}

        {/* Fit Mode Switcher */}
        <div role="radiogroup" aria-labelledby="fit-mode-label" title={FIT_MODE_HELP} className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 rounded-lg p-1 border border-slate-200 dark:border-slate-700">
          <span className="px-1.5 text-xs font-semibold text-slate-900 dark:text-slate-200" id="fit-mode-label">Fit mode</span>
          <button
            onClick={() => setFitMode("global")}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
              fitMode === "global"
                ? "bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-500 shadow-sm border border-slate-200 dark:border-slate-600"
                : "text-slate-900 hover:text-slate-700 dark:text-slate-200 dark:hover:text-slate-200"
            }`}
          >
            Global
          </button>
          <button
            onClick={() => setFitMode("individual")}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
              fitMode === "individual"
                ? "bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-500 shadow-sm border border-slate-200 dark:border-slate-600"
                : "text-slate-900 hover:text-slate-700 dark:text-slate-200 dark:hover:text-slate-200"
            }`}
          >
            Individual
          </button>
          <FitModeHelp />
        </div>

        <StartingValuesMenu
          overview={runOverview.overview}
          parameterConfig={parameterConfig}
          onApply={(next, message) => {
            setParameterConfig(next);
            notify(message, 5000);
          }}
          onContinueFromRun={status === "COMPLETED" ? handleContinueRun : undefined}
          disabled={isFitting}
        />

        {hasBackup && (
          <button
            onClick={handleRestore}
            disabled={isFitting || status === "RUNNING" || status === "CANCELLING"}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 dark:text-amber-700 text-xs font-bold rounded-lg border border-amber-200 dark:border-amber-300 transition-all disabled:opacity-50"
            title="Swap the current results with the previous run's results (backup). Starting values are not changed."
          >
            <RotateCcw size={13} />
            <span>Restore previous results</span>
          </button>
        )}

        <SaveButton dirty={unsaved} onSave={saveConfig} className={btnOutlined} />

        <button
          onClick={handleRunFitting}
          disabled={isFitting || generatedExperiments.length === 0 || blockingErrors.length > 0}
          title={blockingErrors.length > 0 ? `Cannot run: ${blockingErrors[0].message}` : undefined}
          className={`${btnPrimary} flex items-center gap-1`}
        >
          {isFitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
          <span>{isFitting ? "Running..." : "Run ChemEx"}</span>
        </button>
      </div>
    </div>
  );
};
