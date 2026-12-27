import React, { useEffect, useState } from 'react';
import { Activity, SlidersHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useSdmSetup } from '../hooks/useSdmSetup';
import { useStepInLink } from '../hooks/useStepInLink';
import { useTableView } from '../hooks/useTableView';
import { statusOfUnqueued } from '../lib/analysisSteps';
import { type SdmProgress, sdmRunBlocked, type SdmStepId, sdmSteps } from '../lib/sdmSteps';
import type { SourceAnalysisOption } from '../lib/spectralDensity';
import api from '../services/api';
import { AnalysisCard } from './analysis/AnalysisCard';
import { AnalysisHeader } from './analysis/AnalysisHeader';
import { RunButton } from './analysis/RunButtons';
import { LoadingResults } from './analysis/ResultsNotices';
import type { Step } from './analysis/StepBar';
import { SdmMultiFieldResults } from './sdm/SdmMultiFieldResults';
import { SdmResults, type SdmSortColumn } from './sdm/SdmResults';
import { SdmSetupPanel } from './sdm/SdmSetupPanel';
import type { MultiFieldResultsShape, SdmAnalysis } from './sdm/types';

interface SdmAnalysisManagerProps {
  /** The SDM analysis row, created the standard way via POST /analysis. */
  analysis: { analysis_uuid: string; name: string; status: string; parameters?: string | null; experimental?: boolean };
  projectUuid: string;
  /** Every analysis in the project; sources are filtered out of this. */
  analyses: SourceAnalysisOption[];
  onUpdate?: () => void;
  onClose: () => void;
}

/** A saved source may have been deleted or run again since. */
const isOffered = (options: SourceAnalysisOption[], uuid: string) => options.some((a) => a.analysis_uuid === uuid);

/** Page of a spectral density mapping. */
export const SdmAnalysisManager: React.FC<SdmAnalysisManagerProps> = ({
  analysis,
  projectUuid,
  analyses,
  onUpdate,
  onClose,
}) => {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<SdmAnalysis | null>(null);
  const [excludedResidues, setExcludedResidues] = useState<string[]>([]);
  // Applied server-side on read, so changing it needs no re-run.
  const [noeThreshold, setNoeThreshold] = useState<string>('0.65');
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState('');
  const [rexEnabled, setRexEnabled] = useState(false);
  const [rexFlagName, setRexFlagName] = useState('');

  const setup = useSdmSetup(analyses);
  const { restore } = setup;

  const [activeTab, setActiveTab] = useStepInLink<SdmStepId>(
    analysis.status === 'COMPLETED' ? ['setup', 'results'] : ['setup'],
    analysis.status === 'COMPLETED' ? 'results' : 'setup',
  );
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [selectedResidue, setSelectedResidue] = useState('');
  const view = useTableView<SdmSortColumn>('res');

  useEffect(() => {
    // Absent keys mean "disabled", so an older server never enables a
    // control the backend would reject.
    api
      .get('/api/capabilities')
      .then((res) => {
        setRexEnabled(Boolean(res.data?.features?.experimental_sdm_rex));
        setRexFlagName(String(res.data?.flags?.experimental_sdm_rex ?? ''));
      })
      .catch(() => setRexEnabled(false));
  }, []);

  // Restore the saved configuration and exclusions, the way every other
  // analysis module reads its own analysis.parameters.
  useEffect(() => {
    if (!analysis.parameters) return;
    try {
      const params = JSON.parse(analysis.parameters);
      setExcludedResidues(params.excludedResidues || []);
      if ('noeThreshold' in params) {
        setNoeThreshold(params.noeThreshold == null ? '' : String(params.noeThreshold));
      }
      restore(params);
    } catch {
      // A malformed parameters blob should not stop the panel rendering.
    }
  }, [analysis.parameters, restore]);

  const fetchResults = React.useCallback(() => {
    if (analysis.status !== 'COMPLETED') return;
    api
      .get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/sdm/results`)
      .then((res) => setSelected(res.data))
      .catch(() => {
        setError('Could not load the results');
        setActiveTab('setup');
      });
  }, [projectUuid, analysis.analysis_uuid, analysis.status]);

  useEffect(() => {
    fetchResults();
  }, [fetchResults]);

  const handleToggleResidueExclusion = async (assignment: string) => {
    try {
      const params = JSON.parse(analysis.parameters || '{}');
      const current: string[] = params.excludedResidues || [];
      const next = current.includes(assignment)
        ? current.filter((a) => a !== assignment)
        : [...current, assignment];
      params.excludedResidues = next;
      await api.put(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}`, {
        parameters: JSON.stringify(params),
      });
      setExcludedResidues(next);
      // Exclusions are applied server-side on read, so refetching brings back
      // a summary that matches the residues now shown.
      const res = await api.get(
        `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/sdm/results`,
      );
      setSelected(res.data);
      onUpdate?.();
    } catch (err) {
      setError('Could not update the excluded residues');
    }
  };

  const applyNoeThreshold = async (raw: string) => {
    setNoeThreshold(raw);
    const trimmed = raw.trim();
    const value = trimmed === '' ? null : Number(trimmed);
    if (value !== null && !Number.isFinite(value)) return;
    try {
      const params = JSON.parse(analysis.parameters || '{}');
      params.noeThreshold = value;
      await api.put(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}`, {
        parameters: JSON.stringify(params),
      });
      const res = await api.get(
        `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/sdm/results`,
      );
      setSelected(res.data);
      onUpdate?.();
    } catch {
      setError('Could not update the hetNOE threshold');
    }
  };

  const handleRun = async () => {
    setIsRunning(true);
    setError('');
    try {
      const body = {
        ...setup.requestBody(rexEnabled),
        name: analysis.name,
        noe_threshold: noeThreshold.trim() === '' ? null : Number(noeThreshold),
      };
      const res = await api.post(
        `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/sdm/run`,
        body,
      );
      setSelected(res.data);
      if (res.data.results) setActiveTab('results');
      onUpdate?.();
    } catch (err: any) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : detail?.message || 'Mapping failed');
    } finally {
      setIsRunning(false);
    }
  };

  const results = selected?.results ?? null;
  const multiField =
    (results as unknown as { mode?: string } | null)?.mode === 'multi_field' ? (results as unknown as MultiFieldResultsShape) : null;

  const status = isRunning ? 'RUNNING' : statusOfUnqueued(selected?.status ?? analysis.status);
  const progress: SdmProgress = {
    sources: [
      { role: 'R1', chosen: isOffered(setup.r1Options, setup.r1Uuid) },
      { role: setup.r2Option.sourceType === 'CPMG' ? 'CPMG R₂,₀' : 'R2', chosen: isOffered(setup.r2Options, setup.r2Uuid) },
      { role: 'hetNOE', chosen: isOffered(setup.noeOptions, setup.noeUuid) },
    ],
    b0: setup.fieldCheck.b0,
    fieldMessage: setup.fieldCheck.message,
    constantIssues: setup.constantIssues.map((issue) => issue.message),
    isRunning,
    status,
    results: results && { residueCount: results.summary.n_residues, tauNs: multiField ? null : results.summary.tau_c_estimate_ns },
  };
  const states = sdmSteps(progress);
  const iconCls = 'w-7 h-7 min-w-[28px] shrink-0 text-blue-700 dark:text-indigo-500';
  const steps: Step<SdmStepId>[] = [
    { ...states.setup, id: 'setup', label: 'Setup', icon: <SlidersHorizontal className={iconCls} />, onClick: () => setActiveTab('setup') },
    { ...states.results, id: 'results', label: 'Results', icon: <Activity className={iconCls} />, disabled: !results, onClick: () => setActiveTab('results') },
  ];

  return (
    <div className="space-y-4">
      <AnalysisHeader
        title={analysis.name}
        onBack={onClose}
        status={status}
        isBusy={isRunning}
        onReport={status === 'COMPLETED' ? () => navigate(`/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/report`) : undefined}
      >
        <RunButton
          label="Run Mapping"
          isBusy={isRunning}
          blocked={sdmRunBlocked(progress)}
          title="Compute the spectral densities from the three sources"
          onRun={handleRun}
        />
      </AnalysisHeader>

      <AnalysisCard error={error} onDismissError={() => setError('')} message="" steps={steps} active={activeTab}>
        {activeTab === 'setup' && (
          <SdmSetupPanel setup={setup} analyses={analyses} rexEnabled={rexEnabled} rexFlagName={rexFlagName} />
        )}
        {activeTab === 'results' && results && (
          multiField ? (
            <SdmMultiFieldResults results={multiField} analysis={analysis} projectUuid={projectUuid} onError={setError} />
          ) : (
            <SdmResults
              analysis={analysis}
              projectUuid={projectUuid}
              results={results}
              experimental={Boolean(selected?.experimental)}
              view={view}
              flaggedOnly={flaggedOnly}
              onFlaggedOnly={setFlaggedOnly}
              selected={selectedResidue}
              onSelect={setSelectedResidue}
              excludedResidues={excludedResidues}
              onToggleExclusion={handleToggleResidueExclusion}
              noeThreshold={noeThreshold}
              onNoeThreshold={applyNoeThreshold}
              onError={setError}
            />
          )
        )}
        {activeTab === 'results' && !results && <LoadingResults />}
      </AnalysisCard>
    </div>
  );
};

export default SdmAnalysisManager;
