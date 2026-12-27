import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAnalysisIcons } from '../hooks/useAnalysisIcons';
import { usePlaneTimes } from '../hooks/usePlaneTimes';
import { usePolling } from '../hooks/usePolling';
import { useStepInLink } from '../hooks/useStepInLink';
import { useTableView } from '../hooks/useTableView';
import { isCompleted, statusOfUnqueued } from '../lib/analysisSteps';
import { togglePlaneExclusion } from '../lib/relaxationExclusions';
import type { PeakSortColumn } from '../lib/relaxationResults';
import {
  parseParameters, type RelaxationProgress, relaxationRunBlocked, type RelaxationStepId, relaxationSteps,
  type RunSettings, savedSettings, settingsPayload,
} from '../lib/relaxationSetup';
import api from '../services/api';
import { AnalysisCard } from './analysis/AnalysisCard';
import { AnalysisHeader } from './analysis/AnalysisHeader';
import { RestoreResultsButton, RunButton } from './analysis/RunButtons';
import { RunLogPanel } from './analysis/RunLogPanel';
import { type Step, StepIcon } from './analysis/StepBar';
import { FitParametersTab } from './relaxation/FitParametersTab';
import { RelaxationResultsTab } from './relaxation/RelaxationResultsTab';
import { RerunDialog } from './analysis/RerunDialog';
import { SpectraTab } from './relaxation/SpectraTab';
import type { PlotColors, RatePlotErrorType, RelaxationAnalysis, RelaxationResults, RelaxationSpectrum } from './relaxation/types';

interface AnalysisManagerProps {
  /** The analysis as it was loaded; the page itself keeps track of what changes later. */
  analysis: RelaxationAnalysis;
  projectUuid: string;
  availableSpectra: RelaxationSpectrum[];
  onStatusChange?: (status: string) => void;
  onDelete?: () => void;
  onClose: () => void;
}

const TROUBLESHOOTING = [
  'The spectra need finished peak fits with valid assignments.',
  'R1/T1 needs a VD list (variable delays) in the settings of the spectrum.',
  'R2/T2 needs a VC list (loop counts) and its delay in the settings of the spectrum.',
  'The number of delays must match the number of planes of the pseudo-3D spectrum.',
];

/** Page of a T1, T2 or hetNOE analysis. */
const AnalysisManager: React.FC<AnalysisManagerProps> = ({
  analysis, projectUuid, availableSpectra, onStatusChange, onDelete, onClose,
}) => {
  const navigate = useNavigate();
  const { nmrSpectraIcon, peakFittingIcon, fitParametersIcon, terminalLogsIcon } = useAnalysisIcons();
  const analysisUrl = `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}`;

  const [current, setCurrent] = useState<RelaxationAnalysis>(analysis);
  const [parameters, setParameters] = useState(() => parseParameters(analysis.parameters));
  // What was saved last, for changes that follow each other before the page is drawn again.
  const savedParameters = useRef(parameters);
  const [settings, setSettings] = useState<RunSettings>(() => savedSettings(parameters));
  const status = statusOfUnqueued(current.status);
  const isRunning = status === 'RUNNING';

  const hasEnded = isCompleted(status) || status === 'FAILED' || status === 'CANCELLED';
  const [activeTab, setActiveTab] = useStepInLink<RelaxationStepId>(
    hasEnded ? ['spectra', 'parameters', 'logs', 'results'] : ['spectra', 'parameters', 'logs'],
    isCompleted(status) ? 'results' : status === 'RUNNING' || status === 'FAILED' ? 'logs' : 'spectra',
  );
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [logs, setLogs] = useState('');
  const [results, setResults] = useState<RelaxationResults | null>(null);
  const [resultsAnswered, setResultsAnswered] = useState(false);
  const [selectedResidue, setSelectedResidue] = useState('');
  const [showRerunWarning, setShowRerunWarning] = useState(false);
  const view = useTableView<PeakSortColumn>('res', ['redchi', 'error']);

  const hasDelays = ['R1', 'R2', 'T1', 'T2'].includes((current.analysis_type || '').toUpperCase());
  const planes = usePlaneTimes(projectUuid, current.spectra, hasDelays);

  const takeAnalysis = (next: RelaxationAnalysis) => {
    const params = parseParameters(next.parameters);
    savedParameters.current = params;
    setParameters(params);
    setCurrent(next);
  };

  /** Show a change at once and save it; `undefined` removes a value. */
  const saveParameters = async (patch: Record<string, unknown>) => {
    const next = { ...savedParameters.current, ...patch };
    savedParameters.current = next;
    setParameters(next);
    try {
      await api.put(analysisUrl, { parameters: JSON.stringify(next) });
    } catch (err) {
      setError('Failed to save the change');
      console.error(err);
    }
  };

  const fetchLogs = async () => {
    try {
      const { data } = await api.get(`${analysisUrl}/logs`);
      if (data?.logs !== undefined) setLogs(data.logs);
      if (data?.error_message) setCurrent(prev => (prev.error_message === data.error_message ? prev : { ...prev, error_message: data.error_message }));
    } catch (err) {
      console.error('Failed to fetch logs', err);
    }
  };

  const fetchResults = async () => {
    setResultsAnswered(false);
    try {
      const { data } = await api.get(`${analysisUrl}/results`);
      if (data.results) setResults(data.results);
    } catch (err) {
      console.error('Failed to fetch results', err);
    } finally {
      setResultsAnswered(true);
    }
  };

  const pollStatus = async () => {
    try {
      const { data } = await api.get(`/api/projects/${projectUuid}/analysis`);
      const updated = data.find((a: RelaxationAnalysis) => a.analysis_uuid === analysis.analysis_uuid);
      if (!updated || updated.status === current.status) return;
      takeAnalysis(updated);
      if (isCompleted(updated.status)) setActiveTab(tab => (tab === 'logs' ? 'results' : tab));
      onStatusChange?.(updated.status);
    } catch (err) {
      console.error('Polling failed', err);
    }
  };

  usePolling(pollStatus, 3000, isRunning);
  usePolling(fetchLogs, 2000, isRunning);

  useEffect(() => {
    if (isCompleted(status)) fetchResults();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    if (activeTab === 'logs' || status === 'RUNNING' || status === 'FAILED') fetchLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, status]);

  const handleToggleSpectrum = async (spectrumId: number) => {
    const isSelected = current.spectra.some(s => s.id === spectrumId);
    const added = availableSpectra.find(s => s.id === spectrumId);
    const spectra = isSelected ? current.spectra.filter(s => s.id !== spectrumId) : added ? [...current.spectra, added] : current.spectra;
    try {
      await api.put(`${analysisUrl}/spectra`, spectra.map(s => s.id));
      setCurrent(prev => ({ ...prev, spectra }));
    } catch (err) {
      setError('Failed to update spectra selection');
      console.error(err);
    }
  };

  const handleUseHeight = async (useHeight: boolean) => {
    try {
      await api.put(analysisUrl, { use_height: useHeight });
      setCurrent(prev => ({ ...prev, use_height: useHeight }));
    } catch (err) {
      setError('Failed to update fitting preference');
      console.error(err);
    }
  };

  const excludedResidues: string[] = parameters.excludedResidues ?? [];
  const handleToggleExclusion = (assignment: string) => {
    const saved: string[] = savedParameters.current.excludedResidues ?? [];
    saveParameters({ excludedResidues: saved.includes(assignment) ? saved.filter(a => a !== assignment) : [...saved, assignment] });
  };

  const handleRun = async () => {
    setIsLoading(true);
    setError('');
    const { excluded_planes, ...shared } = settingsPayload(settings);
    const runParameters = { ...shared, ...(hasDelays && { excluded_planes }) };
    try {
      await api.post(`${analysisUrl}/run`, {
        spectrum_ids: current.spectra.map(s => s.id),
        ...runParameters,
        excluded_residues: excludedResidues,
      });
      // The server has saved the settings too; a later change of a colour must not undo that.
      savedParameters.current = { ...savedParameters.current, ...runParameters };
      setParameters(savedParameters.current);
      setCurrent(prev => ({ ...prev, status: 'RUNNING', error_message: undefined }));
      setShowRerunWarning(false);
      setLogs('');
      setResults(null);
      setActiveTab('logs');
      onStatusChange?.('RUNNING');
    } catch (err: any) {
      const detail = err.response?.data?.detail || 'Failed to start analysis';
      setError(typeof detail === 'string' ? detail : JSON.stringify(detail));
      console.error('Analysis start error:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRestore = async () => {
    setIsLoading(true);
    try {
      const { data } = await api.post(`${analysisUrl}/restore`);
      takeAnalysis(data);
      onStatusChange?.(data.status);
      await fetchResults();
    } catch (err) {
      setError('Failed to restore analysis');
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Are you sure you want to delete this analysis? This action cannot be undone.')) return;
    try {
      await api.delete(analysisUrl);
      (onDelete ?? onClose)();
    } catch (err) {
      console.error('Failed to delete analysis:', err);
      setError('Failed to delete analysis. Please try again.');
    }
  };

  const progress: RelaxationProgress = {
    spectra: current.spectra,
    delayError: planes.error,
    useHeight: current.use_height,
    uncertaintyMethod: settings.uncertaintyMethod,
    run: { status, isRunning: false },
    results: results?.peak_results?.length ? { residueCount: results.peak_results.length } : null,
  };
  const states = relaxationSteps(progress);
  const step = (id: RelaxationStepId, label: string, icon: string, disabled = false): Step<RelaxationStepId> => ({
    ...states[id], id, label, icon: <StepIcon src={icon} />, disabled, onClick: () => setActiveTab(id),
  });
  const hasOutcome = !!results || hasEnded;
  const steps = [
    step('spectra', 'Spectra', nmrSpectraIcon),
    step('parameters', 'Fit Parameters', fitParametersIcon),
    step('logs', 'Logs', terminalLogsIcon),
    step('results', 'Results', peakFittingIcon, !hasOutcome),
  ];

  const hasResampled = !!results?.peak_results?.some(p => p.rate_err_resampled !== undefined);
  const errorType: RatePlotErrorType = parameters.ratePlotErrorType ?? (hasResampled ? 'resampled' : 'covariance');
  const colors: Partial<PlotColors> = {
    plotColor: parameters.plotColor, observedColor: parameters.observedColor, ratesColor: parameters.ratesColor,
  };
  // An earlier run leaves results that a new one replaces.
  const needsQuestion = isCompleted(status) || status === 'FAILED';

  return (
    <div className="space-y-4">
      <AnalysisHeader
        title={current.name}
        onBack={onClose}
        status={status}
        isBusy={isRunning}
        onReport={status === 'COMPLETED' ? () => navigate(`/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/report`) : undefined}
      >
        {current.has_backup && (
          <RestoreResultsButton
            disabled={isLoading || isRunning}
            title="Bring back the results of the previous run"
            onRestore={handleRestore}
          />
        )}
        <RunButton
          label="Run Analysis"
          isBusy={isRunning}
          blocked={isLoading ? 'Please wait' : relaxationRunBlocked(progress)}
          title="Fit the relaxation data"
          onRun={needsQuestion ? () => setShowRerunWarning(true) : handleRun}
        />
      </AnalysisHeader>

      <AnalysisCard error={error} onDismissError={() => setError('')} message="" steps={steps} active={activeTab}>
        {activeTab === 'spectra' && (
          <SpectraTab
            available={availableSpectra}
            selected={current.spectra}
            onToggleSpectrum={handleToggleSpectrum}
            hasDelays={hasDelays}
            planeTimes={planes.times}
            planeTimesError={planes.error}
            excludedPlanes={settings.excludedPlanes}
            onTogglePlane={(spectrumId, plane) =>
              setSettings(prev => ({ ...prev, excludedPlanes: togglePlaneExclusion(prev.excludedPlanes, spectrumId, plane) }))
            }
            onDelete={onDelete && handleDelete}
          />
        )}
        {activeTab === 'parameters' && (
          <FitParametersTab
            settings={settings}
            onChange={patch => setSettings(prev => ({ ...prev, ...patch }))}
            useHeight={current.use_height}
            onUseHeight={handleUseHeight}
          />
        )}
        {activeTab === 'logs' && (
          <RunLogPanel
            analysis={current}
            status={status}
            isRunning={isRunning}
            logs={logs}
            error={
              status === 'FAILED'
                ? `${current.error_message || 'The fit stopped with an error.'}\n\nThings to check:\n${TROUBLESHOOTING.map(tip => `• ${tip}`).join('\n')}`
                : undefined
            }
            engine={(current.analysis_type || 'relaxation').toLowerCase()}
            runLabel="Run Analysis"
          />
        )}
        {activeTab === 'results' && (
          <RelaxationResultsTab
            analysis={current}
            projectUuid={projectUuid}
            status={status}
            results={results}
            isLoading={isCompleted(status) && !resultsAnswered}
            view={view}
            selected={selectedResidue}
            onSelect={setSelectedResidue}
            errorType={errorType}
            onErrorType={type => saveParameters({ ratePlotErrorType: type })}
            colors={colors}
            onColors={next => saveParameters({ plotColor: next.plotColor, observedColor: next.observedColor, ratesColor: next.ratesColor })}
            excluded={excludedResidues}
            onToggleExclusion={handleToggleExclusion}
            onError={setError}
          />
        )}
      </AnalysisCard>

      {showRerunWarning && (
        <RerunDialog isLoading={isLoading} error={error} onClose={() => setShowRerunWarning(false)} onRun={handleRun} />
      )}
    </div>
  );
};

export default AnalysisManager;
