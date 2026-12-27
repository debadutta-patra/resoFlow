import React from 'react';
import { Square } from 'lucide-react';
import { type LineageInfo, isRunActive } from '../../lib/chemexRun';
import type { CommittedStepSummary } from '../../lib/committedResults';
import type { ParameterConfig } from '../../lib/parameterConfig';
import { FIT_MODE_HELP, lastCommittedText, type RunProgress } from '../../lib/runProgress';
import { AnalysisHeader } from '../analysis/AnalysisHeader';
import { RestoreResultsButton, RunButton } from '../analysis/RunButtons';
import { ConfigChangedBadge, FitModeHelp, LineageBadge, LiveRunBadge, StaleStartingValuesBadge } from './RunStatusBadges';
import SaveButton from './SaveButton';
import StartingValuesMenu from './StartingValuesMenu';
import { btnSecondary } from './styles';

export type FitMode = 'global' | 'individual';

interface ChemexRunBarProps {
  analysis: { name: string; completed_at?: string | null };
  projectUuid: string;
  status: string;
  /** Set as soon as a run was asked for, before the server has answered. */
  isRunning: boolean;
  isCancelling: boolean;
  progress: RunProgress | null;
  lastCommitted: CommittedStepSummary | null;
  stale: { count: number; noun: string; onClick: () => void };
  isConfigChangedSinceRun: boolean;
  lineage: LineageInfo | null;
  sourceRunExists: boolean;
  /** Left out where all residues are always fitted together. */
  fitMode?: { value: FitMode; onChange: (mode: FitMode) => void };
  overview: React.ComponentProps<typeof StartingValuesMenu>['overview'];
  parameterConfig: ParameterConfig;
  onApplyStartingValues: (next: ParameterConfig, message: string) => void;
  hasBackup: boolean;
  isRestoring?: boolean;
  unsaved: boolean;
  /** Why no run can start; also the tooltip of the disabled button. */
  runBlocked: string | null;
  onBack: () => void;
  onReport: () => void;
  onSave: () => void;
  onRun: () => void;
  onStop: () => void;
  onContinueRun: () => void;
  onRestore: () => void;
}

const FIT_MODES: Array<[FitMode, string]> = [['global', 'Global'], ['individual', 'Individual']];

/** Header row of the ChemEx pages: status of the run and its warnings, and the buttons that stop, restore, save and start a fit. */
export const ChemexRunBar: React.FC<ChemexRunBarProps> = ({
  analysis, projectUuid, status, isRunning, isCancelling, progress, lastCommitted, stale,
  isConfigChangedSinceRun, lineage, sourceRunExists, fitMode, overview, parameterConfig,
  onApplyStartingValues, hasBackup, isRestoring = false, unsaved, runBlocked, onBack, onReport,
  onSave, onRun, onStop, onContinueRun, onRestore,
}) => {
  const isActive = isRunActive(status);
  const isBusy = isActive || isRunning;
  const isStopping = isCancelling || status === 'CANCELLING';
  return (
    <AnalysisHeader
      title={analysis.name}
      onBack={onBack}
      status={status}
      isBusy={isBusy}
      statusTitle={lastCommitted ? lastCommittedText({ stepName: lastCommitted.name, redchi: lastCommitted.redchi, at: analysis.completed_at }) ?? undefined : undefined}
      onReport={status === 'COMPLETED' ? onReport : undefined}
      badges={
        <>
          {isBusy && progress && <LiveRunBadge progress={progress} />}
          <StaleStartingValuesBadge {...stale} />
          <ConfigChangedBadge show={isConfigChangedSinceRun} />
          <LineageBadge lineage={lineage} projectUuid={projectUuid} sourceExists={sourceRunExists} />
        </>
      }
    >
      {isActive && (
        <button
          onClick={onStop}
          disabled={isStopping}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 dark:text-red-500 text-xs font-bold rounded-lg border border-red-200 transition-all shadow-sm disabled:opacity-50"
        >
          <Square size={13} fill="currentColor" /> {isStopping ? 'Cancelling...' : 'Stop Run'}
        </button>
      )}

      {fitMode && (
        <div role="group" aria-label="Fit mode" className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 rounded-lg p-1 border border-slate-200 dark:border-slate-700" title={FIT_MODE_HELP}>
          <span className="px-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">Fit mode</span>
          {FIT_MODES.map(([mode, label]) => (
            <button
              key={mode}
              onClick={() => fitMode.onChange(mode)}
              aria-pressed={fitMode.value === mode}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all border ${
                fitMode.value === mode
                  ? 'bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-400 shadow-sm border-slate-200 dark:border-slate-600'
                  : 'border-transparent text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
          <FitModeHelp />
        </div>
      )}

      <StartingValuesMenu
        overview={overview}
        parameterConfig={parameterConfig}
        onApply={onApplyStartingValues}
        onContinueFromRun={status === 'COMPLETED' ? onContinueRun : undefined}
        disabled={isBusy}
      />

      {hasBackup && (
        <RestoreResultsButton
          disabled={isBusy || isRestoring}
          title="Swap the current results with the previous run's results (backup). Starting values are not changed."
          onRestore={onRestore}
        />
      )}

      <SaveButton dirty={unsaved} onSave={onSave} className={btnSecondary} />

      <RunButton label="Run ChemEx" isBusy={isBusy} blocked={runBlocked} title="Run the fit with ChemEx" onRun={onRun} />
    </AnalysisHeader>
  );
};
