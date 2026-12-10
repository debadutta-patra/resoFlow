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
  ViewerSettingsUpdate,
  ValueTransform,
  RangeMode,
  NumberingMode,
  StructureChainInfo,
} from '../lib/structureViewer';
import { DEFAULT_VIEWER_SETTINGS, resolveTransform } from '../lib/structureViewer';

export interface UseStructureViewerState {
  // Files
  structureFiles: StructureFileInfo[];
  selectedStructureFile: string | null;
  /** Chains of the selected structure file (real data, not a guess). */
  chains: StructureChainInfo[];
  hasLabelNumbering: boolean;
  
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
  
  // UI State
  isLoading: boolean;
  error: string | null;
  
  // Settings (synced with backend)
  settings: ViewerSettings;
  isSettingsLoaded: boolean;
}

export interface UseStructureViewerActions {
  // File actions
  loadStructureFiles: () => Promise<void>;
  uploadStructureFile: (file: File) => Promise<void>;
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
  setAllChains: (all: boolean) => void;
  autoDetectOffset: () => Promise<void>;
  
  // View settings
  setScale: (scale: 'linear' | 'log' | 'rank') => void;
  setRangeMode: (mode: 'auto' | 'symmetric' | 'manual') => void;
  setManualRange: (min: number | null, max: number | null) => void;
  setPalette: (palette: string) => void;
  setReverse: (reverse: boolean) => void;
  setNoDataStyle: (style: 'thin_grey' | 'hidden') => void;
  setUseAbsForThickness: (use: boolean) => void;
  setColorBySignedValue: (use: boolean) => void;
  setTransform: (transform: ValueTransform | null) => void;
  
  // Persistence
  loadSettings: () => Promise<void>;
  saveSettings: () => Promise<void>;
  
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
  const [selectedStructureFile, setSelectedStructureFile] = useState<string | null>(null);
  const [chains, setChains] = useState<StructureChainInfo[]>([]);
  const [hasLabelNumbering, setHasLabelNumbering] = useState(false);
  
  const [sources, setSources] = useState<StructureSourceInfo[]>([]);
  const [selectedSource, setSelectedSource] = useState<StructureSourceInfo | null>(null);
  const [selectedStep, setSelectedStep] = useState<string | null>(null);
  
  const [metrics, setMetrics] = useState<MetricInfo[]>([]);
  const [selectedMetric, setSelectedMetric] = useState<MetricInfo | null>(null);
  
  const [mappedResidues, setMappedResidues] = useState<MappedResidue[]>([]);
  const [matchReport, setMatchReport] = useState<MatchReport | null>(null);
  
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const [settings, setSettings] = useState<ViewerSettings>(DEFAULT_VIEWER_SETTINGS);
  const [isSettingsLoaded, setIsSettingsLoaded] = useState(false);
  // Structure file we have already tried to auto-detect an offset for, so a
  // failed detection does not retry in a loop.
  const autoOffsetTriedFor = useRef<string | null>(null);
  // Persisted settings are applied exactly once at startup. Re-applying them
  // later would clobber an offset the user set or one that was auto-detected.
  const didLoadSettings = useRef(false);

  // Load viewer settings from backend
  const loadSettings = useCallback(async () => {
    if (didLoadSettings.current) return;
    // Wait until the analysis list is known so the saved source can be resolved.
    if (sources.length === 0) return;

    didLoadSettings.current = true;
    try {
      const response = await api.get(`/api/projects/${projectUuid}/structure/settings`);
      const backendSettings = response.data.settings;
      setSettings(prev => ({ ...prev, ...backendSettings }));
      // Sync local selections with loaded settings
      if (backendSettings.structure_file) setSelectedStructureFile(backendSettings.structure_file);
      if (backendSettings.analysis_uuid) {
        const src = sources.find(s => s.analysis_uuid === backendSettings.analysis_uuid);
        if (src) setSelectedSource(src);
      }
      if (backendSettings.step) setSelectedStep(backendSettings.step);
      if (backendSettings.metric_key) {
        const metric = metrics.find(m => m.key === backendSettings.metric_key);
        if (metric) setSelectedMetric(metric);
      }
    } catch (err) {
      didLoadSettings.current = false;
      console.warn('Failed to load viewer settings:', err);
    } finally {
      setIsSettingsLoaded(true);
    }
  }, [projectUuid, sources, metrics]);
  
  // Keep the latest values in a ref so saveSettings never goes stale and can
  // stay stable (an unstable callback would retrigger the autosave effect).
  const saveStateRef = useRef({
    settings,
    selectedStructureFile,
    selectedSource,
    selectedStep,
    selectedMetric,
  });
  saveStateRef.current = {
    settings,
    selectedStructureFile,
    selectedSource,
    selectedStep,
    selectedMetric,
  };

  // Save viewer settings to backend
  const saveSettings = useCallback(async () => {
    const current = saveStateRef.current;
    const update: ViewerSettingsUpdate = {
      structure_file: current.selectedStructureFile,
      analysis_uuid: current.selectedSource?.analysis_uuid || null,
      step: current.selectedStep,
      metric_key: current.selectedMetric?.key || null,
      chain: current.settings.chain,
      numbering: current.settings.numbering,
      offset: current.settings.offset,
      all_chains: current.settings.all_chains,
      scale: current.settings.scale,
      range_mode: current.settings.range_mode,
      manual_min: current.settings.manual_min,
      manual_max: current.settings.manual_max,
      palette: current.settings.palette,
      reverse: current.settings.reverse,
      no_data_style: current.settings.no_data_style,
      use_abs_for_thickness: current.settings.use_abs_for_thickness,
      color_by_signed_value: current.settings.color_by_signed_value,
      transform: current.settings.transform,
    };

    try {
      await api.patch(`/api/projects/${projectUuid}/structure/settings`, update);
      // Intentionally do NOT setSettings here: local state already holds these
      // values, and writing them back changes the object identity, which used
      // to retrigger this effect in an endless save loop.
    } catch (err) {
      console.error('Failed to save viewer settings:', err);
      throw err;
    }
  }, [projectUuid]);
  
  // Auto-save settings when they change (debounced)
  useEffect(() => {
    if (isSettingsLoaded) {
      const timer = setTimeout(() => {
        saveSettings().catch(console.error);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isSettingsLoaded, settings, selectedStructureFile, selectedSource, selectedStep, selectedMetric, saveSettings]);
  
  // Load structure files
  const loadStructureFiles = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await api.get(`/api/projects/${projectUuid}/structure/files`);
      setStructureFiles(response.data.files);
    } catch (err) {
      setError('Failed to load structure files');
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }, [projectUuid]);

  // Load the chains of the selected structure file. Falls back to an empty
  // list, in which case the chain picker keeps the current selection.
  const loadChains = useCallback(async (filename: string | null) => {
    if (!filename) {
      setChains([]);
      setHasLabelNumbering(false);
      return;
    }
    const basename = filename.split('/').pop() as string;
    try {
      const response = await api.get(
        `/api/projects/${projectUuid}/structure/files/${encodeURIComponent(basename)}/chains`
      );
      setChains(response.data.chains || []);
      setHasLabelNumbering(Boolean(response.data.has_label_numbering));
    } catch (err) {
      console.warn('Failed to load structure chains', err);
      setChains([]);
      setHasLabelNumbering(false);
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
      setSettings(prev => ({ ...prev, chain: chains[0].id }));
    }
    // A label-numbered view is meaningless without label ids: drop back to auth
    // (the backend does the same and reports numbering_fallback).
    if (!hasLabelNumbering && settings.numbering === 'label') {
      setSettings(prev => ({ ...prev, numbering: 'auth' }));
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
      setSelectedStructureFile(response.data.filename);
    } catch (err: any) {
      const errMsg = err.response?.data?.detail || err.message || 'Failed to upload structure file';
      setError(errMsg);
      console.error('Upload failed:', err.response?.data || err);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [projectUuid]);
  
  // Delete structure file
  const deleteStructureFile = useCallback(async (filename: string) => {
    try {
      await api.delete(`/api/projects/${projectUuid}/structure/files/${filename}`);
      setStructureFiles(prev => prev.filter(f => f.filename !== filename));
      if (selectedStructureFile === filename) {
        setSelectedStructureFile(null);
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
    if (!selectedSource || !selectedStep) {
      setMetrics([]);
      setSelectedMetric(null);
      return;
    }
    try {
      const response = await api.get(
        `/api/projects/${projectUuid}/structure/metrics`,
        { params: { analysis_uuid: selectedSource.analysis_uuid, step: selectedStep } }
      );
      const metricList = response.data.metrics;
      setMetrics(metricList);
      // Auto-select default metric
      const defaultMetric = metricList.find((m: MetricInfo) => m.is_default) || metricList[0] || null;
      setSelectedMetric(defaultMetric);
    } catch (err) {
      setError('Failed to load metrics');
      console.error(err);
      setMetrics([]);
      setSelectedMetric(null);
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
            }
          );
          const detected = autoResp.data?.offset;
          if (typeof detected === 'number' && detected !== settings.offset) {
            setSettings(prev => ({ ...prev, offset: detected }));
          }
        } catch (autoErr) {
          console.warn('Auto-offset detection failed', autoErr);
        }
      }
    } catch (err) {
      setError('Failed to load residue mapping');
      console.error(err);
      setMappedResidues([]);
      setMatchReport(null);
    } finally {
      setIsLoading(false);
    }
    // Only the fields that change the request should refetch the mapping:
    // palette, range and other presentation settings do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectUuid, selectedSource, selectedStep, selectedMetric, selectedStructureFile, settings.chain, settings.numbering, settings.offset, settings.all_chains, projectSequence]);
  
  // Auto-detect offset
  const autoDetectOffset = useCallback(async () => {
    if (!selectedSource || !selectedStep) return;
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
        }
      );
      setSettings(prev => ({ ...prev, offset: response.data.offset }));
    } catch (err) {
      setError('Auto-offset detection failed');
      console.error(err);
    }
  }, [projectUuid, selectedSource, selectedStep, settings.chain, settings.numbering, projectSequence, selectedStructureFile]);
  
  // Setters that trigger mapping reload
  const setOffset = useCallback((offset: number) => {
    setSettings(prev => ({ ...prev, offset }));
  }, []);
  
  const setChain = useCallback((chain: string) => {
    setSettings(prev => ({ ...prev, chain }));
  }, []);

  const setNumbering = useCallback((numbering: NumberingMode) => {
    setSettings(prev => ({ ...prev, numbering }));
  }, []);
  
  const setAllChains = useCallback((all: boolean) => {
    setSettings(prev => ({ ...prev, all_chains: all }));
  }, []);
  
  const setScale = useCallback((scale: 'linear' | 'log' | 'rank') => {
    setSettings(prev => ({ ...prev, scale }));
  }, []);
  
  const setRangeMode = useCallback((mode: RangeMode) => {
    setSettings(prev => ({ ...prev, range_mode: mode }));
  }, []);
  
  const setManualRange = useCallback((min: number | null, max: number | null) => {
    setSettings(prev => ({ ...prev, manual_min: min, manual_max: max }));
  }, []);
  
  const setPalette = useCallback((palette: string) => {
    setSettings(prev => ({ ...prev, palette }));
  }, []);

  const setReverse = useCallback((reverse: boolean) => {
    setSettings(prev => ({ ...prev, reverse }));
  }, []);
  
  const setNoDataStyle = useCallback((style: 'thin_grey' | 'hidden') => {
    setSettings(prev => ({ ...prev, no_data_style: style }));
  }, []);
  
  const setUseAbsForThickness = useCallback((use: boolean) => {
    setSettings(prev => ({ ...prev, use_abs_for_thickness: use }));
  }, []);
  
  const setColorBySignedValue = useCallback((use: boolean) => {
    setSettings(prev => ({ ...prev, color_by_signed_value: use }));
  }, []);

  /**
   * Set the Signed / |abs| presentation explicitly. Passing `null` restores
   * the automatic choice derived from the metric.
   */
  const setTransform = useCallback((transform: ValueTransform | null) => {
    setSettings(prev => ({ ...prev, transform }));
  }, []);
  
  // Export functions
  const exportPyMOL = useCallback(async () => {
    const { exportPyMOL } = await import('../lib/structureExport');
    await exportPyMOL(projectUuid, settings, selectedMetric);
  }, [projectUuid, settings, selectedMetric]);
  
  const exportChimeraX = useCallback(async () => {
    const { exportChimeraX } = await import('../lib/structureExport');
    await exportChimeraX(projectUuid, settings, selectedMetric);
  }, [projectUuid, settings, selectedMetric]);
  
  const exportCSV = useCallback(async () => {
    const { exportCSV } = await import('../lib/structureExport');
    await exportCSV(projectUuid, settings, selectedMetric);
  }, [projectUuid, settings, selectedMetric]);
  
  const exportPNG = useCallback(async () => {
    const { exportPNG } = await import('../lib/structureExport');
    await exportPNG(projectUuid, settings, selectedMetric);
  }, [projectUuid, settings, selectedMetric]);
  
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
    setSelectedMetric(null);
    setMappedResidues([]);
    setMatchReport(null);
    setSettings(DEFAULT_VIEWER_SETTINGS);
    setIsSettingsLoaded(false);
    setError(null);
  }, []);
  
  // Load initial data
  useEffect(() => {
    loadStructureFiles();
    loadSources();
    loadSettings();
  }, [loadStructureFiles, loadSources, loadSettings]);

  // Resolve `transform` against the selected metric once, so the 3D view, the
  // chart, the table and the export payloads all see the same concrete value.
  const effectiveSettings = useMemo<ViewerSettings>(
    () => ({ ...settings, transform: resolveTransform(settings, selectedMetric) }),
    [settings, selectedMetric]
  );
  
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
    sources,
    selectedSource,
    selectedStep,
    metrics,
    selectedMetric,
    mappedResidues,
    matchReport,
    isLoading,
    error,
    settings: effectiveSettings,
    isSettingsLoaded,
    
    // Actions
    loadStructureFiles,
    uploadStructureFile,
    deleteStructureFile,
    setSelectedStructureFile,
    loadSources,
    setSelectedSource,
    setSelectedStep,
    loadMetrics,
    setSelectedMetric,
    loadMapping,
    setOffset,
    setChain,
    setNumbering,
    setAllChains,
    autoDetectOffset,
    setScale,
    setRangeMode,
    setManualRange,
    setPalette,
    setReverse,
    setNoDataStyle,
    setUseAbsForThickness,
    setColorBySignedValue,
    setTransform,
    loadSettings,
    saveSettings,
    exportPyMOL,
    exportChimeraX,
    exportCSV,
    exportPNG,
    reset,
  };
}