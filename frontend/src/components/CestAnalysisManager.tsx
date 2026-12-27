import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOptionalUserRuns } from '../context/RunsContext';
import { useCestSetup } from '../hooks/useCestSetup';
import { useChemexSteps } from '../hooks/useChemexSteps';
import { useFieldColors } from '../hooks/useFieldColors';
import { useMethodEditor } from '../hooks/useMethodEditor';
import { useParameterEditor } from '../hooks/useParameterEditor';
import { useProjectSettings } from '../hooks/useProjectSettings';
import { useResultsView } from '../hooks/useResultsView';
import { useReviewCount } from '../hooks/useReviewCount';
import { useStepInLink } from '../hooks/useStepInLink';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { type ChemexProgress, isCompleted, preparedCount, runBlockedReason } from '../lib/analysisSteps';
import { fittedShiftsFromResults, initPicksFromPeaks } from '../lib/cestPicking';
import { type ChemexResults, resultsSummary } from '../lib/chemexResults';
import {
  chemexConfigHash,
  experimentsFingerprint,
  findLineage,
  isRunActive,
  preflightChemexValidation,
  RERUN_CONFIRM_MESSAGE,
} from '../lib/chemexRun';
import { committedGlobalsByStep, lastCommittedStep } from '../lib/committedResults';
import { getNucleusInfoForModule } from '../lib/experimentPlugin';
import {
  applyMeasuredRates,
  clearMeasuredRates,
  type RateKey,
  type RateSourceAnalysis,
} from '../lib/measuredRates';
import {
  applyGridCoordinatesToConfig,
  canonicalizeParameterConfig,
  isResidueExcluded,
  seedCsAFromPeakPositions,
  startingProvenance,
} from '../lib/parameterConfig';
import { METHOD_STEP_PARAM, readLinkParam, writeLinkParam } from '../lib/pageLink';
import { applyExclusionsToExperimentToml } from '../lib/parameterToml';
import { EMPTY_REVIEW, normalizeReviewBook, type ReviewBook } from '../lib/residueReview';
import { minorPickFlag } from '../lib/residueSelection';
import type { RunProgress } from '../lib/runProgress';
import { cestPlugin } from '../plugins/cestPlugin';
import api from '../services/api';
import { CestResultsTab } from './cest/CestResultsTab';
import { CestSetupTab } from './cest/CestSetupTab';
import { ExperimentPreview } from './cest/ExperimentPreview';
import { type CestMasks, PickCestPanel, type PickKey } from './cest/PickCestPanel';
import {
  type CestAnalysis,
  type CestPick,
  type CestProfile,
  type CestSpectrum,
  EMPTY_CEST_PICK,
} from './cest/types';
import { AnalysisCard } from './analysis/AnalysisCard';
import { ChemexRunBar } from './chemex/ChemexRunBar';
import { LoadingSetup, NoResults } from './analysis/ResultsNotices';
import { RunLogPanel } from './analysis/RunLogPanel';
import { MethodsTab } from './methods/MethodsTab';
import type { ResidueItem } from './methods/ResidueSelector';
import { ParametersTab } from './parameters/ParametersTab';
import { usePolling } from '../hooks/usePolling';
import { useRunEnd } from '../hooks/useRunEnd';

interface CestAnalysisManagerProps {
  analysis: CestAnalysis;
  projectUuid: string;
  availableSpectra: CestSpectrum[];
  allAnalyses: CestAnalysis[];
  onStatusChange?: (status: string) => void;
  onUpdate?: () => void;
  onDelete?: () => void;
  onClose?: () => void;
}



// ── Component ───────────────────────────────────────────────────────────
const CestAnalysisManager: React.FC<CestAnalysisManagerProps> = ({
  analysis, projectUuid, availableSpectra: _availableSpectra, allAnalyses,
  onStatusChange, onUpdate, onDelete: _onDelete, onClose,
}) => {
  const navigate = useNavigate();
  const userRuns = useOptionalUserRuns();

  const cestSpectra = useMemo(
    () => _availableSpectra.filter(s => (s.experiment_type || '').toUpperCase().includes('CEST') && s.is_fitted),
    [_availableSpectra]
  );

  const [activeTab, setActiveTab] = useStepInLink(
    ['experiments', 'pick_cest', 'parameters', 'methods', 'logs', 'results'],
    isCompleted(analysis.status) || readLinkParam(METHOD_STEP_PARAM) ? 'results' : 'experiments',
  );
  const [status, setStatus] = useState(analysis.status);
  const [isRunning, setIsRunning] = useState(
    analysis.status === 'RUNNING' || analysis.status === 'PENDING'
  );
  const isSubmittingRunRef = useRef(false);

  useEffect(() => {
    if (isSubmittingRunRef.current) return;
    if (analysis.status && analysis.status !== status) {
      setStatus(analysis.status);
      setIsRunning(analysis.status === 'RUNNING' || analysis.status === 'PENDING');
    }
  }, [analysis.status]);

  const [isCancelling, setIsCancelling] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [hasBackup, setHasBackup] = useState(false);

  // ── Experiment Tab State ──
  const [model, setModel] = useState('2st');
  const [fitMode, setFitMode] = useState<'global' | 'individual'>('global');
  const [generatedExperiments, setGeneratedExperiments] = useState<any[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const setup = useCestSetup(cestSpectra);
  const { selectedSpectrumIds, selectedModule, filterPlanes } = setup;

  // ── Pick CEST State ──
  const [profiles, setProfiles] = useState<CestProfile[]>([]);
  const [picks, setPicks] = useState<Record<string, CestPick>>({});
  const [pickMode, setPickMode] = useState<PickKey>('cs_a');
  const [residueReview, setResidueReview] = useState<ReviewBook>({});
  const [cestMasks, setCestMasks] = useState<CestMasks>({});

  const notify = (msg: string, ms = 3000) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), ms);
  };

  // ── Parameters & Methods (shared ChemEx editors) ──
  const parameterEditor = useParameterEditor({
    createDefault: cestPlugin.parameters.createDefaultParameters,
    codec: cestPlugin.parameters.codec,
    profiles,
    picks: picks as any,
  });
  const { parameterConfig, setParameterConfig } = parameterEditor;

  // Selectable residues for method steps (excluding residues excluded in Pick CEST or Parameters)
  const residueItems: ResidueItem[] = useMemo(
    () =>
      profiles
        .filter(p => !isResidueExcluded(parameterConfig, p.residue, profiles))
        .map(p => ({
          id: p.residue,
          number: parseInt(p.residue.replace(/\D/g, ''), 10) || 0,
          label: p.full_residue || p.residue,
          hasData: !!(p.experiments && p.experiments.length > 0 && !p.experiments[0].error),
          hasMinorPick: minorPickFlag(picks, p.residue),
        })),
    [profiles, parameterConfig, picks]
  );

  const runLocked = isRunActive(status, isRunning);
  const methodEditor = useMethodEditor({
    onCatalog: parameterEditor.setCatalog,
    projectUuid,
    analysisUuid: analysis.analysis_uuid,
    family: cestPlugin.endpointFamily,
    model,
    residueItems,
    isResidueExcluded: parameterEditor.isExcluded,
    exclusionKey: parameterConfig.excludedResidues,
    inputsKey: experimentsFingerprint(generatedExperiments),
    locked: runLocked,
    parameterToml: parameterEditor.effectiveParameterToml,
    notify,
  });
  const { methodConfig, blockingErrors, runOverview } = methodEditor;
  const [lastRunConfigHash, setLastRunConfigHash] = useState<string>('');
  const [lastRunTimestamp, setLastRunTimestamp] = useState<string>('');

  // ── Results Tab State ──
  const [analysisResults, setAnalysisResults] = useState<ChemexResults | null>(null);
  const [resultsAnswered, setResultsAnswered] = useState(false);
  const [setupAnswered, setSetupAnswered] = useState(false);
  const committedByStep = useMemo(() => committedGlobalsByStep(analysisResults), [analysisResults]);
  const lastCommitted = useMemo(() => lastCommittedStep(analysisResults), [analysisResults]);
  const [selectedStep, setSelectedStep] = useState<string>('');
  const [currentResultResidue, setCurrentResultResidue] = useState<string>('');
  const { fieldColors, setFieldColors } = useFieldColors(analysisResults?.residues);
  const view = useResultsView();

  // ── Logs State ──
  const [logs, setLogs] = useState('');
  const [progressInfo, setProgressInfo] = useState<RunProgress | null>(null);
  const logRef = useRef<HTMLPreElement>(null);

  // ── Preview File State ──
  const [previewFile, setPreviewFile] = useState<{ name: string; content: string } | null>(null);

  // Automatically update generatedExperiments to comment/uncomment excluded residues in [data.profiles]
  useEffect(() => {
    setGeneratedExperiments(prevExps => {
      if (!prevExps || prevExps.length === 0) return prevExps;
      let changed = false;
      const nextExps = prevExps.map(exp => {
        if (!exp || !exp.toml_content) return exp;
        const nextToml = applyExclusionsToExperimentToml(exp.toml_content, parameterConfig, profiles);
        if (nextToml !== exp.toml_content) {
          changed = true;
          return { ...exp, toml_content: nextToml };
        }
        return exp;
      });
      return changed ? nextExps : prevExps;
    });
  }, [parameterConfig.excludedResidues, profiles]);

  const effectiveParameterToml = parameterEditor.effectiveParameterToml;
  const staleParamCount = parameterEditor.staleResidues.length;
  const nucleusInfo = useMemo(() => getNucleusInfoForModule(selectedModule), [selectedModule]);
  const { sequence, settings: projectSettings } = useProjectSettings(projectUuid);
  const gapContext = useMemo(() => ({ sequence, offset: projectSettings.sequence_offset }), [sequence, projectSettings.sequence_offset]);

  // Run honesty hash
  const currentConfigHash = chemexConfigHash({
    parameterToml: effectiveParameterToml,
    methodToml: methodEditor.effectiveMethodToml,
    model,
    fitMode,
  });
  const isConfigChangedSinceRun = status === 'COMPLETED' && !!lastRunConfigHash && currentConfigHash !== lastRunConfigHash;

  // Provenance and lineage tracking
  const lineageInfo = useMemo(() => findLineage(parameterConfig), [parameterConfig]);
  const sourceRunStillExists = !!lineageInfo && (allAnalyses || []).some(a => a.analysis_uuid === lineageInfo.sourceRunId);
  const catalogGlobals = useMemo(
    () => methodEditor.availableParamsMeta.filter(p => p.scope === 'global').map(p => p.name),
    [methodEditor.availableParamsMeta]
  );

  const loadProfilesQuietly = async () => {
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/profiles`);
      const nextProfiles = res.data.profiles || [];
      if (nextProfiles.length > 0) {
        setProfiles(nextProfiles);
        setParameterConfig(prev => canonicalizeParameterConfig(prev, nextProfiles));
      }
    } catch { /* ignore */ }
  };

  const fetchLogs = async () => {
    if (isSubmittingRunRef.current) return;
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/logs`);
      if (res.data.logs) {
        setLogs(res.data.logs);
      }
      const incomingStatus = res.data.status;
      const isTerminal = incomingStatus === 'COMPLETED' || incomingStatus === 'COMPLETED_WITH_ERRORS' || incomingStatus === 'FAILED' || incomingStatus === 'CANCELLED';

      if (res.data.progress && !isTerminal) {
        setProgressInfo(res.data.progress);
      } else if (isTerminal) {
        setProgressInfo(null);
        setIsRunning(false);
      }

      if (incomingStatus === 'RUNNING' || incomingStatus === 'PENDING') {
        setIsRunning(true);
      }

      if (incomingStatus && incomingStatus !== status) {
        setStatus(incomingStatus);
        onStatusChange?.(incomingStatus);
        onUpdate?.();
      }
    } catch { /* ignore */ }
  };

  // ── Load saved config and logs on mount ──
  useEffect(() => {
    // The profiles come second: they bring the residue names of the saved parameters in line.
    loadSavedConfig().then(loadProfilesQuietly);
    loadResults();
    fetchLogs();
  }, [analysis.analysis_uuid]);

  // ── Fetch logs when switching to logs tab ──
  useEffect(() => {
    if (activeTab === 'logs') {
      fetchLogs();
    }
  }, [activeTab]);

  // ── Poll logs while running ──
  useEffect(() => {
    if (status !== 'RUNNING' && status !== 'PENDING') return;
    fetchLogs();
  }, [status]);
  usePolling(fetchLogs, 3000, status === 'RUNNING' || status === 'PENDING');

  // Auto-scroll logs
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  const loadSavedConfig = async () => {
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/config`);
      if (res.data.config) {
        const c = res.data.config;
        if (c.model) setModel(c.model);
        if (c.fit_mode) setFitMode(c.fit_mode);
        if (c.picks) setPicks(c.picks);
        if (c.residue_review) setResidueReview(normalizeReviewBook(c.residue_review));
        if (c.cest_masks) setCestMasks(c.cest_masks);
        setup.restore(c);
        if (c.generatedExperiments) setGeneratedExperiments(c.generatedExperiments);
        setLastRunConfigHash(c.last_run_hash || '');
        setLastRunTimestamp(c.last_run_timestamp || '');
        setHasBackup(res.data.has_backup || false);

        parameterEditor.restore(c, profiles);
        methodEditor.restore(c);
      }
    } catch (e: any) {
      // An analysis without a saved config is not an error: the API answers with null.
      setError(e.response?.data?.detail || 'Failed to load the saved configuration');
    }
    markClean();
    setSetupAnswered(true);
  };

  const loadResults = async () => {
    setResultsAnswered(false);
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/results`);
      const results = res.data.results as ChemexResults;
      setAnalysisResults(results);

      // Determine initial step (§3.13: default to last step)
      const urlStep = readLinkParam(METHOD_STEP_PARAM);
      let initialStep = '';
      if (urlStep && results.step_order && results.step_order.includes(urlStep)) {
        initialStep = urlStep;
      } else if (results.step_order && results.step_order.length > 0) {
        initialStep = results.step_order[results.step_order.length - 1];
      }
      setSelectedStep(initialStep);

      const targetStepObj = initialStep && results.steps ? results.steps[initialStep] : null;
      const effectiveRes = targetStepObj?.residues || results.residues;
      if (effectiveRes && Object.keys(effectiveRes).length > 0) {
        setCurrentResultResidue(prev => prev && effectiveRes[prev] ? prev : Object.keys(effectiveRes)[0]);
      }
    } catch { /* likely no results yet */ } finally {
      setResultsAnswered(true);
    }
  };

  const handleStepSelect = (stepName: string) => {
    setSelectedStep(stepName);
    writeLinkParam(METHOD_STEP_PARAM, stepName);

    const targetStepObj = analysisResults?.steps?.[stepName];
    const effectiveRes = targetStepObj?.residues || analysisResults?.residues;
    if (effectiveRes && Object.keys(effectiveRes).length > 0) {
      if (!currentResultResidue || !effectiveRes[currentResultResidue]) {
        setCurrentResultResidue(Object.keys(effectiveRes)[0]);
      }
    }
  };

  useRunEnd(status, () => {
    loadResults();
    loadProfilesQuietly();
  });

  /** Parameters/Methods payload shared by save and run (same keys on every ChemEx page). */
  const chemexPayload = (overrides: { last_run_hash?: string; last_run_timestamp?: string } = {}) => ({
    parameter_toml: effectiveParameterToml,
    parameter_config: parameterEditor.parameterConfigForSave,
    method_toml: methodEditor.effectiveMethodToml,
    method_config: methodEditor.methodConfigForSave,
    model,
    fit_mode: fitMode,
    last_run_hash: overrides.last_run_hash ?? lastRunConfigHash,
    last_run_timestamp: overrides.last_run_timestamp ?? lastRunTimestamp,
  });

  const savePayload = {
    ...chemexPayload(),
    picks,
    residue_review: residueReview,
    cest_masks: cestMasks,
    generatedExperiments,
    ...setup.config,
  };
  const { dirty: unsaved, markClean } = useUnsavedChanges(savePayload);

  const saveConfig = async () => {
    try {
      await api.put(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/config`, savePayload);
      markClean();
      setSuccessMsg('Configuration saved');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (e: any) {
      setError(e.response?.data?.detail || 'Failed to save configuration');
    }
  };

  /** Initialise missing CS_A picks from the fitted peak positions (Pick CEST button). */
  const handleInitPicksFromPeaks = (): number => {
    const seeded = seedCsAFromPeakPositions(parameterConfig, profiles, picks);
    if (seeded.seeded.length) setParameterConfig(seeded.config);
    const init = initPicksFromPeaks(picks, profiles, EMPTY_CEST_PICK);
    if (init.filled.length) setPicks(init.picks);
    return init.filled.length;
  };

  const handleToggleExcludeResidue = parameterEditor.toggleExclude;

  const loadProfiles = async () => {
    await saveConfig();
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/profiles`);
      const nextProfiles = res.data.profiles || [];
      setProfiles(nextProfiles);
      setParameterConfig(prev => canonicalizeParameterConfig(prev, nextProfiles));
    } catch (e: any) {
      setError(e.response?.data?.detail || 'Failed to load profiles');
    }
  };

  const [isLoadingRates, setIsLoadingRates] = useState(false);
  const ratesLocked = runLocked
    ? 'Can be changed when the run has finished.'
    : parameterEditor.isRawParamEditMode
      ? 'Parameters is being edited as raw TOML. Apply or discard that first.'
      : profiles.length === 0
        ? 'Generate the data files first, so that the rates can be matched to their residues.'
        : isLoadingRates ? 'Loading the rates…' : null;

  /** Start from the rates of a relaxation analysis, or (null) from ChemEx's defaults again. */
  const handleInheritRates = async (rateKey: RateKey, source: RateSourceAnalysis | null) => {
    const name = rateKey.toUpperCase();
    setError('');
    if (!source) {
      setParameterConfig(prev => clearMeasuredRates(prev, rateKey));
      notify(`${name} starts from ChemEx's default again`);
      return;
    }
    setIsLoadingRates(true);
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${source.analysis_uuid}/results`);
      const rates = res.data.results?.peak_results ?? [];
      const { count } = applyMeasuredRates(parameterConfig, rateKey, source, rates, profiles);
      if (count === 0) {
        setError(`No rate in '${source.name}' belongs to a residue of this analysis`);
        return;
      }
      setParameterConfig(prev => applyMeasuredRates(prev, rateKey, source, rates, profiles).config);
      notify(`Starting values of ${name} for ${count} residue${count === 1 ? '' : 's'} taken from '${source.name}'`, 5000);
    } catch (e) {
      const detail = (e as { response?: { data?: { detail?: string } } }).response?.data?.detail;
      setError(detail || `Failed to load the rates of '${source.name}'`);
    } finally {
      setIsLoadingRates(false);
    }
  };

  const handleGenerate = async () => {
    if (selectedSpectrumIds.length === 0) {
      setError('Please select at least one CEST spectrum');
      return;
    }
    try {
      setIsGenerating(true);
      setError('');
      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/generate`, {
        ...setup.generateRequest,
        excluded_residues: parameterConfig.excludedResidues || [],
      });
      setGeneratedExperiments(res.data.experiments || []);
      // Reload the profiles (they carry each residue's fitted peak position) and auto-fill
      // CS_A from it where there is no pick and no user value.
      let seededCount = 0;
      try {
        const pr = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/profiles`);
        const nextProfiles: CestProfile[] = pr.data.profiles || [];
        if (nextProfiles.length > 0) {
          setProfiles(nextProfiles);
          const seed = (cfg: typeof parameterConfig) =>
            seedCsAFromPeakPositions(canonicalizeParameterConfig(cfg, nextProfiles), nextProfiles, picks);
          setParameterConfig(prev => seed(prev).config);
          const initPicks = initPicksFromPeaks(picks, nextProfiles, EMPTY_CEST_PICK);
          seededCount = initPicks.filled.length;
          if (seededCount) setPicks(initPicks.picks);
        }
      } catch { /* profiles load again when Pick CEST opens */ }
      setSuccessMsg(
        `Generated ${res.data.total_data_files} data files and ${res.data.experiments?.length || 0} experiment TOMLs` +
          (seededCount ? ` · CS_A picks initialised from the fitted peak position for ${seededCount} residue${seededCount === 1 ? '' : 's'}` : '')
      );
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (e: any) {
      setError(e.response?.data?.detail || 'Failed to generate CEST files');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRun = async () => {
    if (blockingErrors.length > 0) {
      setError(`Cannot run ChemEx: ${blockingErrors[0].message}`);
      return;
    }
    if (isSubmittingRunRef.current) return;
    if (status === 'COMPLETED' && !window.confirm(RERUN_CONFIRM_MESSAGE)) return;
    const previousStatus = status;
    try {
      isSubmittingRunRef.current = true;
      setIsRunning(true);
      setError('');
      setStatus('PENDING');
      setProgressInfo(null);
      setLogs(`[${new Date().toLocaleTimeString()}] Initiating ChemEx CEST fitting...\n`);
      onStatusChange?.('PENDING');
      setActiveTab('logs');

      const validationError = await preflightChemexValidation({
        projectUuid,
        analysisUuid: analysis.analysis_uuid,
        parameterToml: effectiveParameterToml,
        methodToml: methodEditor.effectiveMethodToml,
        model,
      });
      if (validationError) {
        setError(validationError);
        setIsRunning(false);
        setStatus(previousStatus);
        onStatusChange?.(previousStatus);
        return;
      }

      const runHash = currentConfigHash;
      const runTime = new Date().toLocaleString();
      setLastRunConfigHash(runHash);
      setLastRunTimestamp(runTime);

      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/run`,
        chemexPayload({ last_run_hash: runHash, last_run_timestamp: runTime })
      );

      const nextStatus = res.data?.status || 'PENDING';
      setStatus(nextStatus);
      setIsRunning(true);
      onStatusChange?.(nextStatus);
      onUpdate?.();
      loadSavedConfig();
      userRuns?.refreshRuns();
    } catch (e: any) {
      setError(e.response?.data?.detail || 'Failed to start ChemEx');
      setIsRunning(false);
      setStatus('FAILED');
      onStatusChange?.('FAILED');
      onUpdate?.();
    } finally {
      isSubmittingRunRef.current = false;
      fetchLogs();
    }
  };

  const handleContinueRun = async () => {
    try {
      setIsRunning(true);
      setError('');
      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/continue`);
      onUpdate?.();
      userRuns?.refreshRuns();
      if (res.data?.analysis_uuid) {
        navigate(`/projects/${projectUuid}/analysis/${res.data.analysis_uuid}`);
      }
    } catch (err: any) {
      setError(err.response?.data?.detail || "Failed to continue from this run.");
    } finally {
      setIsRunning(false);
    }
  };

  const handleRestore = async () => {
    if (!window.confirm("This will restore the last version of your results. Current results will become the new backup. Proceed?")) return;
    try {
      setIsRunning(true);
      setError('');
      await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/restore`);
      setSuccessMsg("Results restored successfully!");
      setStatus('COMPLETED');
      onStatusChange?.('COMPLETED');
      loadSavedConfig().then(loadProfilesQuietly);
      loadResults();
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/logs`);
      setLogs(res.data.logs || '');
      setTimeout(() => setSuccessMsg(''), 3000);
      userRuns?.refreshRuns();
    } catch (err: any) {
      setError(err.response?.data?.detail || "Restore failed");
    } finally {
      setIsRunning(false);
    }
  };

  const handleStop = async () => {
    if (isCancelling || status === 'CANCELLING') return;
    if (!window.confirm("Are you sure you want to stop the current fitting run? Any partial results will be lost.")) return;
    const before = status;
    const goOn = () => { // following the run, which shows how it ends
      setStatus(before);
      onStatusChange?.(before);
    };
    setIsCancelling(true);
    setStatus('CANCELLING');
    onStatusChange?.('CANCELLING');
    try {
      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/stop`);
      if (res.data?.status !== 'CANCELLED') {
        goOn();
        setSuccessMsg(res.data?.message || '');
        setTimeout(() => setSuccessMsg(''), 3000);
        return;
      }
      setSuccessMsg("Analysis cancelled successfully.");
      setStatus('CANCELLED');
      onStatusChange?.('CANCELLED');
      setIsRunning(false);
      setProgressInfo(null);
      setTimeout(() => setSuccessMsg(''), 3000);
      userRuns?.refreshRuns();
    } catch (err: any) {
      setError(err.response?.data?.detail || "Failed to stop analysis");
      goOn();
    } finally {
      setIsCancelling(false);
    }
  };

  const handlePreviewFile = async (path: string) => {
    if (!path) return;
    try {
      const fileName = path.split('/').pop() || 'file.toml';
      const matchingExp = generatedExperiments.find(
        e => e.path === path || e.filename === fileName
      );
      if (matchingExp && matchingExp.toml_content) {
        const upToDateToml = applyExclusionsToExperimentToml(
          matchingExp.toml_content,
          parameterConfig,
          profiles
        );
        setPreviewFile({
          name: fileName,
          content: upToDateToml,
        });
        return;
      }
      const res = await api.get(`/api/fs/read`, { params: { path } });
      const rawContent = res.data.content;
      const content = (fileName.endsWith('.toml') && rawContent.includes('[data.profiles]'))
        ? applyExclusionsToExperimentToml(rawContent, parameterConfig, profiles)
        : rawContent;
      setPreviewFile({
        name: fileName,
        content,
      });
    } catch (e: any) {
      const detail = e.response?.data?.detail;
      const msg = typeof detail === 'string' ? detail : 
                  Array.isArray(detail) ? detail.map((d: any) => d.msg || JSON.stringify(d)).join(', ') :
                  JSON.stringify(detail || e.message);
      setError(`Failed to read file: ${msg}`);
      console.error("Read error:", e);
    }
  };

  const EMPTY_PICK: CestPick = EMPTY_CEST_PICK;
  /** Set (or clear) one pick; returns its undo. Parameters re-sync from picks explicitly. */
  const applyPick = (residue: string, key: PickKey, x: number | null): (() => void) => {
    const before = picks[residue];
    setPicks(prev => {
      const updated: CestPick = { ...EMPTY_PICK, ...prev[residue], [key]: x };
      if (key === 'cs_a') delete updated.cs_a_auto; // picked, moved or confirmed by the user
      return { ...prev, [residue]: updated };
    });
    return () =>
      setPicks(prev => {
        const next = { ...prev };
        if (before) next[residue] = before;
        else delete next[residue];
        return next;
      });
  };

  /** Take the best grid point as the new starting values. */
  const handleApplyGrid = (coords: Record<string, number>) => {
    const { nextConfig, updatedCount } = applyGridCoordinatesToConfig(parameterConfig, coords, currentResultResidue || undefined);
    if (updatedCount === 0) return;
    setParameterConfig(nextConfig);
    notify(`Updated starting parameters with grid search minimum (${updatedCount} parameters updated).`, 5000);
  };

  const pickReview = useReviewCount(profiles, residueReview.pick_cest ?? EMPTY_REVIEW, parameterEditor.isExcluded, picks);
  const progress: ChemexProgress<'pick_cest'> = {
    experiments: { count: preparedCount(generatedExperiments, profiles), nucleus: nucleusInfo.nucleus },
    reviews: { pick_cest: pickReview },
    parameters: { ready: !!effectiveParameterToml, staleCount: staleParamCount },
    method: { stepCount: methodConfig.steps.length, errors: blockingErrors.map(e => e.message) },
    run: { status, isRunning, progress: progressInfo },
    results: resultsSummary(analysisResults),
  };
  const steps = useChemexSteps(progress, { pick_cest: 'Pick CEST' }, id => {
    setActiveTab(id);
    if (id === 'pick_cest' && profiles.length === 0) loadProfiles();
  });

  return (
    <div className="space-y-4">
      <ChemexRunBar
        analysis={analysis}
        projectUuid={projectUuid}
        status={status}
        isRunning={isRunning}
        isCancelling={isCancelling}
        progress={progressInfo}
        lastCommitted={lastCommitted}
        stale={{ count: staleParamCount, noun: 'pick', onClick: () => setActiveTab('parameters') }}
        isConfigChangedSinceRun={isConfigChangedSinceRun}
        lineage={lineageInfo}
        sourceRunExists={sourceRunStillExists}
        fitMode={{ value: fitMode, onChange: setFitMode }}
        overview={runOverview.overview}
        parameterConfig={parameterConfig}
        onApplyStartingValues={(next, message) => {
          setParameterConfig(next);
          notify(message, 5000);
        }}
        hasBackup={hasBackup}
        unsaved={unsaved}
        runBlocked={runBlockedReason(progress)}
        onBack={() => (onClose ? onClose() : navigate(`/projects/${projectUuid}`))}
        onReport={() => navigate(`/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/report`)}
        onSave={saveConfig}
        onRun={handleRun}
        onStop={handleStop}
        onContinueRun={handleContinueRun}
        onRestore={handleRestore}
      />

      <AnalysisCard error={error} onDismissError={() => setError('')} message={successMsg} steps={steps} active={activeTab}>
          {activeTab === 'experiments' && (
            <CestSetupTab
              measuredRates={{
                analyses: allAnalyses, config: parameterConfig, profiles,
                locked: ratesLocked, onSelect: handleInheritRates,
              }}
              cestSpectra={cestSpectra}
              model={model}
              setModel={setModel}
              generatedExperiments={generatedExperiments}
              profiles={profiles}
              isGenerating={isGenerating}
              setup={setup}
              handleGenerate={handleGenerate}
              handlePreviewFile={handlePreviewFile}
            />
          )}

          {!setupAnswered && ['pick_cest', 'parameters', 'methods'].includes(activeTab) && <LoadingSetup />}

          {setupAnswered && activeTab === 'pick_cest' && (
            <PickCestPanel
              profiles={profiles}
              picks={picks}
              onPick={applyPick}
              onInitFromPeaks={handleInitPicksFromPeaks}
              pickMode={pickMode}
              setPickMode={setPickMode}
              model={model}
              xiRatio={nucleusInfo.xiRatio}
              unitLabel={nucleusInfo.unitLabel}
              filterPlanes={filterPlanes}
              isExcluded={parameterEditor.isExcluded}
              toggleExclude={handleToggleExcludeResidue}
              review={residueReview.pick_cest ?? EMPTY_REVIEW}
              setReview={update => setResidueReview(prev => ({ ...prev, pick_cest: update(prev.pick_cest ?? EMPTY_REVIEW) }))}
              gapContext={gapContext}
              exportName={`${analysis.name}_pick_cest`}
              masks={cestMasks}
              onChangeModel={m => {
                setModel(m);
                notify(`Kinetic model set to ${m} (Experiments tab)`, 4000);
              }}
              setMasks={update => setCestMasks(update)}
              fittedShifts={fittedShiftsFromResults(analysisResults)}
              projectUuid={projectUuid}
              analysisUuid={analysis.analysis_uuid}
            />
          )}

          {setupAnswered && activeTab === 'parameters' && (
            <ParametersTab
              editor={parameterEditor}
              capabilities={cestPlugin.parameters}
              projectUuid={projectUuid}
              analysisUuid={analysis.analysis_uuid}
              targetAnalysis={{
                analysis_uuid: analysis.analysis_uuid,
                name: analysis.name,
                analysis_type: analysis.analysis_type,
                model,
                nucleus: nucleusInfo.nucleus,
                static_field: profiles[0]?.experiments[0]?.b0 || 600.0,
                temperature: 298.15,
              }}
              picks={picks as any}
              profiles={profiles}
              residueLabels={analysisResults?.residue_mapping}
              methodConfig={methodConfig}
              activeStepIdx={methodEditor.activeStepIdx}
              resolvedSteps={methodEditor.resolvedRoles.report?.steps}
              runStateKey={String(status)}
              selectedModule={selectedModule}
              catalogGlobals={catalogGlobals}
              onNavigateToMethods={() => setActiveTab('methods')}
              onApplyInherited={(params, method, newPicks) => {
                parameterEditor.replaceConfig(params);
                if (method) methodEditor.setMethodConfig(method);
                if (newPicks) setPicks(newPicks as any);
              }}
              notify={notify}
            />
          )}

          {setupAnswered && activeTab === 'methods' && (
            <MethodsTab
              editor={methodEditor}
              analysisUuid={analysis.analysis_uuid}
              residueItems={residueItems}
              startingValues={parameterEditor.startingValues}
              startingProvenance={startingProvenance(parameterConfig, cestPlugin.dataPrepTabLabel ?? 'pick')}
              committedByStep={committedByStep}
              resultsSteps={analysisResults?.steps}
              profiles={profiles}
              picks={picks}
              onNavigateToParameters={() => setActiveTab('parameters')}
              notify={notify}
              readOnly={runLocked}
            />
          )}

          {activeTab === 'logs' && (
            <RunLogPanel
              analysis={analysis}
              status={status}
              isRunning={isRunning}
              logs={logs}
              progressInfo={progressInfo}
              logRef={logRef}
            />
          )}

          {activeTab === 'results' && (analysisResults ? (
            <CestResultsTab
              analysis={analysis}
              projectUuid={projectUuid}
              status={status}
              results={analysisResults}
              selectedStep={selectedStep}
              onSelectStep={handleStepSelect}
              selectedResidue={currentResultResidue}
              onSelectResidue={setCurrentResultResidue}
              fieldColors={fieldColors}
              setFieldColors={setFieldColors}
              view={view}
              excludedResidues={parameterConfig.excludedResidues}
              onApplyGrid={handleApplyGrid}
              picks={picks}
              parameterConfig={parameterConfig}
              nucleusInfo={nucleusInfo}
            />
          ) : <NoResults runLabel="Run ChemEx" isLoading={isCompleted(status) && !resultsAnswered} />)}
      </AnalysisCard>

      {/* ── File Preview Modal ── */}
      {previewFile && (
        <ExperimentPreview previewFile={previewFile} setPreviewFile={setPreviewFile} />
      )}

    </div>
  );
};

export default CestAnalysisManager;
