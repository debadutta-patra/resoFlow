import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOptionalUserRuns } from '../context/RunsContext';
import { useChemexSteps } from '../hooks/useChemexSteps';
import { useCpmgSetup } from '../hooks/useCpmgSetup';
import { useFieldColors } from '../hooks/useFieldColors';
import { useMethodEditor } from '../hooks/useMethodEditor';
import { useParameterEditor } from '../hooks/useParameterEditor';
import { useProjectSettings } from '../hooks/useProjectSettings';
import { useResultsView } from '../hooks/useResultsView';
import { useReviewCount } from '../hooks/useReviewCount';
import { useStepInLink } from '../hooks/useStepInLink';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { type ChemexProgress, isCompleted, preparedCount, runBlockedReason } from '../lib/analysisSteps';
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
import { applyGridCoordinatesToCpmgConfig, peakFitPicks, seedCpmgResiduesFromProfiles } from '../lib/cpmgConfig';
import { evaluateCpmgDiagnostics } from '../lib/cpmgDiagnostics';
import { fitCurvesFromResults } from '../lib/cpmgInspection';
import { getNucleusInfoForModule } from '../lib/experimentPlugin';
import { METHOD_STEP_PARAM, readLinkParam, writeLinkParam } from '../lib/pageLink';
import { startingProvenance, withValue } from '../lib/parameterConfig';
import { EMPTY_REVIEW, normalizeReviewBook, type ReviewBook } from '../lib/residueReview';
import type { RunProgress } from '../lib/runProgress';
import { cpmgPlugin } from '../plugins/cpmgPlugin';
import api from '../services/api';
import { AnalysisCard } from './analysis/AnalysisCard';
import { ChemexRunBar } from './chemex/ChemexRunBar';
import { LoadingSetup, NoResults } from './analysis/ResultsNotices';
import { RunLogPanel } from './analysis/RunLogPanel';
import { CpmgDispersionTab, type CpmgProfileItem, type RexSeedRecord } from './cpmg/CpmgDispersionTab';
import { CpmgExperimentPreview } from './cpmg/CpmgExperimentPreview';
import { CpmgResultsTab } from './cpmg/CpmgResultsTab';
import { CpmgSetupTab } from './cpmg/CpmgSetupTab';
import type { CpmgAnalysis, CpmgSpectrum } from './cpmg/types';
import { MethodsTab } from './methods/MethodsTab';
import type { ResidueItem } from './methods/ResidueSelector';
import { ParametersTab } from './parameters/ParametersTab';
import { usePolling } from "../hooks/usePolling";
import { useRunEnd } from "../hooks/useRunEnd";

interface CpmgAnalysisManagerProps {
  projectUuid: string;
  analysis: CpmgAnalysis;
  spectra: CpmgSpectrum[];
  /** Project analyses, used to tell whether an inherited source run still exists. */
  allAnalyses?: { analysis_uuid: string }[];
  onUpdate?: () => void;
}

export const CpmgAnalysisManager: React.FC<CpmgAnalysisManagerProps> = ({
  projectUuid,
  analysis,
  spectra,
  allAnalyses = [],
  onUpdate,
}) => {
  const userRuns = useOptionalUserRuns();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useStepInLink(
    ["experiments", "dispersion", "parameters", "methods", "logs", "results"],
    "experiments",
  );
  const [status, setStatus] = useState(analysis.status || "NOT_STARTED");
  const [fitMode, setFitMode] = useState<"global" | "individual">("global");
  const [logs, setLogs] = useState("");
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [isFitting, setIsFitting] = useState(
    analysis.status === "RUNNING" || analysis.status === "PENDING"
  );
  const isSubmittingRunRef = useRef(false);

  useEffect(() => {
    if (isSubmittingRunRef.current) return;
    if (analysis.status && analysis.status !== status) {
      setStatus(analysis.status);
      setIsFitting(analysis.status === "RUNNING" || analysis.status === "PENDING");
    }
  }, [analysis.status]);

  const [isCancelling, setIsCancelling] = useState(false);
  const [previewFile, setPreviewFile] = useState<{ name: string; content: string } | null>(null);
  const [progressInfo, setProgressInfo] = useState<RunProgress | null>(null);

  // ── Experiments Tab State ──
  const setup = useCpmgSetup(spectra);
  const { selectedSpectrumIds, selectedSpectraFields, resolvedModuleName, setupValues } = setup;
  const [model, setModel] = useState("2st");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedExperiments, setGeneratedExperiments] = useState<any[]>([]);

  // ── Dispersion Inspection Tab State ──
  const [profiles, setProfiles] = useState<CpmgProfileItem[]>([]);
  const [currentProfileIdx, setCurrentProfileIdx] = useState(0);

  // Pick CEST picks from a CEST analysis in the same project, for Δω inheritance/consistency.
  const cestRunsKey = (allAnalyses as Array<{ analysis_uuid: string; analysis_type?: string; name?: string }>)
    .filter(a => a.analysis_type === "15N-CEST")
    .map(a => `${a.analysis_uuid}|${a.name ?? ""}`)
    .join(",");
  useEffect(() => {
    if (!cestRunsKey) return;
    const cestRuns = cestRunsKey.split(",").map(k => {
      const [analysis_uuid, name] = k.split("|");
      return { analysis_uuid, name };
    });
    let live = true;
    (async () => {
      for (const run of cestRuns) {
        try {
          const res = await api.get(`/api/projects/${projectUuid}/analysis/${run.analysis_uuid}/cest/config`);
          const picks = res?.data?.config?.picks;
          if (picks && Object.keys(picks).length > 0) {
            if (live) setCestPicks({ label: run.name || run.analysis_uuid, picks });
            return;
          }
        } catch {
          /* no saved config for this run */
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [cestRunsKey, projectUuid]);
  const [residueReview, setResidueReview] = useState<ReviewBook>({});
  const [rexSeed, setRexSeed] = useState<RexSeedRecord | null>(null);
  const [cestPicks, setCestPicks] = useState<{ label: string; picks: Record<string, { cs_a?: number | null; cs_b?: number | null }> } | null>(null);

  const notify = (msg: string, ms = 3000) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), ms);
  };

  // ── Parameters & Methods (shared ChemEx editors) ──
  const picks = useMemo(() => peakFitPicks(profiles), [profiles]);
  const parameterEditor = useParameterEditor({
    createDefault: cpmgPlugin.parameters.createDefaultParameters,
    codec: cpmgPlugin.parameters.codec,
    profiles,
    picks,
  });
  const { parameterConfig, setParameterConfig } = parameterEditor;

  const residueItems: ResidueItem[] = useMemo(
    () =>
      profiles
        .filter((p) => !parameterEditor.isExcluded(p.residue))
        .map((p) => ({
          id: p.residue,
          number: parseInt(p.residue.replace(/\D/g, ""), 10) || 0,
          label: p.full_residue || p.residue,
          hasData: !!(p.experiments && p.experiments.length > 0),
        })),
    [profiles, parameterEditor.isExcluded]
  );

  const runLocked = isRunActive(status, isFitting);
  const methodEditor = useMethodEditor({
    onCatalog: parameterEditor.setCatalog,
    projectUuid,
    analysisUuid: analysis.analysis_uuid,
    family: cpmgPlugin.endpointFamily,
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

  const [lastRunConfigHash, setLastRunConfigHash] = useState("");
  const [lastRunTimestamp, setLastRunTimestamp] = useState("");

  // ── Results Tab State ──
  const [analysisResults, setAnalysisResults] = useState<ChemexResults | null>(null);
  const [resultsAnswered, setResultsAnswered] = useState(false);
  const [setupAnswered, setSetupAnswered] = useState(false);
  const committedByStep = useMemo(() => committedGlobalsByStep(analysisResults), [analysisResults]);
  const lastCommitted = useMemo(() => lastCommittedStep(analysisResults), [analysisResults]);
  const [selectedStep, setSelectedStep] = useState(() => readLinkParam(METHOD_STEP_PARAM) ?? "");
  const [selectedResidue, setSelectedResidue] = useState("");
  const { fieldColors, setFieldColors } = useFieldColors(analysisResults?.residues);
  const view = useResultsView();
  const diagnostics = useMemo(
    () => analysisResults
      ? evaluateCpmgDiagnostics(
          (analysisResults.globals || analysisResults.global || {}) as Parameters<typeof evaluateCpmgDiagnostics>[0],
          (analysisResults.residues || {}) as unknown as Parameters<typeof evaluateCpmgDiagnostics>[1],
          selectedSpectraFields.length,
        )
      : undefined,
    [analysisResults, selectedSpectraFields],
  );
  const [hasBackup, setHasBackup] = useState(false);

  const logRef = useRef<HTMLPreElement>(null);

  const nucleusInfo = useMemo(() => getNucleusInfoForModule(resolvedModuleName), [resolvedModuleName]);
  const { sequence, settings: projectSettings } = useProjectSettings(projectUuid);
  const gapContext = useMemo(() => ({ sequence, offset: projectSettings.sequence_offset }), [sequence, projectSettings.sequence_offset]);

  const residueMapping = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of profiles) {
      if (p.residue) {
        map[p.residue] = p.full_residue || p.residue;
      }
    }
    return map;
  }, [profiles]);

  const fetchLogs = async () => {
    if (isSubmittingRunRef.current) return;
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/logs`);
      if (res.data.logs) setLogs(res.data.logs);
      const incomingStatus = res.data.status;
      const isTerminal = incomingStatus === "COMPLETED" || incomingStatus === "COMPLETED_WITH_ERRORS" || incomingStatus === "FAILED" || incomingStatus === "CANCELLED";

      if (res.data.progress && !isTerminal) {
        setProgressInfo(res.data.progress);
      } else if (isTerminal) {
        setProgressInfo(null);
        setIsFitting(false);
      }

      if (incomingStatus === "RUNNING" || incomingStatus === "PENDING") {
        setIsFitting(true);
      }

      if (incomingStatus && incomingStatus !== status) {
        setStatus(incomingStatus);
        if (incomingStatus === "COMPLETED" || incomingStatus === "COMPLETED_WITH_ERRORS") {
          setActiveTab("results"); // useRunEnd loads them
          onUpdate?.();
        } else if (incomingStatus === "FAILED" || incomingStatus === "CANCELLED" || incomingStatus === "RUNNING") {
          onUpdate?.();
        }
      }
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    loadSavedConfig();
    fetchResults();
    fetchLogs();
  }, [analysis.analysis_uuid]);

  useEffect(() => {
    if (activeTab === "logs") {
      fetchLogs();
    }
  }, [activeTab]);

  // ── Reactive log & status polling while running/pending ──
  useEffect(() => {
    if (status !== "RUNNING" && status !== "PENDING") return;
    setIsFitting(true);
    fetchLogs();
  }, [status, projectUuid, analysis.analysis_uuid]);
  usePolling(fetchLogs, 2000, status === "RUNNING" || status === "PENDING");

  // ── Auto-scroll logs ──
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logs]);

  const loadSavedConfig = async () => {
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/config`);
      if (res.data.config) {
        const c = res.data.config;
        setup.restore(c);
        if (c.model) setModel(c.model);
        if (c.residue_review) setResidueReview(normalizeReviewBook(c.residue_review));
        if (c.rex_seed) setRexSeed(c.rex_seed);
        if (c.fit_mode) setFitMode(c.fit_mode);
        setLastRunConfigHash(c.last_run_hash || "");
        setLastRunTimestamp(c.last_run_timestamp || "");
        const savedProfiles: CpmgProfileItem[] = Array.isArray(c.profiles) ? c.profiles : [];
        parameterEditor.restore(c, savedProfiles);
        if (savedProfiles.length > 0) {
          setProfiles(savedProfiles);
          setParameterConfig((prev) => seedCpmgResiduesFromProfiles(prev, savedProfiles));
        }
        if (c.generatedExperiments) setGeneratedExperiments(c.generatedExperiments);
        methodEditor.restore(c);
        setHasBackup(res.data.has_backup || false);
      } else {
        setHasBackup(res.data?.has_backup || false);
      }
    } catch (e: any) {
      setError(e.response?.data?.detail || "Failed to load the saved configuration");
    }
    markClean();
    setSetupAnswered(true);
  };

  /** Only this: loading the whole configuration would drop unsaved changes. */
  const refreshBackup = async () => {
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/config`);
      setHasBackup(res.data?.has_backup || false);
    } catch { /* the button shows up when the page is opened again */ }
  };

  const currentConfigHash = chemexConfigHash({
    parameterToml: parameterEditor.effectiveParameterToml,
    methodToml: methodEditor.effectiveMethodToml,
    model,
    fitMode,
  });
  const isConfigChangedSinceRun = status === "COMPLETED" && !!lastRunConfigHash && currentConfigHash !== lastRunConfigHash;
  const lineageInfo = useMemo(() => findLineage(parameterConfig), [parameterConfig]);
  const sourceRunStillExists = !!lineageInfo && allAnalyses.some((a) => a.analysis_uuid === lineageInfo.sourceRunId);
  const catalogGlobals = useMemo(
    () => methodEditor.availableParamsMeta.filter((p) => p.scope === "global").map((p) => p.name),
    [methodEditor.availableParamsMeta]
  );

  /** Parameters/Methods payload shared by save and run (same keys on every ChemEx page). */
  const chemexPayload = (overrides: { last_run_hash?: string; last_run_timestamp?: string } = {}) => ({
    parameter_toml: parameterEditor.effectiveParameterToml,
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
        ...setup.config,
        profiles,
        generatedExperiments,
        residue_review: residueReview,
        rex_seed: rexSeed,
  };
  const { dirty: unsaved, markClean } = useUnsavedChanges(savePayload);

  const saveConfig = async () => {
    try {
      await api.put(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/config`, savePayload);
      markClean();
      notify("Configuration saved");
    } catch (e: any) {
      setError(e.response?.data?.detail || "Failed to save configuration");
    }
  };

  // Saved in the render that has the new files: saveConfig holds the state of its own render.
  const [saveGenerated, setSaveGenerated] = useState(false);
  useEffect(() => {
    if (!saveGenerated) return;
    setSaveGenerated(false);
    void saveConfig();
  }, [saveGenerated]);

  const handleGenerate = async () => {
    if (selectedSpectrumIds.length === 0) {
      setError("Please select at least one CPMG spectrum");
      return;
    }
    try {
      setIsGenerating(true);
      setError("");
      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/generate`, {
        ...setup.generateRequest,
        excluded_residues: parameterConfig.excludedResidues || [],
      });

      setGeneratedExperiments(res.data.experiments || []);
      if (res.data.profiles) {
        setProfiles(res.data.profiles);
        setParameterConfig((prev) => seedCpmgResiduesFromProfiles(prev, res.data.profiles));
      }

      setSuccessMsg(`Generated ${res.data.total_data_files} data files and ${res.data.experiments?.length || 0} experiment TOMLs`);
      setTimeout(() => setSuccessMsg(""), 5000);
      setSaveGenerated(true);
    } catch (e: any) {
      setError(e.response?.data?.detail || "Failed to generate CPMG files");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleToggleExclude = parameterEditor.toggleExclude;
  const handleBulkSetExcluded = parameterEditor.setExcluded;

  const handleSeedSingleDw = (resKey: string, dwPpm: number) => {
    const curRes = parameterConfig.residues[resKey] || {};
    setParameterConfig({
      ...parameterConfig,
      residues: {
        ...parameterConfig.residues,
        [resKey]: {
          ...curRes,
          dw_ab: withValue(curRes.dw_ab, dwPpm, { kind: "estimated_from_rex" }),
        },
      },
    });
  };

  const handleBulkSeedDw = (seeds: Record<string, number>) => {
    const nextRes = { ...parameterConfig.residues };
    for (const [resKey, dwVal] of Object.entries(seeds)) {
      const cur = nextRes[resKey] || {};
      nextRes[resKey] = {
        ...cur,
        dw_ab: withValue(cur.dw_ab, dwVal, { kind: "estimated_from_rex" }),
      };
    }
    setParameterConfig({
      ...parameterConfig,
      residues: nextRes,
    });
    setSuccessMsg(`Seeded |Δω| from Rex for ${Object.keys(seeds).length} residues`);
    setTimeout(() => setSuccessMsg(""), 3000);
  };

  const fetchResults = async () => {
    setResultsAnswered(false);
    try {
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/results`);
      if (res.data) {
        if (res.data.status) setStatus(res.data.status);
        const results: ChemexResults | null = res.data.results || (res.data.residues ? res.data : null);
        setAnalysisResults(results);
        const order = results?.step_order ?? [];
        setSelectedStep((prev) => (order.includes(prev) ? prev : order[order.length - 1] ?? ""));
      }
    } catch {
      // ignore
    } finally {
      setResultsAnswered(true);
    }
  };

  useRunEnd(status, fetchResults);

  const handleRestore = async () => {
    if (!window.confirm("This will restore the last version of your results. Current results will become the new backup. Proceed?")) return;
    try {
      setIsFitting(true);
      setError('');
      await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/restore`);
      setSuccessMsg("Results restored successfully!");
      loadSavedConfig();
      fetchResults();
      const res = await api.get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/logs`);
      setLogs(res.data.logs || '');
      setProgressInfo(null);
      userRuns?.refreshRuns();
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: any) {
      setError(err.response?.data?.detail || "Restore failed");
    } finally {
      setIsFitting(false);
    }
  };

  const handleRunFitting = async () => {
    if (blockingErrors.length > 0) {
      setError(`Cannot run ChemEx: ${blockingErrors[0].message}`);
      return;
    }
    if (isSubmittingRunRef.current) return;
    if (status === "COMPLETED" && !window.confirm(RERUN_CONFIRM_MESSAGE)) return;
    const previousStatus = status;
    try {
      isSubmittingRunRef.current = true;
      setIsFitting(true);
      setError("");
      setStatus("PENDING");
      setProgressInfo(null);
      setActiveTab("logs");
      setLogs(`[${new Date().toLocaleTimeString()}] Initiating ChemEx CPMG fitting...\n`);

      const validationError = await preflightChemexValidation({
        projectUuid,
        analysisUuid: analysis.analysis_uuid,
        parameterToml: parameterEditor.effectiveParameterToml,
        methodToml: methodEditor.effectiveMethodToml,
        model,
      });
      if (validationError) {
        setError(validationError);
        setIsFitting(false);
        setStatus(previousStatus);
        return;
      }

      const runHash = currentConfigHash;
      const runTime = new Date().toLocaleString();
      setLastRunConfigHash(runHash);
      setLastRunTimestamp(runTime);

      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/run`, {
        ...chemexPayload({ last_run_hash: runHash, last_run_timestamp: runTime }),
        generatedExperiments,
        profiles,
      });

      const nextStatus = res.data?.status || "PENDING";
      setStatus(nextStatus);
      setIsFitting(true);
      refreshBackup(); // the start keeps the run before this one
      userRuns?.refreshRuns();
      onUpdate?.();
    } catch (e: any) {
      setError(e.response?.data?.detail || "Failed to start fitting run");
      setIsFitting(false);
      setStatus("FAILED");
      onUpdate?.();
    } finally {
      isSubmittingRunRef.current = false;
      fetchLogs();
    }
  };

  const handleStop = async () => {
    if (isCancelling || status === "CANCELLING") return;
    if (!window.confirm("Are you sure you want to stop the current fitting run?")) return;
    const before = status;
    setIsCancelling(true);
    setStatus("CANCELLING");
    try {
      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/stop`);
      if (res.data?.status !== "CANCELLED") {
        setStatus(before); // go on following the run, which shows how it ends
        setSuccessMsg(res.data?.message || "");
        setTimeout(() => setSuccessMsg(""), 3000);
        return;
      }
      setSuccessMsg("Analysis cancelled successfully.");
      setStatus("CANCELLED");
      setIsFitting(false);
      setProgressInfo(null);
      userRuns?.refreshRuns();
      onUpdate?.();
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch (err: any) {
      setError(err.response?.data?.detail || "Failed to stop analysis");
      setStatus(before);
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

  /** Take the best grid point as the new starting values. */
  const handleApplyGrid = (coords: Record<string, number>) => {
    const { nextConfig, updatedCount } = applyGridCoordinatesToCpmgConfig(parameterConfig, coords);
    if (updatedCount === 0) return;
    setParameterConfig(nextConfig);
    notify(`Updated starting parameters with grid search minimum (${updatedCount} parameters updated).`, 5000);
  };

  const dispersionReview = useReviewCount(profiles, residueReview.dispersion ?? EMPTY_REVIEW, parameterEditor.isExcluded);
  const progress: ChemexProgress<"dispersion"> = {
    experiments: { count: preparedCount(generatedExperiments), nucleus: nucleusInfo.nucleus },
    reviews: { dispersion: dispersionReview },
    parameters: { ready: !!parameterEditor.effectiveParameterToml, staleCount: parameterEditor.staleResidues.length },
    method: { stepCount: methodConfig.steps.length, errors: blockingErrors.map((e) => e.message) },
    run: { status, isRunning: isFitting, progress: progressInfo },
    results: resultsSummary(analysisResults),
  };
  const steps = useChemexSteps(progress, { dispersion: "Inspect Dispersion" }, (id) => {
    setActiveTab(id);
    if (id === "results" && resultsAnswered && !analysisResults) fetchResults();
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
        stale={{ count: parameterEditor.staleResidues.length, noun: "peak-fit shift", onClick: () => setActiveTab("parameters") }}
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
        onBack={() => navigate(`/projects/${projectUuid}`)}
        onReport={() => navigate(`/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/report`)}
        onSave={saveConfig}
        onRun={handleRunFitting}
        onStop={handleStop}
        onContinueRun={handleContinueRun}
        onRestore={handleRestore}
      />

      <AnalysisCard error={error} onDismissError={() => setError("")} message={successMsg} steps={steps} active={activeTab}>
          {activeTab === "experiments" && (
            <CpmgSetupTab
              spectra={spectra}
              setPreviewFile={setPreviewFile}
              setup={setup}
              model={model}
              setModel={setModel}
              isGenerating={isGenerating}
              generatedExperiments={generatedExperiments}
              handleGenerate={handleGenerate}
            />
          )}

          {!setupAnswered && ["dispersion", "parameters", "methods"].includes(activeTab) && <LoadingSetup />}

          {setupAnswered && activeTab === "dispersion" && (
            <CpmgDispersionTab
              profiles={profiles}
              currentIndex={currentProfileIdx}
              onSelectIndex={(idx) => setCurrentProfileIdx(idx)}
              parameterConfig={parameterConfig}
              onToggleExcludeResidue={handleToggleExclude}
              isExcluded={parameterEditor.isExcluded}
              review={residueReview.dispersion ?? EMPTY_REVIEW}
              setReview={update => setResidueReview(prev => ({ ...prev, dispersion: update(prev.dispersion ?? EMPTY_REVIEW) }))}
              gapContext={gapContext}
              exportName={`${analysis.name}_dispersion`}
              projectUuid={projectUuid}
              analysisUuid={analysis.analysis_uuid}
              fitCurves={fitCurvesFromResults(analysisResults)}
              cestPicks={cestPicks?.picks}
              cestSourceLabel={cestPicks ? `Pick CEST (${cestPicks.label})` : undefined}
              rexSeed={rexSeed}
              onRexSeed={setRexSeed}
              onBulkSetExcludedResidues={handleBulkSetExcluded}
              onSeedDeltaOmega={handleSeedSingleDw}
              onBulkSeedDeltaOmega={handleBulkSeedDw}
              xiRatio={nucleusInfo.xiRatio}
              unitLabel={nucleusInfo.unitLabel}
            />
          )}

          {setupAnswered && activeTab === "parameters" && (
            <ParametersTab
              editor={parameterEditor}
              capabilities={cpmgPlugin.parameters}
              projectUuid={projectUuid}
              analysisUuid={analysis.analysis_uuid}
              targetAnalysis={{
                analysis_uuid: analysis.analysis_uuid,
                name: analysis.name,
                analysis_type: analysis.analysis_type,
                model,
                nucleus: nucleusInfo.nucleus,
                static_field: selectedSpectraFields[0] || 600.0,
                temperature: setupValues.temperature || 298.15,
              }}
              picks={picks}
              profiles={profiles}
              residueLabels={residueMapping}
              methodConfig={methodConfig}
              activeStepIdx={methodEditor.activeStepIdx}
              resolvedSteps={methodEditor.resolvedRoles.report?.steps}
              runStateKey={String(status)}
              selectedModule={resolvedModuleName}
              catalogGlobals={catalogGlobals}
              onNavigateToMethods={() => setActiveTab("methods")}
              onApplyInherited={(params, method) => {
                parameterEditor.replaceConfig(params);
                if (method) methodEditor.setMethodConfig(method);
              }}
              notify={notify}
            />
          )}

          {setupAnswered && activeTab === "methods" && (
            <MethodsTab
              editor={methodEditor}
              analysisUuid={analysis.analysis_uuid}
              residueItems={residueItems}
              startingValues={parameterEditor.startingValues}
              startingProvenance={startingProvenance(parameterConfig, "peak fit")}
              committedByStep={committedByStep}
              resultsSteps={analysisResults?.steps}
              onNavigateToParameters={() => setActiveTab("parameters")}
              notify={notify}
              readOnly={runLocked}
            />
          )}

          {activeTab === "logs" && (
            <RunLogPanel
              analysis={analysis}
              status={status}
              isRunning={isFitting}
              logs={logs}
              progressInfo={progressInfo}
              logRef={logRef}
            />
          )}

          {activeTab === "results" && (analysisResults ? (
            <CpmgResultsTab
              analysis={analysis}
              projectUuid={projectUuid}
              status={status}
              results={analysisResults}
              selectedStep={selectedStep}
              onSelectStep={(name) => {
                setSelectedStep(name);
                writeLinkParam(METHOD_STEP_PARAM, name);
              }}
              selectedResidue={selectedResidue}
              onSelectResidue={setSelectedResidue}
              fieldColors={fieldColors}
              setFieldColors={setFieldColors}
              view={view}
              excludedResidues={parameterConfig.excludedResidues}
              onApplyGrid={handleApplyGrid}
              residueMapping={residueMapping}
              diagnostics={diagnostics}
            />
          ) : <NoResults runLabel="Run ChemEx" isLoading={isCompleted(status) && !resultsAnswered} />)}
      </AnalysisCard>

      {/* Preview Modal for Generated Experiment Files */}
      {previewFile && (
        <CpmgExperimentPreview previewFile={previewFile} setPreviewFile={setPreviewFile} />
      )}

    </div>
  );
};
