import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronLeft, ChevronRight, Workflow } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useOptionalUserRuns } from '../context/RunsContext';
import { useAnalysisIcons } from '../hooks/useAnalysisIcons';
import { useCestSetup } from '../hooks/useCestSetup';
import { useMethodEditor } from '../hooks/useMethodEditor';
import { useParameterEditor } from '../hooks/useParameterEditor';
import { useProjectSettings } from '../hooks/useProjectSettings';
import { useResultsView } from '../hooks/useResultsView';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { fittedShiftsFromResults, initPicksFromPeaks } from '../lib/cestPicking';
import type { ChemexResults } from '../lib/chemexResults';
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
  canonicalizeParameterConfig,
  isResidueExcluded,
  seedCsAFromPeakPositions,
  startingProvenance,
} from '../lib/parameterConfig';
import { applyExclusionsToExperimentToml } from '../lib/parameterToml';
import { EMPTY_REVIEW, normalizeReviewBook, type ReviewBook } from '../lib/residueReview';
import { minorPickFlag } from '../lib/residueSelection';
import type { RunProgress } from '../lib/runProgress';
import { cestPlugin } from '../plugins/cestPlugin';
import api from '../services/api';
import { type AnalysisSidebarTab, AnalysisSidebarTabs } from './AnalysisSidebarTabs';
import { PLOT_COLORS } from './Plot';
import { CestResultsTab } from './cest/CestResultsTab';
import { CestRunBar } from './cest/CestRunBar';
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
import { RunLogPanel } from './chemex/RunLogPanel';
import { MethodsTab } from './methods/MethodsTab';
import type { ResidueItem } from './methods/ResidueSelector';
import { ParametersTab } from './parameters/ParametersTab';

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
  onStatusChange, onUpdate, onDelete: _onDelete, onClose: _onClose,
}) => {
  const navigate = useNavigate();
  const userRuns = useOptionalUserRuns();
  const { nmrSpectraIcon, atomSpinIcon, peakFittingIcon, fitParametersIcon, terminalLogsIcon } = useAnalysisIcons();

  const cestSpectra = useMemo(
    () => _availableSpectra.filter(s => (s.experiment_type || '').toUpperCase().includes('CEST') && s.is_fitted),
    [_availableSpectra]
  );

  type TabKey = 'experiments' | 'pick_cest' | 'parameters' | 'methods' | 'logs' | 'results';
  const [activeTab, setActiveTab] = useState<TabKey>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab')) return params.get('tab') as TabKey;
    if (analysis.status === 'COMPLETED' || analysis.status === 'COMPLETED_WITH_ERRORS' || params.get('step')) return 'results';
    return 'experiments';
  });
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => localStorage.getItem('resoFlow_sidebar_collapsed') === 'true');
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
  const [currentProfileIdx, setCurrentProfileIdx] = useState(0);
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
  const committedByStep = useMemo(() => committedGlobalsByStep(analysisResults), [analysisResults]);
  const lastCommitted = useMemo(() => lastCommittedStep(analysisResults), [analysisResults]);
  const [selectedStep, setSelectedStep] = useState<string>('');
  const [currentResultResidue, setCurrentResultResidue] = useState<string>('');
  const [fieldColors, setFieldColors] = useState<Record<string, string>>({});
  const view = useResultsView();

  // ── Logs State ──
  const [logs, setLogs] = useState('');
  const [copyFeedback, setCopyFeedback] = useState(false);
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
        if (incomingStatus === 'COMPLETED' || incomingStatus === 'COMPLETED_WITH_ERRORS') {
          loadResults();
        }
      }
    } catch { /* ignore */ }
  };

  // ── Load saved config and logs on mount ──
  useEffect(() => {
    loadSavedConfig();
    loadProfilesQuietly();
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
    const interval = setInterval(fetchLogs, 3000);
    return () => clearInterval(interval);
  }, [status]);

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
  };

  useEffect(() => {
    if (analysisResults?.residues) {
      const uniqueLabels = new Set<string>();
      Object.values(analysisResults.residues).forEach(res => {
        res.experiments?.forEach(exp => uniqueLabels.add(exp.b1_label));
      });
      
      const newColors: Record<string, string> = { ...fieldColors };
      const colorPalette = [PLOT_COLORS.primary, '#9333ea', '#0ea5e9', '#f43f5e', '#10b981', '#f59e0b', '#64748b'];
      
      let updated = false;
      Array.from(uniqueLabels).forEach((label, idx) => {
        if (!newColors[label]) {
          newColors[label] = colorPalette[idx % colorPalette.length];
          updated = true;
        }
      });
      if (updated) setFieldColors(newColors);
    }
  }, [analysisResults]);

  const loadResults = async () => {
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/results`);
      const results = res.data.results as ChemexResults;
      setAnalysisResults(results);

      // Determine initial step (§3.13: default to last step)
      const urlStep = new URLSearchParams(window.location.search).get('step');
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
      loadProfilesQuietly();
    } catch { /* likely no results yet */ } finally {
      // Done
    }
  };

  const handleStepSelect = (stepName: string) => {
    setSelectedStep(stepName);
    const url = new URL(window.location.href);
    if (stepName) {
      url.searchParams.set('step', stepName);
    } else {
      url.searchParams.delete('step');
    }
    window.history.replaceState(null, '', url.toString());

    const targetStepObj = analysisResults?.steps?.[stepName];
    const effectiveRes = targetStepObj?.residues || analysisResults?.residues;
    if (effectiveRes && Object.keys(effectiveRes).length > 0) {
      if (!currentResultResidue || !effectiveRes[currentResultResidue]) {
        setCurrentResultResidue(Object.keys(effectiveRes)[0]);
      }
    }
  };

  useEffect(() => {
    if (status === 'COMPLETED' || status === 'FAILED' || status === 'CANCELLED') {
      loadResults();
    }
  }, [status]);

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
      setCurrentProfileIdx(0);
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
      loadSavedConfig();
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

  const selectProfileResidue = React.useCallback(
    (id: string) => {
      const i = profiles.findIndex(p => p.residue === id);
      if (i >= 0) setCurrentProfileIdx(i);
    },
    [profiles]
  );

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


  const currentProfile = profiles[currentProfileIdx];

  const sidebarTabs: AnalysisSidebarTab<TabKey>[] = [
    { id: 'experiments', label: 'Experiments', icon: <img src={nmrSpectraIcon} className="w-7 h-7 min-w-[28px] aspect-square object-cover rounded-lg flex-shrink-0 shadow-sm border border-slate-200 dark:border-slate-700" alt="" /> },
    {
      id: 'pick_cest',
      label: 'Pick CEST',
      icon: <img src={atomSpinIcon} className="w-7 h-7 min-w-[28px] aspect-square object-cover rounded-lg flex-shrink-0 shadow-sm border border-slate-200 dark:border-slate-700" alt="" />,
      onClick: () => {
        setActiveTab('pick_cest');
        if (profiles.length === 0) loadProfiles();
      },
    },
    { id: 'parameters', label: 'Parameters', icon: <img src={fitParametersIcon} className="w-7 h-7 min-w-[28px] aspect-square object-cover rounded-lg flex-shrink-0 shadow-sm border border-slate-200 dark:border-slate-700" alt="" /> },
    { id: 'methods', label: 'Methods', icon: <Workflow className="w-7 h-7 min-w-[28px] aspect-square flex-shrink-0 text-blue-700 dark:text-indigo-500" /> },
    { id: 'logs', label: 'Logs', icon: <img src={terminalLogsIcon} className="w-7 h-7 min-w-[28px] aspect-square object-cover rounded-lg flex-shrink-0 shadow-sm border border-slate-200 dark:border-slate-700" alt="" /> },
    ...((status === 'COMPLETED' || status === 'FAILED' || status === 'CANCELLED' || analysisResults)
      ? [{ id: 'results' as const, label: 'Results', icon: <img src={peakFittingIcon} className="w-7 h-7 min-w-[28px] aspect-square object-cover rounded-lg flex-shrink-0 shadow-sm border border-slate-200 dark:border-slate-700" alt="" /> }]
      : []),
  ];

  return (
    <div className="space-y-4">
      <CestRunBar
        analysis={analysis}
        projectUuid={projectUuid}
        setActiveTab={setActiveTab}
        status={status}
        isRunning={isRunning}
        isCancelling={isCancelling}
        hasBackup={hasBackup}
        fitMode={fitMode}
        setFitMode={setFitMode}
        notify={notify}
        parameterConfig={parameterConfig}
        setParameterConfig={setParameterConfig}
        blockingErrors={blockingErrors}
        runOverview={runOverview}
        lastCommitted={lastCommitted}
        progressInfo={progressInfo}
        effectiveParameterToml={effectiveParameterToml}
        staleParamCount={staleParamCount}
        isConfigChangedSinceRun={isConfigChangedSinceRun}
        lineageInfo={lineageInfo}
        sourceRunStillExists={sourceRunStillExists}
        unsaved={unsaved}
        saveConfig={saveConfig}
        handleRun={handleRun}
        handleContinueRun={handleContinueRun}
        handleRestore={handleRestore}
        handleStop={handleStop}
      />

      {error && <div className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg text-red-700 dark:text-red-500 text-sm flex items-start gap-2 whitespace-pre-line"><AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /> <div>{error}</div></div>}
      {successMsg && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 dark:text-emerald-700 text-sm flex items-center gap-2"><Check className="w-4 h-4" /> {successMsg}</div>}

      <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm flex flex-col md:flex-row min-h-[600px]">
        {/* Sidebar */}
        <div className={`${isSidebarCollapsed ? 'w-full md:w-20' : 'w-full md:w-64'} flex-shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/10 p-4 flex flex-row md:flex-col gap-2 overflow-x-auto md:overflow-x-visible transition-all duration-300`}>
          <AnalysisSidebarTabs
            activeTab={activeTab}
            collapsed={isSidebarCollapsed}
            tabs={sidebarTabs}
            onSelect={(tab) => setActiveTab(tab)}
          />

          <div className="hidden md:flex flex-grow flex-col justify-end mt-4">
            <button
              onClick={() => {
                const newVal = !isSidebarCollapsed;
                setIsSidebarCollapsed(newVal);
                localStorage.setItem('resoFlow_sidebar_collapsed', String(newVal));
              }}
              className={`flex items-center px-4 py-3 text-sm font-medium text-slate-900 hover:text-slate-800 dark:text-slate-200 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-850 rounded-xl transition-all gap-3 ${isSidebarCollapsed ? 'justify-center' : 'justify-start'}`}
              title={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            >
              {isSidebarCollapsed ? <ChevronRight className="w-4 h-4 flex-shrink-0" /> : <ChevronLeft className="w-4 h-4 flex-shrink-0" />}
              <span className={isSidebarCollapsed ? 'hidden' : 'inline'}>Collapse Menu</span>
            </button>
          </div>
        </div>

        <div className="flex-1 p-6 overflow-x-hidden">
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
              isGenerating={isGenerating}
              setup={setup}
              handleGenerate={handleGenerate}
              handlePreviewFile={handlePreviewFile}
            />
          )}

          {activeTab === 'pick_cest' && (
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
              onSelectResidue={selectProfileResidue}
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

          {activeTab === 'parameters' && (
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

          {activeTab === 'methods' && (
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
              copyFeedback={copyFeedback}
              setCopyFeedback={setCopyFeedback}
              progressInfo={progressInfo}
              logRef={logRef}
            />
          )}

          {activeTab === 'results' && analysisResults && (
            <CestResultsTab
              analysis={analysis}
              projectUuid={projectUuid}
              status={status}
              setSuccessMsg={setSuccessMsg}
              picks={picks}
              parameterConfig={parameterConfig}
              setParameterConfig={setParameterConfig}
              analysisResults={analysisResults}
              selectedStep={selectedStep}
              selectedResidue={currentResultResidue}
              onSelectResidue={setCurrentResultResidue}
              fieldColors={fieldColors}
              setFieldColors={setFieldColors}
              view={view}
              nucleusInfo={nucleusInfo}
              onSelectStep={handleStepSelect}
              currentProfile={currentProfile}
            />
          )}
        </div>
      </div>

      {/* ── File Preview Modal ── */}
      {previewFile && (
        <ExperimentPreview previewFile={previewFile} setPreviewFile={setPreviewFile} />
      )}

    </div>
  );
};

export default CestAnalysisManager;
