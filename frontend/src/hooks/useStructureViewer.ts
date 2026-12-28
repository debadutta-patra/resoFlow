/**
 * Structure Viewer - React hook for state management and API calls.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../services/api';
import { useProjectSettings } from './useProjectSettings';
import type {
  StructureFileInfo,
  StructureSourceInfo,
  MetricInfo,
  MappedResidue,
  MatchReport,
  ViewerSettings,
  ValueTransform,
  RangeMode,
  NumberingMode,
  ScaleMode,
  StructureChainInfo,
  StructureModelInfo,
} from '../lib/structureViewer';
import {
  cloneViewSpec,
  DEFAULT_VIEW_SPEC,
  mergeViewSpec,
  newViewId,
  normalizeViewSpec,
  setSection,
  reconcileMetricName,
  reconcileStep,
  reconcileStructureFile,
  settingsFromViewSpec,
  structureBasename,
  type SavedView,
  type ViewSpec,
} from '../lib/viewSpec';

export interface UseStructureViewerState {
  // Files
  structureFiles: StructureFileInfo[];
  selectedStructureFile: string | null;
  /** Chains of the selected structure file (real data, not a guess). */
  chains: StructureChainInfo[];
  hasLabelNumbering: boolean;
  /** Models of the selected file; more than one means an NMR ensemble. */
  models: StructureModelInfo[];
  
  // Sources (analyses)
  sources: StructureSourceInfo[];
  selectedSource: StructureSourceInfo | null;
  selectedStep: string | null;
  
  // Metrics
  metrics: MetricInfo[];
  selectedMetric: MetricInfo | null;
  
  // Mapping
  mappedResidues: MappedResidue[];
  matchReport: MatchReport | null;

  // Comparison pane (second metric, same mapping)
  comparisonMetricKey: string | null;
  comparisonMetric: MetricInfo | null;
  comparisonResidues: MappedResidue[];
  setComparisonMetricKey: (key: string | null) => void;
  
  // UI State
  isLoading: boolean;
  /** True only while an auto-offset request is in flight. */
  isAutoOffsetting: boolean;
  error: string | null;
  
  // Settings (synced with backend)
  settings: ViewerSettings;
  /** Canonical view state; `settings` is derived from it. */
  viewSpec: ViewSpec;
  savedViews: SavedView[];
  /** True once the stored view is shown; nothing is saved before. */
  isSettingsLoaded: boolean;
  /** Why the stored view could not be loaded; `loadSettings` tries again. */
  settingsError: string | null;
}

export interface UseStructureViewerActions {
  // File actions
  loadStructureFiles: () => Promise<void>;
  uploadStructureFile: (file: File) => Promise<void>;
  /** Download a structure from RCSB (PDB id) or AlphaFold (UniProt id). */
  fetchStructureFile: (source: 'rcsb' | 'alphafold', id: string) => Promise<void>;
  deleteStructureFile: (filename: string) => Promise<void>;
  setSelectedStructureFile: (filename: string | null) => void;
  
  // Source actions
  loadSources: () => Promise<void>;
  setSelectedSource: (source: StructureSourceInfo | null) => void;
  setSelectedStep: (step: string | null) => void;
  
  // Metric actions
  loadMetrics: () => Promise<void>;
  setSelectedMetric: (metric: MetricInfo | null) => void;
  
  // Mapping actions
  loadMapping: () => Promise<void>;
  setOffset: (offset: number) => void;
  setChain: (chain: string) => void;
  setNumbering: (numbering: NumberingMode) => void;
  /** Choose a model of a multi-model file. */
  setModel: (model: number) => void;
  setAllChains: (all: boolean) => void;
  autoDetectOffset: () => Promise<void>;
  
  // View settings
  setScale: (scale: 'linear' | 'log' | 'rank') => void;
  setRangeMode: (mode: 'auto' | 'symmetric' | 'manual') => void;
  setManualRange: (min: number | null, max: number | null) => void;
  setPalette: (palette: string) => void;
  setReverse: (reverse: boolean) => void;
  setNoDataStyle: (style: 'thin_grey' | 'hidden') => void;
  setTransform: (transform: ValueTransform | null) => void;
  /** Patch the representation (base style, data mode, sidechains). */
  setRepresentation: (patch: Partial<ViewSpec['representation']>) => void;
  /** Patch the scene (background, projection, outline). */
  setScene: (patch: Partial<ViewSpec['scene']>) => void;
  /** Patch the highlight (threshold, residue labels). */
  setHighlight: (patch: Partial<ViewSpec['highlight']>) => void;
  
  // Persistence
  loadSettings: () => Promise<void>;
  saveSettings: () => Promise<void>;

  // Named saved views
  saveCurrentView: (name: string) => void;
  applySavedView: (id: string) => void;
  deleteSavedView: (id: string) => void;
  resetViewSpec: () => void;
  
  // Exports
  exportPyMOL: () => Promise<void>;
  exportChimeraX: () => Promise<void>;
  exportCSV: () => Promise<void>;
  exportPNG: () => Promise<void>;
  
  // Reset
  reset: () => void;
}

export function useStructureViewer(projectUuid: string): UseStructureViewerState & UseStructureViewerActions {
  const { sequence: projectSequence } = useProjectSettings(projectUuid);
  
  // State
  const [structureFiles, setStructureFiles] = useState<StructureFileInfo[]>([]);
  // Only reconcile after the first listing has answered: an empty list while
  // loading must not wipe a valid selection.
  const [structureFilesLoaded, setStructureFilesLoaded] = useState(false);
  const [selectedStructureFile, setSelectedStructureFile] = useState<string | null>(null);
  const [chains, setChains] = useState<StructureChainInfo[]>([]);
  const [hasLabelNumbering, setHasLabelNumbering] = useState(false);
  const [models, setModels] = useState<StructureModelInfo[]>([]);
  
  const [sources, setSources] = useState<StructureSourceInfo[]>([]);
  const [selectedSource, setSelectedSource] = useState<StructureSourceInfo | null>(null);
  const [selectedStep, setSelectedStep] = useState<string | null>(null);
  
  const [metrics, setMetrics] = useState<MetricInfo[]>([]);
  // Only the newest metric list may be applied: a late answer for a previous
  // analysis or step would put its default metric into the view.
  const metricsRequest = useRef(0);
  
  const [mappedResidues, setMappedResidues] = useState<MappedResidue[]>([]);
  // Comparison pane: a second metric over the same structure/mapping. Kept
  // outside the ViewSpec because it is a page mode, not part of one saved view.
  const [comparisonMetricKey, setComparisonMetricKey] = useState<string | null>(null);
  const [comparisonResidues, setComparisonResidues] = useState<MappedResidue[]>([]);
  const [matchReport, setMatchReport] = useState<MatchReport | null>(null);
  
  const [isLoading, setIsLoading] = useState(false);
  // Auto-detect has its own flag: `isLoading` flips on every mapping request,
  // which made the button flicker while idle.
  const [isAutoOffsetting, setIsAutoOffsetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // The ViewSpec is the canonical state; the flat `settings` object the
  // components consume is derived from it, so they can never drift apart.
  const [viewSpec, setViewSpec] = useState<ViewSpec>(DEFAULT_VIEW_SPEC);
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  // Set only by a successful load: autosave replaces everything the project has
  // stored, so it must not run while that is unknown.
  const [isSettingsLoaded, setIsSettingsLoaded] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  // Structure file we have already tried to auto-detect an offset for, so a
  // failed detection does not retry in a loop.
  const autoOffsetTriedFor = useRef<string | null>(null);
  // Persisted settings are applied exactly once at startup. Re-applying them
  // later would clobber an offset the user set or one that was auto-detected.
  const didLoadSettings = useRef(false);

  // The shown metric is the one named in the ViewSpec, never a second copy.
  const metricName = viewSpec.metric.name;
  const selectedMetric = useMemo(
    () => metrics.find(m => m.key === metricName) ?? null,
    [metrics, metricName]
  );

  // Flat view for the components, derived from the canonical ViewSpec. The
  // signed/|abs| decision is resolved here, once, against the selected metric.
  const settings = useMemo(
    () => settingsFromViewSpec(viewSpec, selectedMetric),
    [viewSpec, selectedMetric]
  );

  // Keep the latest spec and saved views in a ref so loadSettings and
  // saveSettings never go stale and do not change identity with every edit (an
  // unstable callback would retrigger the effects that call them in a loop).
  const viewStateRef = useRef({ viewSpec, savedViews });
  viewStateRef.current = { viewSpec, savedViews };

  // Load viewer settings from backend. Also the action behind "Load again"
  // after a failure, so it keeps what was chosen in the meantime.
  const loadSettings = useCallback(async () => {
    if (didLoadSettings.current) return;
    // Wait until the analysis list is known so the saved source can be resolved.
    if (sources.length === 0) return;

    didLoadSettings.current = true;
    setSettingsError(null);
    try {
      const response = await api.get(`/api/projects/${projectUuid}/structure/settings`);
      const body = response.data ?? {};
      // Without either shape this is not an answer of the server; reading it as
      // an empty view would save the defaults over the stored one.
      if (!body.view_spec && !body.settings) throw new Error('unexpected response');
      // Prefer the canonical spec; fall back to the flat shape from an older
      // server so a version skew still opens the saved view.
      const stored: ViewSpec = body.view_spec
        ? normalizeViewSpec(body.view_spec)
        : normalizeViewSpec({
            structure: {
              file: body.settings?.structure_file ?? null,
              numbering: body.settings?.numbering ?? 'auth',
              chains: [body.settings?.chain ?? 'A'],
              offset: body.settings?.offset ?? 0,
              map_all_chains: body.settings?.all_chains ?? false,
            },
            metric: {
              analysis_uuid: body.settings?.analysis_uuid ?? null,
              step: body.settings?.step ?? null,
              name: body.settings?.metric_key ?? null,
              transform: body.settings?.transform ?? null,
            },
            color: {
              palette: body.settings?.palette ?? DEFAULT_VIEW_SPEC.color.palette,
              range: {
                mode: body.settings?.range_mode ?? 'auto',
                min: body.settings?.manual_min ?? null,
                max: body.settings?.manual_max ?? null,
              },
              reverse: body.settings?.reverse ?? false,
              scale: body.settings?.scale ?? 'linear',
              no_data_style: body.settings?.no_data_style ?? 'thin_grey',
            },
          });

      const current = viewStateRef.current;
      const loaded = mergeViewSpec(stored, current.viewSpec);

      // An older view can lack the step, or name one that no longer exists.
      const src = sources.find(s => s.analysis_uuid === loaded.metric.analysis_uuid);
      const step = src ? reconcileStep(src, loaded.metric.step) : loaded.metric.step;

      setViewSpec(setSection(loaded, 'metric', { step }));
      setSavedViews([
        ...(Array.isArray(body.saved_views) ? body.saved_views : []),
        ...current.savedViews,
      ]);

      // Sync local selections with the loaded view.
      if (loaded.structure.file) setSelectedStructureFile(loaded.structure.file);
      // The metric follows from the view once its list has loaded.
      if (src) setSelectedSource(src);
      if (step) setSelectedStep(step);
      setIsSettingsLoaded(true);
    } catch (err) {
      didLoadSettings.current = false;
      const detail = (err as { response?: { data?: { detail?: unknown } } })?.response
        ?.data?.detail;
      setSettingsError(
        typeof detail === 'string' && detail
          ? `The saved view could not be loaded: ${detail}`
          : 'The saved view could not be loaded.'
      );
      console.warn('Failed to load viewer settings:', err);
    }
  }, [projectUuid, sources]);
  
  // Save the view to the backend. The full spec is sent, so the stored view is
  // exactly what is on screen.
  const saveSettings = useCallback(async () => {
    const current = viewStateRef.current;
    try {
      await api.patch(`/api/projects/${projectUuid}/structure/settings`, {
        view_spec: current.viewSpec,
        saved_views: current.savedViews,
      });
      // Intentionally do NOT set state here: local state already holds these
      // values and writing them back would retrigger the autosave effect.
    } catch (err) {
      console.error('Failed to save viewer settings:', err);
      throw err;
    }
  }, [projectUuid]);

  // Auto-save settings when they change (debounced), once they are loaded
  useEffect(() => {
    if (isSettingsLoaded) {
      const timer = setTimeout(() => {
        saveSettings().catch(console.error);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isSettingsLoaded, viewSpec, savedViews, saveSettings]);
  
  // Load structure files
  const loadStructureFiles = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await api.get(`/api/projects/${projectUuid}/structure/files`);
      setStructureFiles(response.data.files);
    } catch (err) {
      setError('Failed to load structure files');
      console.error(err);
    } finally {
      setIsLoading(false);
      setStructureFilesLoaded(true);
    }
  }, [projectUuid]);

  // Drop a saved selection whose file no longer exists, so requests stop
  // addressing a missing file and the viewer stops coming up blank behind a 404.
  useEffect(() => {
    if (!structureFilesLoaded) return;
    const { file, changed } = reconcileStructureFile(
      structureFiles,
      viewSpec.structure.file
    );
    if (!changed) return;
    setViewSpec(prev => setSection(prev, 'structure', { file }));
    setSelectedStructureFile(file);
  }, [structureFilesLoaded, structureFiles, viewSpec.structure.file]);

  // Load the chains of the selected structure file. Falls back to an empty
  // list, in which case the chain picker keeps the current selection.
  const loadChains = useCallback(async (filename: string | null) => {
    if (!filename) {
      setChains([]);
      setHasLabelNumbering(false);
      return;
    }
    const basename = structureBasename(filename);
    try {
      const response = await api.get(
        `/api/projects/${projectUuid}/structure/files/${encodeURIComponent(basename)}/chains`
      );
      setChains(response.data.chains || []);
      setHasLabelNumbering(Boolean(response.data.has_label_numbering));
      const fileModels: StructureModelInfo[] = response.data.models || [];
      setModels(fileModels);
      // A saved model index can be stale after swapping structures.
      if (fileModels.length > 0 && !fileModels.some(m => m.model === settings.model)) {
        setViewSpec(prev => setSection(prev, 'structure', { model: fileModels[0].model }));
      }
    } catch (err) {
      console.warn('Failed to load structure chains', err);
      setChains([]);
      setHasLabelNumbering(false);
      // A 404 from this route means the file itself is gone (a missing route
      // answers with the generic "Not Found"), so drop the stale selection.
      const detail = (err as { response?: { data?: { detail?: unknown } } })?.response
        ?.data?.detail;
      if (typeof detail === 'string' && detail.includes('Structure file not found')) {
        setViewSpec(prev => setSection(prev, 'structure', { file: null }));
        setSelectedStructureFile(null);
      }
    }
  }, [projectUuid]);

  // Keep the chain list in sync with the selected file, and fall back to the
  // first chain when the saved one is not in this structure.
  useEffect(() => {
    void loadChains(selectedStructureFile);
  }, [selectedStructureFile, loadChains]);

  useEffect(() => {
    if (chains.length === 0) return;
    if (!chains.some(c => c.id === settings.chain)) {
      setViewSpec(prev => setSection(prev, 'structure', { chains: [chains[0].id] }));
    }
    // A label-numbered view is meaningless without label ids: drop back to auth
    // (the backend does the same and reports numbering_fallback).
    if (!hasLabelNumbering && settings.numbering === 'label') {
      setViewSpec(prev => setSection(prev, 'structure', { numbering: 'auth' }));
    }
  }, [chains, hasLabelNumbering, settings.chain, settings.numbering]);
  
  // Upload structure file
  const uploadStructureFile = useCallback(async (file: File) => {
    try {
      setIsLoading(true);
      const formData = new FormData();
      formData.append('file', file);
      const response = await api.post(`/api/projects/${projectUuid}/structure/files`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setStructureFiles(prev => [...prev, response.data]);
      const { path } = response.data as StructureFileInfo;
      setSelectedStructureFile(path);
      setViewSpec(prev => setSection(prev, 'structure', { file: path }));
    } catch (err: any) {
      const errMsg = err.response?.data?.detail || err.message || 'Failed to upload structure file';
      setError(errMsg);
      console.error('Upload failed:', err.response?.data || err);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [projectUuid]);
  
  // Fetch a structure by id and select it.
  const fetchStructureFile = useCallback(async (source: 'rcsb' | 'alphafold', id: string) => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await api.post(
        `/api/projects/${projectUuid}/structure/files/fetch`,
        { source, id }
      );
      const fetched = response.data as StructureFileInfo;
      setStructureFiles(prev => {
        const others = prev.filter(f => f.filename !== fetched.filename);
        return [...others, fetched];
      });
      setSelectedStructureFile(fetched.path);
      setViewSpec(prev => setSection(prev, 'structure', { file: fetched.path }));
    } catch (err: any) {
      const errMsg =
        err.response?.data?.detail || err.message || 'Failed to fetch the structure';
      setError(errMsg);
      console.error('Fetch failed:', err.response?.data || err);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [projectUuid]);

  // Delete structure file
  const deleteStructureFile = useCallback(async (filename: string) => {
    // The selector stores the project-relative path ("structures/x.cif") but the
    // endpoint takes a bare filename and rejects anything containing a path.
    const basename = structureBasename(filename);
    try {
      await api.delete(
        `/api/projects/${projectUuid}/structure/files/${encodeURIComponent(basename)}`
      );
      setStructureFiles(prev => prev.filter(f => f.filename !== basename));
      const currentBasename = selectedStructureFile
        ? structureBasename(selectedStructureFile)
        : null;
      if (currentBasename === basename) {
        setSelectedStructureFile(null);
        setViewSpec(prev => setSection(prev, 'structure', { file: null }));
      }
    } catch (err) {
      setError('Failed to delete structure file');
      console.error(err);
      throw err;
    }
  }, [projectUuid, selectedStructureFile]);
  
  // Load sources (completed analyses)
  const loadSources = useCallback(async () => {
    try {
      const response = await api.get(`/api/projects/${projectUuid}/structure/sources`);
      setSources(response.data.sources);
    } catch (err) {
      setError('Failed to load sources');
      console.error(err);
    }
  }, [projectUuid]);
  
  // Load metrics for selected source/step
  const loadMetrics = useCallback(async () => {
    const request = ++metricsRequest.current;
    if (!selectedSource || !selectedStep) {
      setMetrics([]);
      return;
    }
    try {
      const response = await api.get(
        `/api/projects/${projectUuid}/structure/metrics`,
        { params: { analysis_uuid: selectedSource.analysis_uuid, step: selectedStep } }
      );
      if (request !== metricsRequest.current) return;
      const metricList: MetricInfo[] = response.data.metrics;
      setMetrics(metricList);
      // Keep the metric of the view; write the default one into it otherwise,
      // so exports and saved views name the metric that is shown.
      setViewSpec(prev => {
        const name = reconcileMetricName(metricList, prev.metric.name);
        return name === prev.metric.name ? prev : setSection(prev, 'metric', { name });
      });
    } catch (err) {
      if (request !== metricsRequest.current) return;
      setError('Failed to load metrics');
      console.error(err);
      setMetrics([]);
    }
  }, [projectUuid, selectedSource, selectedStep]);
  
  // Load residue mapping
  const loadMapping = useCallback(async () => {
    if (!selectedSource || !selectedStep || !selectedMetric || !selectedStructureFile) {
      setMappedResidues([]);
      setMatchReport(null);
      return;
    }
    try {
      setIsLoading(true);
      // A previous failure must not leave a permanent banner: this attempt
      // replaces it (success clears it, failure sets a fresh message).
      setError(null);
      const response = await api.get(
        `/api/projects/${projectUuid}/structure/mapping`,
        {
          params: {
            analysis_uuid: selectedSource.analysis_uuid,
            step: selectedStep,
            metric_key: selectedMetric.key,
            chain: settings.chain,
            numbering: settings.numbering,
            offset: settings.offset,
            all_chains: settings.all_chains,
            model: settings.model,
            structure_file: selectedStructureFile,
          },
        }
      );
      setMappedResidues(response.data.residues);
      setMatchReport(response.data.match_report);

      // Structures are often numbered differently from the NMR assignment
      // (e.g. 1..N vs 100..199). If nothing matched at the current offset,
      // detect one automatically, once per structure file.
      const report = response.data.match_report;
      if (
        report &&
        report.matched === 0 &&
        settings.offset === 0 &&
        !settings.all_chains &&
        selectedStructureFile &&
        autoOffsetTriedFor.current !== selectedStructureFile
      ) {
        autoOffsetTriedFor.current = selectedStructureFile;
        try {
          const autoResp = await api.post(
            `/api/projects/${projectUuid}/structure/auto-offset`,
            {
              analysis_uuid: selectedSource.analysis_uuid,
              step: selectedStep,
              chain: settings.chain,
              sequence: projectSequence || '',
              structure_file: selectedStructureFile,
              numbering: settings.numbering,
              model: settings.model,
            }
          );
          const detected = autoResp.data?.offset;
          if (typeof detected === 'number' && detected !== settings.offset) {
            setViewSpec(prev => setSection(prev, 'structure', { offset: detected }));
          }
        } catch (autoErr) {
          console.warn('Auto-offset detection failed', autoErr);
        }
      }
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: unknown } } })?.response
        ?.data?.detail;
      setError(
        typeof detail === 'string' && detail
          ? `Failed to load residue mapping: ${detail}`
          : 'Failed to load residue mapping'
      );
      console.error(err);
      setMappedResidues([]);
      setMatchReport(null);
    } finally {
      setIsLoading(false);
    }
    // Only the fields that change the request should refetch the mapping:
    // palette, range and other presentation settings do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectUuid, selectedSource, selectedStep, selectedMetric, selectedStructureFile, settings.chain, settings.numbering, settings.offset, settings.all_chains, settings.model, projectSequence]);
  
  // Second pane: fetch the same mapping with a different metric.
  useEffect(() => {
    if (
      !comparisonMetricKey ||
      !selectedSource ||
      !selectedStep ||
      !selectedStructureFile
    ) {
      setComparisonResidues([]);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const response = await api.get(
          `/api/projects/${projectUuid}/structure/mapping`,
          {
            params: {
              analysis_uuid: selectedSource.analysis_uuid,
              step: selectedStep,
              metric_key: comparisonMetricKey,
              chain: settings.chain,
              numbering: settings.numbering,
              offset: settings.offset,
              all_chains: settings.all_chains,
              model: settings.model,
              structure_file: selectedStructureFile,
            },
          }
        );
        if (!cancelled) setComparisonResidues(response.data.residues ?? []);
      } catch (err) {
        console.warn('Failed to load the comparison metric', err);
        if (!cancelled) setComparisonResidues([]);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    comparisonMetricKey,
    projectUuid,
    selectedSource,
    selectedStep,
    selectedStructureFile,
    settings.chain,
    settings.numbering,
    settings.offset,
    settings.all_chains,
  ]);

  // Auto-detect offset
  const autoDetectOffset = useCallback(async () => {
    if (!selectedSource || !selectedStep) return;
    setIsAutoOffsetting(true);
    try {
      const response = await api.post(
        `/api/projects/${projectUuid}/structure/auto-offset`,
        {
          analysis_uuid: selectedSource.analysis_uuid,
          step: selectedStep,
          chain: settings.chain,
          sequence: projectSequence || '',
          structure_file: selectedStructureFile,
          numbering: settings.numbering,
          model: settings.model,
        }
      );
      setViewSpec(prev => setSection(prev, 'structure', {
        offset: response.data.offset,
      }));
    } catch (err) {
      setError('Auto-offset detection failed');
      console.error(err);
    } finally {
      setIsAutoOffsetting(false);
    }
  }, [projectUuid, selectedSource, selectedStep, settings.chain, settings.numbering, settings.model, projectSequence, selectedStructureFile]);
  
  // Selection setters must write through to the spec: the export payload and
  // every derived value are built from it.
  const selectStructureFile = useCallback((file: string | null) => {
    setSelectedStructureFile(file);
    setViewSpec(prev => setSection(prev, 'structure', { file }));
  }, []);

  // Another analysis has its own steps, so it opens at its primary one.
  const selectSource = useCallback((source: StructureSourceInfo | null) => {
    const step = source ? reconcileStep(source, null) : null;
    setSelectedSource(source);
    setSelectedStep(step);
    setViewSpec(prev => setSection(prev, 'metric', {
      analysis_uuid: source?.analysis_uuid ?? null,
      step,
    }));
  }, []);

  const selectStep = useCallback((step: string | null) => {
    setSelectedStep(step);
    setViewSpec(prev => setSection(prev, 'metric', { step }));
  }, []);

  const selectMetric = useCallback((metric: MetricInfo | null) => {
    setViewSpec(prev => setSection(prev, 'metric', { name: metric?.key ?? null }));
  }, []);

  // Setters. Each one patches exactly one section of the ViewSpec, so the
  // persisted view always matches what is rendered.
  const setOffset = useCallback((offset: number) => {
    setViewSpec(prev => setSection(prev, 'structure', { offset }));
  }, []);

  const setChain = useCallback((chain: string) => {
    setViewSpec(prev => setSection(prev, 'structure', { chains: [chain] }));
  }, []);

  const setNumbering = useCallback((numbering: NumberingMode) => {
    setViewSpec(prev => setSection(prev, 'structure', { numbering }));
  }, []);

  const setModel = useCallback((model: number) => {
    setViewSpec(prev => setSection(prev, 'structure', { model }));
  }, []);

  const setAllChains = useCallback((all: boolean) => {
    setViewSpec(prev => setSection(prev, 'structure', { map_all_chains: all }));
  }, []);

  const setScale = useCallback((scale: ScaleMode) => {
    setViewSpec(prev => setSection(prev, 'color', { scale }));
  }, []);

  const setRangeMode = useCallback((mode: RangeMode) => {
    setViewSpec(prev => setSection(prev, 'color', {
      range: { ...prev.color.range, mode },
    }));
  }, []);

  const setManualRange = useCallback((min: number | null, max: number | null) => {
    setViewSpec(prev => setSection(prev, 'color', {
      range: { ...prev.color.range, min, max },
    }));
  }, []);

  const setPalette = useCallback((palette: string) => {
    setViewSpec(prev => setSection(prev, 'color', { palette }));
  }, []);

  const setReverse = useCallback((reverse: boolean) => {
    setViewSpec(prev => setSection(prev, 'color', { reverse }));
  }, []);

  const setNoDataStyle = useCallback((style: 'thin_grey' | 'hidden') => {
    setViewSpec(prev => setSection(prev, 'color', { no_data_style: style }));
  }, []);

  /**
   * Set the Signed / |abs| presentation explicitly. Passing `null` restores
   * the automatic choice derived from the metric.
   */
  const setTransform = useCallback((transform: ValueTransform | null) => {
    setViewSpec(prev => setSection(prev, 'metric', { transform }));
  }, []);

  const setRepresentation = useCallback((patch: Partial<ViewSpec['representation']>) => {
    setViewSpec(prev => setSection(prev, 'representation', patch));
  }, []);

  const setScene = useCallback((patch: Partial<ViewSpec['scene']>) => {
    setViewSpec(prev => setSection(prev, 'scene', patch));
  }, []);

  const setHighlight = useCallback((patch: Partial<ViewSpec['highlight']>) => {
    setViewSpec(prev => setSection(prev, 'highlight', patch));
  }, []);
  
  // ---- Named saved views ---------------------------------------------------
  // A saved view is a full copy of the spec, so applying one restores the
  // metric, colours, representation and camera together.
  const saveCurrentView = useCallback((name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const view: SavedView = {
      id: newViewId(),
      name: trimmed,
      created_at: new Date().toISOString(),
      spec: cloneViewSpec(viewSpec),
    };
    setSavedViews(prev => [...prev, view]);
  }, [viewSpec]);

  const applySavedView = useCallback((id: string) => {
    const view = savedViews.find(v => v.id === id);
    if (!view) return;

    const spec = cloneViewSpec(view.spec);
    const source =
      sources.find(s => s.analysis_uuid === spec.metric.analysis_uuid) ?? null;
    if (source) spec.metric.step = reconcileStep(source, spec.metric.step);
    // The metric list is not fetched again for the same analysis and step, so a
    // view saved without a metric name gets it here.
    if (source === selectedSource && spec.metric.step === selectedStep) {
      spec.metric.name = reconcileMetricName(metrics, spec.metric.name);
    }
    setViewSpec(spec);

    // Keep the pickers in step with the applied view (raw setters here: the
    // spec has already been replaced, so patching it again would be redundant).
    if (spec.structure.file) setSelectedStructureFile(spec.structure.file);
    setSelectedSource(source);
    setSelectedStep(spec.metric.step);
  }, [savedViews, sources, metrics, selectedSource, selectedStep]);

  const deleteSavedView = useCallback((id: string) => {
    setSavedViews(prev => prev.filter(v => v.id !== id));
  }, []);

  // Back to the default settings for what is shown: the pickers keep their
  // structure, analysis, step and metric, so the spec must keep them as well.
  const resetViewSpec = useCallback(() => {
    setViewSpec(prev => {
      const { analysis_uuid, step, name } = prev.metric;
      const kept = setSection(DEFAULT_VIEW_SPEC, 'structure', { file: prev.structure.file });
      return setSection(kept, 'metric', { analysis_uuid, step, name });
    });
  }, []);

  // Export functions. The ViewSpec is the payload, so the backend reproduces
  // exactly what is on screen.
  const exportPyMOL = useCallback(async () => {
    const { exportPyMOL } = await import('../lib/structureExport');
    await exportPyMOL(projectUuid, viewSpec);
  }, [projectUuid, viewSpec]);

  const exportChimeraX = useCallback(async () => {
    const { exportChimeraX } = await import('../lib/structureExport');
    await exportChimeraX(projectUuid, viewSpec);
  }, [projectUuid, viewSpec]);

  const exportCSV = useCallback(async () => {
    const { exportCSV } = await import('../lib/structureExport');
    await exportCSV(projectUuid, viewSpec);
  }, [projectUuid, viewSpec]);

  const exportPNG = useCallback(async () => {
    const { exportPNG } = await import('../lib/structureExport');
    await exportPNG(projectUuid, viewSpec);
  }, [projectUuid, viewSpec]);
  
  // Reset
  const reset = useCallback(() => {
    setStructureFiles([]);
    setSelectedStructureFile(null);
    setChains([]);
    setHasLabelNumbering(false);
    setSources([]);
    setSelectedSource(null);
    setSelectedStep(null);
    setMetrics([]);
    setMappedResidues([]);
    setMatchReport(null);
    setViewSpec(DEFAULT_VIEW_SPEC);
    setSavedViews([]);
    setIsSettingsLoaded(false);
    setSettingsError(null);
    setError(null);
  }, []);
  
  // Load initial data.
  // `loadSettings` is deliberately not a dependency here: its identity changes
  // whenever sources/metrics change, which re-ran this effect and re-fetched
  // the file list and sources endlessly (hundreds of requests per session).
  useEffect(() => {
    void loadStructureFiles();
    void loadSources();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadStructureFiles, loadSources]);

  // Settings need the analysis list in order to resolve the saved source, so
  // they load once it is known; didLoadSettings keeps it to a single run.
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  
  // Load metrics when source/step changes
  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);
  
  // Load mapping when metric/settings change
  useEffect(() => {
    loadMapping();
  }, [loadMapping]);
  
  return {
    // State
    structureFiles,
    selectedStructureFile,
    chains,
    hasLabelNumbering,
    models,
    sources,
    selectedSource,
    selectedStep,
    metrics,
    selectedMetric,
    mappedResidues,
    matchReport,
    comparisonMetricKey,
    comparisonMetric:
      metrics.find(metric => metric.key === comparisonMetricKey) ?? null,
    comparisonResidues,
    setComparisonMetricKey,
    isLoading,
    isAutoOffsetting,
    error,
    settings,
    viewSpec,
    savedViews,
    isSettingsLoaded,
    settingsError,
    
    // Actions
    loadStructureFiles,
    uploadStructureFile,
    fetchStructureFile,
    deleteStructureFile,
    setSelectedStructureFile: selectStructureFile,
    loadSources,
    setSelectedSource: selectSource,
    setSelectedStep: selectStep,
    loadMetrics,
    setSelectedMetric: selectMetric,
    loadMapping,
    setOffset,
    setChain,
    setNumbering,
    setModel,
    setAllChains,
    autoDetectOffset,
    setScale,
    setRangeMode,
    setManualRange,
    setPalette,
    setReverse,
    setNoDataStyle,
    setTransform,
    setRepresentation,
    setScene,
    setHighlight,
    loadSettings,
    saveSettings,
    saveCurrentView,
    applySavedView,
    deleteSavedView,
    resetViewSpec,
    exportPyMOL,
    exportChimeraX,
    exportCSV,
    exportPNG,
    reset,
  };
}