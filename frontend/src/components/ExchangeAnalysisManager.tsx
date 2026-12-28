import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CestProfileIcon, CpmgDispersionIcon, IconTile } from './icons';
import { useOptionalUserRuns } from '../context/RunsContext';
import { useChemexSteps } from '../hooks/useChemexSteps';
import { useExchangeSetup } from '../hooks/useExchangeSetup';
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
import { fitCurvesFromResults } from '../lib/cpmgInspection';
import { getNucleusInfoForModule } from '../lib/experimentPlugin';
import {
  applyGridCoordinatesToConfig,
  canonicalizeParameterConfig,
  computePickHash,
  isResidueExcluded,
  MINOR_STATES,
  type ProfileRef,
  seedCsAFromPeakPositions,
  sortSpinKeys,
  startingProvenance,
  withValue,
} from '../lib/parameterConfig';
import {
  EMPTY_REVIEW,
  normalizeReviewBook,
  type ReviewBook,
  type ReviewPage,
  type ReviewState,
} from '../lib/residueReview';
import { METHOD_STEP_PARAM, readLinkChoice, writeLinkParam } from '../lib/pageLink';
import { minorPickFlag } from '../lib/residueSelection';
import type { RunProgress } from '../lib/runProgress';
import { exchangePlugin } from '../plugins/exchangePlugin';
import api from '../services/api';
import { type CestMasks, PickCestPanel, type PickKey } from './cest/PickCestPanel';
import { type CestPick, type CestProfile, EMPTY_CEST_PICK } from './cest/types';
import { AnalysisCard } from './analysis/AnalysisCard';
import { ChemexRunBar } from './chemex/ChemexRunBar';
import { LoadingSetup, NoResults } from './analysis/ResultsNotices';
import { RunLogPanel } from './analysis/RunLogPanel';
import { CpmgDispersionTab, type CpmgProfileItem, type RexSeedRecord } from './cpmg/CpmgDispersionTab';
import { ExchangeExperimentPreview } from './exchange/ExchangeExperimentPreview';
import { ExchangeResultsTab } from './exchange/ExchangeResultsTab';
import { ExchangeSetupTab } from './exchange/ExchangeSetupTab';
import type { ExchangeAnalysis, ExchangeSpectrum, ExchangeTab } from './exchange/types';
import { MethodsTab } from './methods/MethodsTab';
import type { ResidueItem } from './methods/ResidueSelector';
import { ParametersTab } from './parameters/ParametersTab';
import { usePolling } from '../hooks/usePolling';

export interface ExchangeAnalysisManagerProps {
  analysis: ExchangeAnalysis;
  projectUuid: string;
  availableSpectra?: ExchangeSpectrum[];
  spectra?: ExchangeSpectrum[];
  allAnalyses?: ExchangeAnalysis[];
  onStatusChange?: (status: string) => void;
  onUpdate?: () => void;
  onDelete?: () => void;
  onClose?: () => void;
}

export const ExchangeAnalysisManager: React.FC<ExchangeAnalysisManagerProps> = ({
  analysis,
  projectUuid,
  availableSpectra = [],
  spectra = [],
  allAnalyses: _allAnalyses = [],
  onStatusChange,
  onUpdate,
  onDelete: _onDelete,
  onClose,
}) => {
  const userRuns = useOptionalUserRuns();
  const navigate = useNavigate();

  const [error, setError] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [status, setStatus] = useState<string>(analysis.status);

  useEffect(() => {
    setStatus(analysis.status);
  }, [analysis.status]);

  const allSpectra = useMemo(() => {
    const list = availableSpectra.length > 0 ? availableSpectra : spectra;
    return list;
  }, [availableSpectra, spectra]);

  // Tab State
  const [activeTab, setActiveTab] = useStepInLink<ExchangeTab>(
    ['experiments', 'pick_cest', 'dispersion', 'parameters', 'methods', 'logs', 'results'],
    isRunActive(analysis.status) ? 'logs' : analysis.status === 'COMPLETED' ? 'results' : 'experiments',
  );

  // Experiment Setup State
  const setup = useExchangeSetup();
  const { selectedSpectrumIds, cestModuleName, filterPlanes } = setup;
  const [model, setModel] = useState<string>('2st');

  // Generation & Data
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedExperiments, setGeneratedExperiments] = useState<any[]>([]);
  const [previewFilePath, setPreviewFilePath] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string>('');

  // Profiles
  const [cestProfiles, setCestProfiles] = useState<CestProfile[]>([]);
  const [cpmgProfiles, setCpmgProfiles] = useState<CpmgProfileItem[]>([]);
  const [currentCpmgProfileIdx, setCurrentCpmgProfileIdx] = useState<number>(0);
  const [picks, setPicks] = useState<Record<string, CestPick>>({});
  const [pickMode, setPickMode] = useState<PickKey>('cs_a');
  const [residueReview, setResidueReview] = useState<ReviewBook>({});
  const [cestMasks, setCestMasks] = useState<CestMasks>({});
  const [rexSeed, setRexSeed] = useState<RexSeedRecord | null>(null);
  const setReviewFor = (page: ReviewPage, update: (prev: ReviewState) => ReviewState) =>
    setResidueReview(prev => ({ ...prev, [page]: update(prev[page] ?? EMPTY_REVIEW) }));

  const [residueMapping, setResidueMapping] = useState<Record<string, string>>({});

  // Run & Logs State
  const [logs, setLogs] = useState<string>('');
  const [isFitting, setIsFitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);

  // Results State
  const [analysisResults, setAnalysisResults] = useState<ChemexResults | null>(null);
  const [resultsAnswered, setResultsAnswered] = useState(false);
  const [setupAnswered, setSetupAnswered] = useState(false);
  const committedByStep = useMemo(() => committedGlobalsByStep(analysisResults), [analysisResults]);
  const lastCommitted = useMemo(() => lastCommittedStep(analysisResults), [analysisResults]);
  const [progressInfo, setProgressInfo] = useState<RunProgress | null>(null);
  const [selectedResidue, setSelectedResidue] = useState<string>('');
  const [selectedStep, setSelectedStep] = useState<string>('');
  const { fieldColors, setFieldColors } = useFieldColors(analysisResults?.residues);
  const view = useResultsView();

  const nucleusInfo = getNucleusInfoForModule(cestModuleName || 'cest_15n');
  const { sequence, settings: projectSettings } = useProjectSettings(projectUuid);
  const gapContext = useMemo(() => ({ sequence, offset: projectSettings.sequence_offset }), [sequence, projectSettings.sequence_offset]);

  // Filtered spectra by experiment type
  const cestSpectra = useMemo(
    () => allSpectra.filter(s => (s.experiment_type || '').toUpperCase().includes('CEST') && (s.is_fitted ?? true)),
    [allSpectra]
  );
  const cpmgSpectra = useMemo(
    () => allSpectra.filter(s => (s.experiment_type || '').toUpperCase().includes('CPMG') && (s.is_fitted ?? true)),
    [allSpectra]
  );

  // Combined profiles for both CEST and CPMG
  const combinedProfiles = useMemo<CestProfile[]>(() => {
    const map = new Map<string, CestProfile>();
    for (const p of cestProfiles) {
      map.set(p.residue, p);
    }
    for (const cp of cpmgProfiles) {
      if (!map.has(cp.residue)) {
        map.set(cp.residue, {
          residue: cp.residue,
          full_residue: cp.full_residue || cp.residue,
          experiments: [],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const numA = parseInt(a.residue.replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b.residue.replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });
  }, [cestProfiles, cpmgProfiles]);

  const notify = (msg: string, ms = 3000) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), ms);
  };

  /** Profiles shown in the Parameters table: CEST profile, else the CPMG dispersion. */
  const tableProfiles = useMemo<ProfileRef[]>(() => {
    const cestKeys = new Set(cestProfiles.map(p => p.residue));
    return [...cestProfiles, ...cpmgProfiles.filter(p => !cestKeys.has(p.residue))];
  }, [cestProfiles, cpmgProfiles]);

  // ── Parameters & Methods (shared ChemEx editors) ──
  const parameterEditor = useParameterEditor({
    createDefault: exchangePlugin.parameters.createDefaultParameters,
    codec: exchangePlugin.parameters.codec,
    profiles: combinedProfiles,
    picks: picks as any,
  });
  const { parameterConfig, setParameterConfig } = parameterEditor;

  const residueItems: ResidueItem[] = useMemo(() => {
    const withData = new Set([...cestProfiles.map(p => p.residue), ...cpmgProfiles.map(p => p.residue)]);
    const keys = sortSpinKeys(Array.from(new Set([...Object.keys(parameterConfig.residues || {}), ...withData])));
    return keys
      .filter(k => !isResidueExcluded(parameterConfig, k, combinedProfiles))
      .map(k => ({
        id: k,
        number: parseInt(k.replace(/\D/g, ''), 10) || 0,
        label: residueMapping[k] || k,
        hasData: withData.has(k),
        hasMinorPick: minorPickFlag(picks, k),
      }));
  }, [parameterConfig, cestProfiles, cpmgProfiles, combinedProfiles, residueMapping, picks]);

  const runLocked = isRunActive(status, isFitting);
  const methodEditor = useMethodEditor({
    onCatalog: parameterEditor.setCatalog,
    projectUuid,
    analysisUuid: analysis.analysis_uuid,
    family: exchangePlugin.endpointFamily,
    model,
    residueItems,
    isResidueExcluded: parameterEditor.isExcluded,
    exclusionKey: parameterConfig.excludedResidues,
    inputsKey: experimentsFingerprint(generatedExperiments),
    locked: runLocked,
    parameterToml: parameterEditor.effectiveParameterToml,
    notify,
  });
  const { methodConfig } = methodEditor;
  const effectiveParameterToml = parameterEditor.effectiveParameterToml;
  const effectiveMethodToml = methodEditor.effectiveMethodToml;
  const staleParamCount = parameterEditor.staleResidues.length;

  const [lastRunConfigHash, setLastRunConfigHash] = useState('');
  const [lastRunTimestamp, setLastRunTimestamp] = useState('');
  const currentConfigHash = chemexConfigHash({
    parameterToml: effectiveParameterToml,
    methodToml: effectiveMethodToml,
    model,
    fitMode: 'global',
  });
  const isConfigChangedSinceRun = status === 'COMPLETED' && !!lastRunConfigHash && currentConfigHash !== lastRunConfigHash;
  const lineageInfo = useMemo(() => findLineage(parameterConfig), [parameterConfig]);
  const sourceRunStillExists = !!lineageInfo && (_allAnalyses || []).some((a: any) => a.analysis_uuid === lineageInfo.sourceRunId);
  const catalogGlobals = useMemo(
    () => methodEditor.availableParamsMeta.filter(p => p.scope === 'global').map(p => p.name),
    [methodEditor.availableParamsMeta]
  );

  /** Parameters/Methods payload shared by save and run (same keys on every ChemEx page). */
  const chemexPayload = (overrides: { last_run_hash?: string; last_run_timestamp?: string } = {}) => ({
    parameter_toml: effectiveParameterToml,
    parameter_config: parameterEditor.parameterConfigForSave,
    method_toml: effectiveMethodToml,
    method_config: methodEditor.methodConfigForSave,
    model,
    last_run_hash: overrides.last_run_hash ?? lastRunConfigHash,
    last_run_timestamp: overrides.last_run_timestamp ?? lastRunTimestamp,
  });

  // Load existing config and results on mount
  useEffect(() => {
    loadExchangeConfig();
    // A link can open these two; a click on their step loads them otherwise.
    if (analysis.status === 'COMPLETED' || activeTab === 'results') loadResults();
    if (activeTab === 'logs') fetchLogs();
  }, [analysis.analysis_uuid]);

  // Follow the run until it has ended
  useEffect(() => {
    if (isRunActive(status)) fetchLogs();
  }, [status, analysis.analysis_uuid]);

  // Auto-scroll logs
  useEffect(() => {
    if (activeTab === 'logs' && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logs, activeTab]);

  const loadExchangeConfig = async () => {
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/exchange/config`);
      const cfg = res.data;
      if (!cfg || Object.keys(cfg).length === 0) return;

      setup.restore(cfg);
      if (cfg.model) setModel(cfg.model);
      if (cfg.generatedExperiments) setGeneratedExperiments(cfg.generatedExperiments);
      if (cfg.cest_profiles) setCestProfiles(cfg.cest_profiles);
      if (cfg.cpmg_profiles) setCpmgProfiles(cfg.cpmg_profiles);
      if (cfg.residue_mapping) setResidueMapping(cfg.residue_mapping);
      if (cfg.picks) setPicks(cfg.picks);
      if (cfg.residue_review) setResidueReview(normalizeReviewBook(cfg.residue_review));
      if (cfg.cest_masks) setCestMasks(cfg.cest_masks);
      if (cfg.rex_seed) setRexSeed(cfg.rex_seed);

      if (cfg.last_run_hash) setLastRunConfigHash(cfg.last_run_hash);
      if (cfg.last_run_timestamp) setLastRunTimestamp(cfg.last_run_timestamp);
      const savedCombined: ProfileRef[] = [...(cfg.cest_profiles || []), ...(cfg.cpmg_profiles || [])];
      parameterEditor.restore(cfg, savedCombined);
      methodEditor.restore(cfg);
    } catch (e: any) {
      setError(e.response?.data?.detail || 'Failed to load the saved configuration');
    } finally {
      // Also when nothing was saved yet (early return above): the loaded state is the baseline.
      markClean();
      setSetupAnswered(true);
    }
  };

  const loadResults = async () => {
    setResultsAnswered(false);
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/results`);
      if (res.data && res.data.results) {
        const payload = res.data.results;
        setAnalysisResults(payload);
        const linkedStep = readLinkChoice(METHOD_STEP_PARAM, payload.step_order ?? []);
        const effectiveStep = selectedStep || linkedStep || payload.primary_step || (payload.step_order ? payload.step_order[payload.step_order.length - 1] : '') || '';
        if (!selectedStep && effectiveStep) {
          setSelectedStep(effectiveStep);
        }
        const effectiveRes = (effectiveStep && payload.steps?.[effectiveStep]?.residues) || payload.residues || {};
        const resList = Object.keys(effectiveRes);
        if (resList.length > 0 && (!selectedResidue || !effectiveRes[selectedResidue])) {
          setSelectedResidue(resList[0]);
        }
      }
    } catch (e) {
      console.error("Failed to load exchange analysis results:", e);
    } finally {
      setResultsAnswered(true);
    }
  };

  const handleStepSelect = (stepName: string) => {
    setSelectedStep(stepName);
    writeLinkParam(METHOD_STEP_PARAM, stepName);
    const targetStepObj = analysisResults?.steps?.[stepName];
    const effectiveRes = targetStepObj?.residues || analysisResults?.residues;
    if (effectiveRes && Object.keys(effectiveRes).length > 0) {
      if (!selectedResidue || !effectiveRes[selectedResidue]) {
        setSelectedResidue(Object.keys(effectiveRes)[0]);
      }
    }
  };

  const fetchLogs = async () => {
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/exchange/logs`);
      setLogs(res.data.logs || '');
      const incoming = res.data.status;
      const terminal = ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'CANCELLED'].includes(incoming);
      setProgressInfo(res.data.progress && !terminal ? res.data.progress : null);
      if (incoming && incoming !== status) {
        setStatus(incoming);
        onStatusChange?.(incoming);
        onUpdate?.();
        if (incoming === 'COMPLETED' || incoming === 'COMPLETED_WITH_ERRORS') loadResults();
      }
    } catch (error) {
      console.error('Error fetching logs', error);
    }
  };
  usePolling(fetchLogs, 2000, isRunActive(status));

  // Generate Data Files
  const handleGenerate = async () => {
    if (selectedSpectrumIds.length === 0) return;
    setIsGenerating(true);
    try {
      const payload = {
        ...setup.config,
        model,
        picks: picks,
        excluded_residues: parameterConfig.excludedResidues || [],
      };

      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/exchange/generate`, payload);
      const data = res.data;

      setGeneratedExperiments(data.experiments || []);
      const newCest = data.cest_profiles || [];
      const newCpmg = data.cpmg_profiles || [];
      setCestProfiles(newCest);
      setCpmgProfiles(newCpmg);
      if (data.residue_mapping) setResidueMapping(data.residue_mapping);
      if (data.picks) setPicks(data.picks);

      // Build next combined profiles
      const map = new Map<string, CestProfile>();
      for (const p of newCest) map.set(p.residue, p);
      for (const cp of newCpmg) {
        if (!map.has(cp.residue)) {
          map.set(cp.residue, {
            residue: cp.residue,
            full_residue: cp.full_residue || cp.residue,
            experiments: [],
          });
        }
      }
      const nextCombined = Array.from(map.values());
      // Auto-fill CS_A from the fitted peak positions (never over picks or user values). The
      // parameters on the page stay: the server only has the saved ones, without unsaved edits.
      const basePicks: Record<string, CestPick> = data.picks || picks;
      setParameterConfig(prev =>
        seedCsAFromPeakPositions(canonicalizeParameterConfig(prev, nextCombined), newCest, basePicks).config
      );
      const initPicks = initPicksFromPeaks(basePicks, newCest, EMPTY_CEST_PICK);
      if (initPicks.filled.length) setPicks(initPicks.picks);

      onUpdate?.();
      setSuccessMsg(
        "Exchange experiment files generated successfully!" +
          (initPicks.filled.length ? ` CS_A picks initialised from the fitted peak position for ${initPicks.filled.length} residue${initPicks.filled.length === 1 ? '' : 's'}.` : '')
      );
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      console.error("Generate failed:", err);
      const detail = err.response?.data?.detail || err.message || "Failed to generate experiments";
      setError(`Generation failed: ${detail}`);
      setTimeout(() => setError(''), 5000);
    } finally {
      setIsGenerating(false);
    }
  };

  // Save Configuration
  const savePayload = {
    ...setup.config,
    picks,
    residue_review: residueReview,
    cest_masks: cestMasks,
    rex_seed: rexSeed,
    ...chemexPayload(),
    excluded_residues: parameterConfig.excludedResidues || [],
  };
  const { dirty: unsaved, markClean } = useUnsavedChanges(savePayload);

  const saveConfig = async () => {
    try {
      await api.put(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/exchange/config`, savePayload);
      markClean();
      setSuccessMsg('Configuration saved successfully');
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      console.error('Failed to save configuration:', err);
      setError(err.response?.data?.detail || err.message || 'Failed to save configuration');
      setTimeout(() => setError(''), 5000);
    }
  };

  // Run / Start Fit
  const handleStartFit = async () => {
    if (methodEditor.blockingErrors.length > 0) {
      setError(`Cannot run ChemEx: ${methodEditor.blockingErrors[0].message}`);
      return;
    }
    if (status === 'COMPLETED' && !window.confirm(RERUN_CONFIRM_MESSAGE)) return;
    setIsFitting(true);
    try {
      const validationError = await preflightChemexValidation({
        projectUuid,
        analysisUuid: analysis.analysis_uuid,
        parameterToml: effectiveParameterToml,
        methodToml: effectiveMethodToml,
        model,
      });
      if (validationError) {
        setError(validationError);
        return;
      }

      const runHash = currentConfigHash;
      const runTime = new Date().toLocaleString();
      setLastRunConfigHash(runHash);
      setLastRunTimestamp(runTime);

      await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/exchange/run`, {
        spectrum_ids: selectedSpectrumIds,
        ...chemexPayload({ last_run_hash: runHash, last_run_timestamp: runTime }),
      });

      setStatus('PENDING');
      setActiveTab('logs');
      onStatusChange?.('PENDING');
      onUpdate?.();
      userRuns?.refreshRuns();
    } catch (err: any) {
      console.error("Start fit error:", err);
      const detail = err.response?.data?.detail || err.message || "Failed to start fit";
      setError(`Start fit failed: ${detail}`);
      setTimeout(() => setError(''), 5000);
    } finally {
      setIsFitting(false);
    }
  };

  // Cancel Fit
  const handleCancelFit = async () => {
    setIsCancelling(true);
    try {
      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/exchange/cancel`);
      if (res.data?.status === 'CANCELLED') {
        setStatus('CANCELLED');
        setProgressInfo(null);
        onStatusChange?.('CANCELLED');
      } else if (res.data?.message) { // go on following the run, which shows how it ends
        notify(res.data.message);
      }
      onUpdate?.();
      userRuns?.refreshRuns();
    } catch (err: any) {
      console.error("Cancel failed:", err);
      setError("Failed to cancel fit");
      setTimeout(() => setError(''), 5000);
    } finally {
      setIsCancelling(false);
    }
  };

  const handleContinueRun = async () => {
    try {
      setIsFitting(true);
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
      setIsFitting(false);
    }
  };

  // Restore Backup
  const handleRestoreBackup = async () => {
    if (!confirm("This will restore the last version of your results. Current results will become the new backup. Proceed?")) return;
    setIsRestoring(true);
    try {
      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/exchange/restore`);
      setLastRunConfigHash(res.data?.last_run_hash || '');
      setLastRunTimestamp(res.data?.last_run_timestamp || '');
      if (!unsaved) markClean(); // the server has already saved the new run record
      setStatus('COMPLETED');
      onStatusChange?.('COMPLETED');
      await loadResults();
      onUpdate?.();
      setSuccessMsg("Restored previous run successfully!");
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      console.error("Restore failed:", err);
      setError("Failed to restore backup");
      setTimeout(() => setError(''), 5000);
    } finally {
      setIsRestoring(false);
    }
  };

  // Pick CEST handlers
  /** Set (or clear) one pick and mirror it into the parameter config; returns its undo. */
  const applyPick = (res: string, key: PickKey, x: number | null): (() => void) => {
    const prevPick = picks[res];
    const prevParams = parameterConfig.residues[res];
    const empty = { cs_a: null, cs_b: null, cs_c: null, cs_d: null, cs_e: null, cs_f: null };
    const updated: CestPick = { ...empty, ...(prevPick || {}), [key]: x };
    if (key === 'cs_a') delete updated.cs_a_auto; // picked, moved or confirmed by the user
    setPicks(prev => ({ ...prev, [res]: updated }));

    // Mirror into the parameter config: CS_A, and DW_A* = CS_* − CS_A for every minor state.
    const source = { kind: 'pick' as const, pickSetHash: computePickHash(updated), at: new Date().toISOString() };
    setParameterConfig(prev => {
      const r = { ...(prev.residues[res] || {}) };
      if (key === 'cs_a') {
        if (x === null) delete r.cs_a;
        else r.cs_a = withValue(r.cs_a, x, source);
      }
      const csA = key === 'cs_a' ? x : r.cs_a?.value ?? updated.cs_a;
      for (const m of MINOR_STATES) {
        if (key !== 'cs_a' && key !== m.pick) continue;
        const minor = updated[m.pick];
        if (minor != null && csA != null) r[m.dw] = withValue(r[m.dw], minor - csA, source);
        else if (key === m.pick && r[m.dw]?.source?.kind === 'pick') delete r[m.dw];
      }
      return { ...prev, residues: { ...prev.residues, [res]: r } };
    });
    return () => {
      setPicks(prev => {
        const next = { ...prev };
        if (prevPick) next[res] = prevPick;
        else delete next[res];
        return next;
      });
      setParameterConfig(prev => {
        const residues = { ...prev.residues };
        if (prevParams) residues[res] = prevParams;
        else delete residues[res];
        return { ...prev, residues };
      });
    };
  };

  /** Initialise missing CS_A picks from the fitted peak positions (Pick CEST button). */
  const handleInitPicksFromPeaks = (): number => {
    const seeded = seedCsAFromPeakPositions(parameterConfig, cestProfiles, picks);
    if (seeded.seeded.length) setParameterConfig(seeded.config);
    const init = initPicksFromPeaks(picks, cestProfiles, EMPTY_CEST_PICK);
    if (init.filled.length) setPicks(init.picks);
    return init.filled.length;
  };

  const handleToggleExcludeResidue = parameterEditor.toggleExclude;

  // Inspect Dispersion handlers
  const handleSeedSingleDw = (resKey: string, dwPpm: number) => {
    setParameterConfig(prev => {
      const curRes = prev.residues[resKey] || {};
      return {
        ...prev,
        residues: {
          ...prev.residues,
          [resKey]: {
            ...curRes,
            dw_ab: withValue(curRes.dw_ab, dwPpm, { kind: 'manual', at: new Date().toISOString() }),
          },
        },
      };
    });
  };

  const handleBulkSeedDw = (seeds: Record<string, number>) => {
    setParameterConfig(prev => {
      const nextRes = { ...prev.residues };
      for (const [resKey, dwVal] of Object.entries(seeds)) {
        nextRes[resKey] = {
          ...(nextRes[resKey] || {}),
          dw_ab: withValue(nextRes[resKey]?.dw_ab, dwVal, { kind: 'manual', at: new Date().toISOString() }),
        };
      }
      return { ...prev, residues: nextRes };
    });
  };

  const handleBulkSetExcluded = parameterEditor.addExcluded;

  /** Take the best grid point as the new starting values. */
  const handleApplyGrid = (coords: Record<string, number>) => {
    const { nextConfig, updatedCount } = applyGridCoordinatesToConfig(parameterConfig, coords, selectedResidue || undefined);
    if (updatedCount === 0) return;
    setParameterConfig(nextConfig);
    notify(`Updated starting parameters with grid search minimum (${updatedCount} parameters updated).`, 5000);
  };

  const pickReview = useReviewCount(cestProfiles, residueReview.pick_cest ?? EMPTY_REVIEW, parameterEditor.isExcluded, picks);
  const dispersionReview = useReviewCount(cpmgProfiles, residueReview.dispersion ?? EMPTY_REVIEW, parameterEditor.isExcluded);
  const progress: ChemexProgress<ReviewPage> = {
    experiments: { count: preparedCount(generatedExperiments, cestProfiles, cpmgProfiles), nucleus: nucleusInfo.nucleus },
    reviews: { pick_cest: pickReview, dispersion: dispersionReview },
    parameters: { ready: !!effectiveParameterToml, staleCount: staleParamCount },
    method: { stepCount: methodConfig.steps.length, errors: methodEditor.blockingErrors.map(e => e.message) },
    run: { status, isRunning: isFitting, progress: progressInfo },
    results: resultsSummary(analysisResults),
  };
  const steps = useChemexSteps(progress, { pick_cest: 'Pick CEST', dispersion: 'Inspect Dispersion' }, id => {
    setActiveTab(id);
    if (id === 'results' && !analysisResults) loadResults();
    if (id === 'logs') fetchLogs();
  });

  return (
    <div className="space-y-4">
      <ChemexRunBar
        analysis={analysis}
        projectUuid={projectUuid}
        status={status}
        isRunning={isFitting}
        isCancelling={isCancelling}
        progress={progressInfo}
        lastCommitted={lastCommitted}
        stale={{ count: staleParamCount, noun: 'pick', onClick: () => setActiveTab('parameters') }}
        isConfigChangedSinceRun={isConfigChangedSinceRun}
        lineage={lineageInfo}
        sourceRunExists={sourceRunStillExists}
        overview={methodEditor.runOverview.overview}
        parameterConfig={parameterConfig}
        onApplyStartingValues={(next, message) => {
          setParameterConfig(next);
          notify(message, 5000);
        }}
        hasBackup={!!analysis.has_backup}
        isRestoring={isRestoring}
        unsaved={unsaved}
        runBlocked={runBlockedReason(progress)}
        onBack={() => (onClose ? onClose() : navigate(`/projects/${projectUuid}`))}
        onReport={() => navigate(`/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/report`)}
        onSave={saveConfig}
        onRun={handleStartFit}
        onStop={handleCancelFit}
        onContinueRun={handleContinueRun}
        onRestore={handleRestoreBackup}
      />

      <AnalysisCard error={error} onDismissError={() => setError('')} message={successMsg} steps={steps} active={activeTab}>
      {/* Tab 1: Experiments Setup */}
      {activeTab === 'experiments' && (
        <ExchangeSetupTab
          setup={setup}
          model={model}
          setModel={setModel}
          isGenerating={isGenerating}
          generatedExperiments={generatedExperiments}
          setPreviewFilePath={setPreviewFilePath}
          setPreviewContent={setPreviewContent}
          cestSpectra={cestSpectra}
          cpmgSpectra={cpmgSpectra}
          handleGenerate={handleGenerate}
        />
      )}

      {!setupAnswered && ['pick_cest', 'dispersion', 'parameters', 'methods'].includes(activeTab) && <LoadingSetup />}

      {/* Tab 2: Pick CEST */}
      {setupAnswered && activeTab === 'pick_cest' && (
        <div className="space-y-4">
          {cestProfiles.length > 0 ? (
            <PickCestPanel
              profiles={cestProfiles}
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
              setReview={update => setReviewFor('pick_cest', update)}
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
          ) : (
            <div className="flex flex-col items-center justify-center p-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-center">
              <IconTile icon={CestProfileIcon} size="xl" className="mb-3" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-200">No CEST Profiles Available</h4>
              <p className="text-xs text-slate-900 dark:text-slate-200 mt-1 max-w-sm">
                Select CEST spectra in the Experiments tab and click "Generate Experiment Files" to populate the Pick CEST interactive view.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Inspect Dispersion */}
      {setupAnswered && activeTab === 'dispersion' && (
        <div className="space-y-4">
          {cpmgProfiles.length > 0 ? (
            <CpmgDispersionTab
              profiles={cpmgProfiles}
              currentIndex={currentCpmgProfileIdx}
              onSelectIndex={idx => setCurrentCpmgProfileIdx(idx)}
              parameterConfig={parameterConfig as any}
              onToggleExcludeResidue={handleToggleExcludeResidue}
              isExcluded={parameterEditor.isExcluded}
              review={residueReview.dispersion ?? EMPTY_REVIEW}
              setReview={update => setReviewFor('dispersion', update)}
              gapContext={gapContext}
              exportName={`${analysis.name}_dispersion`}
              projectUuid={projectUuid}
              analysisUuid={analysis.analysis_uuid}
              fitCurves={fitCurvesFromResults(analysisResults)}
              cestPicks={picks}
              cestSourceLabel="Pick CEST"
              rexSeed={rexSeed}
              onRexSeed={setRexSeed}
              onBulkSetExcludedResidues={handleBulkSetExcluded}
              onSeedDeltaOmega={handleSeedSingleDw}
              onBulkSeedDeltaOmega={handleBulkSeedDw}
              xiRatio={nucleusInfo.xiRatio}
              unitLabel={nucleusInfo.unitLabel}
            />
          ) : (
            <div className="flex flex-col items-center justify-center p-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-center">
              <IconTile icon={CpmgDispersionIcon} size="xl" className="mb-3" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-200">No CPMG Dispersion Profiles Available</h4>
              <p className="text-xs text-slate-900 dark:text-slate-200 mt-1 max-w-sm">
                Select CPMG spectra in the Experiments tab and click "Generate Experiment Files" to inspect dispersion curves and seed Δω.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Parameters */}
      {setupAnswered && activeTab === 'parameters' && (
        <ParametersTab
          editor={parameterEditor}
          capabilities={exchangePlugin.parameters}
          projectUuid={projectUuid}
          analysisUuid={analysis.analysis_uuid}
          targetAnalysis={{
            analysis_uuid: analysis.analysis_uuid,
            name: analysis.name,
            analysis_type: analysis.analysis_type,
            model,
            nucleus: nucleusInfo.nucleus,
            static_field: combinedProfiles[0]?.experiments?.[0]?.b0 || 600.0,
            temperature: 298.15,
          }}
          picks={picks as any}
          profiles={tableProfiles}
          residueLabels={Object.fromEntries(tableProfiles.map(p => [p.residue, residueMapping[p.residue] || p.full_residue || p.residue]))}
          methodConfig={methodConfig}
          activeStepIdx={methodEditor.activeStepIdx}
              resolvedSteps={methodEditor.resolvedRoles.report?.steps}
              runStateKey={isFitting ? 'running' : 'idle'}
          selectedModule={cestModuleName}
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
          startingProvenance={startingProvenance(parameterConfig, 'Pick CEST')}
          committedByStep={committedByStep}
          resultsSteps={analysisResults?.steps}
          onNavigateToParameters={() => setActiveTab('parameters')}
          notify={notify}
          readOnly={runLocked}
        />
      )}

      {/* Tab 6: Logs */}
      {activeTab === 'logs' && (
        <RunLogPanel
          analysis={analysis}
          status={status}
          isRunning={isFitting}
          logs={logs}
          progressInfo={progressInfo}
          logRef={logRef}
        />
      )}

      {/* Tab 7: Results */}
      {activeTab === 'results' && (analysisResults ? (
        <ExchangeResultsTab
          analysis={analysis}
          projectUuid={projectUuid}
          status={status}
          results={analysisResults}
          selectedStep={selectedStep}
          onSelectStep={handleStepSelect}
          selectedResidue={selectedResidue}
          onSelectResidue={setSelectedResidue}
          fieldColors={fieldColors}
          setFieldColors={setFieldColors}
          view={view}
          excludedResidues={parameterConfig.excludedResidues}
          onApplyGrid={handleApplyGrid}
          picks={picks}
          residueMapping={residueMapping}
          parameterConfig={parameterConfig}
          nucleusInfo={nucleusInfo}
        />
      ) : <NoResults runLabel="Run ChemEx" isLoading={isCompleted(status) && !resultsAnswered} />)}
      </AnalysisCard>

      {/* File Preview Modal */}
      {previewFilePath && (
        <ExchangeExperimentPreview
          previewFilePath={previewFilePath}
          setPreviewFilePath={setPreviewFilePath}
          previewContent={previewContent}
        />
      )}
    </div>
  );
};

export default ExchangeAnalysisManager;
