/**
 * Structure Viewer - Main orchestrator component.
 * Combines 3D viewer, bar chart, residue table, and controls.
 */

import React, { useState, useCallback, Suspense, useRef } from 'react';
import { MetricBarChart } from './MetricBarChart';
import { ResidueTable } from './ResidueTable';
import { MappingControls } from './MappingControls';
import { ColorControls } from './ColorControls';
import { ViewControls } from './ViewControls';
import { SavedViews } from './SavedViews';
import { ResidueHoverCard } from './ResidueHoverCard';
import { SequenceTrack } from './SequenceTrack';
import { ExportMenu } from './ExportMenu';
import { useStepInLink } from '../../hooks/useStepInLink';
import { useStructureViewer } from '../../hooks/useStructureViewer';
import type { MappedResidue } from '../../lib/structureViewer';
import type { Structure3DHandle } from './Structure3D';
import type { CameraSpec } from '../../lib/viewSpec';
import ModalDialog from '../ModalDialog';
import { isComposing } from '../../lib/composing';

const LazyStructure3DComponent = React.lazy(() => 
  import('./Structure3D').then(mod => ({ default: mod.Structure3D }))
);

export const StructureViewer: React.FC<{ projectUuid: string }> = ({ projectUuid }) => {
  const {
    // Files
    structureFiles,
    selectedStructureFile,
    chains,
    hasLabelNumbering,
    models,
    uploadStructureFile,
    fetchStructureFile,
    deleteStructureFile,
    setSelectedStructureFile,
    
    // Sources
    sources,
    selectedSource,
    setSelectedSource,
    selectedStep,
    setSelectedStep,
    
    // Metrics
    metrics,
    selectedMetric,
    setSelectedMetric,
    
    // Mapping
    mappedResidues,
    matchReport,
    comparisonMetricKey,
    comparisonMetric,
    comparisonResidues,
    setComparisonMetricKey,
    
    // State
    isAutoOffsetting,
    error,
    settingsError,
    loadSettings,
    
    // Settings
    settings,
    viewSpec,
    setOffset,
    setChain,
    setNumbering,
    setModel,
    setAllChains,
    autoDetectOffset,
    setTransform,
    setRepresentation,
    setScene,
    setHighlight,
    savedViews,
    saveCurrentView,
    applySavedView,
    deleteSavedView,
    setPalette,
    setReverse,
    setRangeMode,
    setManualRange,
    setScale,
    setNoDataStyle,
    
    // Saved views
    resetViewSpec,

    // Exports
  } = useStructureViewer(projectUuid);

  // The hook already resolved `transform` against the selected metric.
  const transform = settings.transform ?? 'abs';
  
  // UI State
  const [highlightedResidue, setHighlightedResidue] = useState<MappedResidue | null>(null);
  const [selectedResidue, setSelectedResidue] = useState<MappedResidue | null>(null);
  const [showFileUpload, setShowFileUpload] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [showFetch, setShowFetch] = useState(false);
  const [fetchSource, setFetchSource] = useState<'rcsb' | 'alphafold'>('rcsb');
  const [fetchId, setFetchId] = useState('');
  const [isFetching, setIsFetching] = useState(false);
  const [activeTab, setActiveTab] = useStepInLink<'viewer' | 'table' | 'both'>(['viewer', 'table', 'both'], 'both');

  // Imperative handle from Structure3D, used for client-side PNG export.
  const viewerHandleRef = useRef<Structure3DHandle | null>(null);
  const handleViewerReady = useCallback((handle: Structure3DHandle) => {
    viewerHandleRef.current = handle;
  }, []);

  // Comparison pane: its own viewer, with the camera mirrored between them.
  const compareHandleRef = useRef<Structure3DHandle | null>(null);
  const handleCompareReady = useCallback((handle: Structure3DHandle) => {
    compareHandleRef.current = handle;
  }, []);
  // Which pane is being driven by a sync, so an applied pose is not echoed back.
  const syncingPaneRef = useRef<'main' | 'compare' | null>(null);

  const syncCamera = useCallback((from: 'main' | 'compare', camera: CameraSpec) => {
    if (syncingPaneRef.current === from) return;
    const target = from === 'main' ? compareHandleRef : viewerHandleRef;
    if (!target.current) return;
    syncingPaneRef.current = from === 'main' ? 'compare' : 'main';
    target.current.applyCamera(camera);
    window.requestAnimationFrame(() => {
      syncingPaneRef.current = null;
    });
  }, []);

  const handleMainCameraMove = useCallback(
    (camera: CameraSpec) => syncCamera('main', camera),
    [syncCamera]
  );
  const handleCompareCameraMove = useCallback(
    (camera: CameraSpec) => syncCamera('compare', camera),
    [syncCamera]
  );

  const comparisonActive = Boolean(comparisonMetricKey && comparisonMetric);
  
  // Handle file upload
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setUploadedFile(file);
    }
  };
  
  const handleUpload = async () => {
    if (!uploadedFile) return;
    try {
      await uploadStructureFile(uploadedFile);
      setShowFileUpload(false);
      setUploadedFile(null);
    } catch (err) {
      // Error handled in hook
    }
  };
  
  // Selecting in the table or the chart frames the residue in the 3D view.
  const selectResidue = useCallback((residue: MappedResidue | null) => {
    setSelectedResidue(residue);
    if (residue) viewerHandleRef.current?.focusResidue(residue);
  }, []);

  const handleRowClick = selectResidue;

  // Camera: read the live pose into the spec, or drop it and re-frame.
  const handleRememberCamera = useCallback(() => {
    const camera = viewerHandleRef.current?.getCamera();
    if (camera) setScene({ camera });
  }, [setScene]);

  const handleResetCamera = useCallback(() => {
    viewerHandleRef.current?.resetCamera();
    setScene({ camera: null });
  }, [setScene]);

  const handleResetView = useCallback(() => {
    viewerHandleRef.current?.resetCamera();
    resetViewSpec();
  }, [resetViewSpec]);
  
  // A stored structure named after an RCSB entry (9jmt.cif) knows its PDB id,
  // which is the natural default when re-fetching.
  const chainInfo = chains.find(c => c.id === settings.chain);
  const chainRange =
    settings.numbering === 'label' ? chainInfo?.label_range : chainInfo?.auth_range;

  const selectedFilename = selectedStructureFile?.split('/').pop() ?? null;
  const selectedFileInfo = structureFiles.find(
    f => f.filename === selectedFilename || f.path === selectedStructureFile
  );
  const availablePdbId = selectedFileInfo?.source_id ?? '';

  const openFetchModal = () => {
    setFetchId(availablePdbId);
    setFetchSource(selectedFileInfo?.source === 'alphafold' ? 'alphafold' : 'rcsb');
    setShowFetch(true);
  };

  const handleFetch = async () => {
    if (!fetchId.trim()) return;
    setIsFetching(true);
    try {
      await fetchStructureFile(fetchSource, fetchId.trim());
      setShowFetch(false);
      setFetchId('');
    } catch {
      // Error is surfaced by the hook.
    } finally {
      setIsFetching(false);
    }
  };

  // Get structure file URL (dedicated authenticated download endpoint;
  // /api/fs/read is confined to the configured browse roots and would 403).
  const structureFilename = selectedFilename;
  const structureFileUrl = structureFilename
    ? `/api/projects/${projectUuid}/structure/files/${encodeURIComponent(structureFilename)}`
    : '';
  
  return (
    <div className="h-full flex flex-col">
      {/* Header with file upload and source selection */}
      <div className="flex-none bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            {/* Structure File */}
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-900 dark:text-slate-200">Structure:</label>
              <select
                value={selectedStructureFile || ''}
                onChange={e => setSelectedStructureFile(e.target.value || null)}
                className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500 min-w-[200px]"
              >
                <option value="">Select structure file...</option>
                {structureFiles.map(f => (
                  <option key={f.filename} value={f.path}>
                    {f.filename} ({f.format.toUpperCase()})
                    {f.source_id ? ` \u00b7 PDB ${f.source_id}` : ''}
                  </option>
                ))}
              </select>
              {selectedStructureFile && (
                <button
                  onClick={() => deleteStructureFile(selectedStructureFile!)}
                  className="p-1.5 text-slate-900 dark:text-slate-200 hover:text-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20"
                  title="Delete structure file"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v12m-6 0h14m0 0l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v12M9 7h6m0 0l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v12M9 7h6m0 0l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v12M9 7h6" />
                  </svg>
                </button>
              )}
              <button
                onClick={() => setShowFileUpload(true)}
                className="px-3 py-2 text-sm font-medium text-indigo-800 dark:text-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50"
              >
                Upload
              </button>
              <button
                onClick={openFetchModal}
                title={
                  availablePdbId
                    ? `Fetch a structure by id (${availablePdbId} is available for this file)`
                    : 'Fetch a structure from RCSB or AlphaFold by id'
                }
                className="px-3 py-2 text-sm font-medium text-indigo-800 dark:text-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50"
              >
                Fetch
              </button>
            </div>
            
            {/* Source Analysis */}
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-900 dark:text-slate-200">Analysis:</label>
              <select
                value={selectedSource?.analysis_uuid || ''}
                onChange={e => {
                  const uuid = e.target.value;
                  const src = sources.find(s => s.analysis_uuid === uuid);
                  setSelectedSource(src || null);
                }}
                className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500 min-w-[200px]"
              >
                <option value="">Select analysis...</option>
                {sources.map(s => (
                  <option key={s.analysis_uuid} value={s.analysis_uuid}>
                    {s.name} ({s.analysis_type})
                  </option>
                ))}
              </select>
            </div>
            
            {/* Step */}
            {selectedSource && selectedSource.steps.length > 0 && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-900 dark:text-slate-200">Step:</label>
                <select
                  value={selectedStep || ''}
                  onChange={e => setSelectedStep(e.target.value || null)}
                  className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
                >
                  {selectedSource.steps.map(step => (
                    <option key={step.name} value={step.name}>
                      {step.name} {step.is_primary && '(primary)'}
                    </option>
                  ))}
                </select>
              </div>
            )}
            
            {/* Metric */}
            {metrics.length > 0 && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-900 dark:text-slate-200">Metric:</label>
                <select
                  value={selectedMetric?.key || ''}
                  onChange={e => {
                    const key = e.target.value;
                    const metric = metrics.find(m => m.key === key);
                    setSelectedMetric(metric || null);
                  }}
                  className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500 min-w-[200px]"
                >
                  {metrics.map(m => (
                    <option key={m.key} value={m.key}>
                      {m.label} {m.scope === 'global_shared' && '(global)'} {m.scope === 'fixed' && '(fixed)'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Comparison pane: same mapping, second metric */}
            {metrics.length > 1 && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-900 dark:text-slate-200">
                  Compare with:
                </label>
                <select
                  value={comparisonMetricKey ?? ''}
                  onChange={e => setComparisonMetricKey(e.target.value || null)}
                  className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">Off</option>
                  {metrics
                    .filter(metric => metric.key !== selectedMetric?.key)
                    .map(metric => (
                      <option key={metric.key} value={metric.key}>
                        {metric.label}
                      </option>
                    ))}
                </select>
              </div>
            )}

            {/* Signed / |abs| — only meaningful for metrics that can be negative */}
            {selectedMetric?.signed && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-900 dark:text-slate-200">Values:</label>
                <div
                  role="group"
                  aria-label="Metric value transform"
                  className="flex rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden"
                >
                  <button
                    onClick={() => setTransform('signed')}
                    aria-pressed={transform === 'signed'}
                    title="Keep the sign and use a diverging colour scale centred on zero"
                    className={`px-3 py-2 text-sm font-medium transition-colors ${
                      transform === 'signed'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    Signed
                  </button>
                  <button
                    onClick={() => setTransform('abs')}
                    aria-pressed={transform === 'abs'}
                    title="Plot the magnitude and use a sequential colour scale"
                    className={`px-3 py-2 text-sm font-medium transition-colors border-l border-slate-300 dark:border-slate-600 ${
                      transform === 'abs'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    |abs|
                  </button>
                </div>
                {transform === 'signed' && !selectedMetric.sign_defined && (
                  <span
                    className="text-xs text-amber-800 dark:text-amber-400"
                    title="ChemEx cannot determine the sign of this shift, so the direction shown is arbitrary"
                  >
                    sign undefined
                  </span>
                )}
              </div>
            )}
          </div>
          
          {/* View Controls */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
            <button
              onClick={() => setActiveTab('viewer')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${activeTab === 'viewer' ? 'bg-blue-600 dark:bg-indigo-600 text-white shadow-sm' : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`}
            >
              3D Viewer
            </button>
            <button
              onClick={() => setActiveTab('table')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${activeTab === 'table' ? 'bg-blue-600 dark:bg-indigo-600 text-white shadow-sm' : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Table
            </button>
            <button
              onClick={() => setActiveTab('both')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${activeTab === 'both' ? 'bg-blue-600 dark:bg-indigo-600 text-white shadow-sm' : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`}
            >
              Both
            </button>
          </div>
        </div>
        
        {error && (
          <div className="p-3 text-sm text-red-600 dark:text-red-500 bg-red-50 dark:bg-red-900/30 rounded-lg">
            {error}
          </div>
        )}

        {settingsError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-900/30 rounded-lg"
          >
            <div className="space-y-1">
              <p>{settingsError}</p>
              <p>
                Changes are not saved until it is loaded. Loading it again keeps what you have
                chosen since.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadSettings()}
              className="px-3 py-1.5 text-sm font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-lg hover:bg-red-100 dark:hover:bg-slate-800"
            >
              Load again
            </button>
          </div>
        )}
      </div>
      
      {/* File Upload Modal */}
      {showFileUpload && (
        <ModalDialog
          aria-labelledby="upload-structure-title"
          onClose={() => { setShowFileUpload(false); setUploadedFile(null); }}
          className="bg-white dark:bg-slate-800 rounded-xl p-6 max-w-md"
        >
          <h3 id="upload-structure-title" className="text-lg font-semibold mb-4">Upload Structure File</h3>
          <input
            type="file"
            accept=".pdb,.ent,.cif,.mmcif,.bcif"
            onChange={handleFileSelect}
            className="w-full mb-4 p-2 border border-slate-300 dark:border-slate-600 rounded-lg"
          />
          {uploadedFile && (
            <p className="text-sm text-slate-900 dark:text-slate-200 mb-4">
              Selected: {uploadedFile.name} ({(uploadedFile.size / 1024).toFixed(1)} KB)
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button
              onClick={() => { setShowFileUpload(false); setUploadedFile(null); }}
              className="px-4 py-2 text-sm text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              onClick={handleUpload}
              disabled={!uploadedFile}
              className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50"
            >
              Upload
            </button>
          </div>
        </ModalDialog>
      )}
      
      {/* Fetch-from-database modal */}
      {showFetch && (
        <ModalDialog
          aria-labelledby="fetch-structure-title"
          onClose={() => setShowFetch(false)}
          className="bg-white dark:bg-slate-800 rounded-xl p-6 max-w-md space-y-4"
        >
          <div>
            <h3 id="fetch-structure-title" className="text-lg font-semibold text-slate-900 dark:text-white">
              Fetch a structure
            </h3>
            <p className="text-xs text-slate-900 dark:text-slate-200 mt-1">
              The file is downloaded into this project's <code>structures/</code> folder, so it
              travels with the project.
            </p>
          </div>

          <div>
            <label
              htmlFor="fetch-source"
              className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
            >
              Source
            </label>
            <select
              id="fetch-source"
              value={fetchSource}
              onChange={e => setFetchSource(e.target.value as 'rcsb' | 'alphafold')}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
            >
              <option value="rcsb">RCSB PDB (entry id)</option>
              <option value="alphafold">AlphaFold DB (UniProt accession)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="fetch-id"
              className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
            >
              {fetchSource === 'rcsb' ? 'PDB ID' : 'UniProt accession'}
            </label>
            <input
              id="fetch-id"
              data-autofocus
              type="text"
              value={fetchId}
              onChange={e => setFetchId(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !isComposing(e)) handleFetch();
              }}
              placeholder={fetchSource === 'rcsb' ? '9jmt' : 'P12345'}
              className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
            />
            {availablePdbId && (
              <p className="mt-1 text-xs text-slate-900 dark:text-slate-200">
                Available for this project: <span className="font-mono">{availablePdbId}</span>
              </p>
            )}
          </div>

          <div className="flex justify-end gap-3">
            <button
              onClick={() => setShowFetch(false)}
              className="px-4 py-2 text-sm text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              onClick={handleFetch}
              disabled={!fetchId.trim() || isFetching}
              className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50"
            >
              {isFetching ? 'Fetching...' : 'Fetch'}
            </button>
          </div>
        </ModalDialog>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-hidden flex" style={{ minHeight: 0 }}>
        {/* Left Panel: 3D Viewer + Bar Chart */}
        {(activeTab === 'viewer' || activeTab === 'both') && (
          <div className={`${activeTab === 'both' ? 'w-1/2' : 'w-full'} h-full flex flex-col overflow-hidden`}>
            {/* 3D Viewer */}
            <div className="flex-1 relative min-h-0">
              {/* The model is shown whenever a structure is selected, even with
                  no mapped residues: a failed mapping should not hide the
                  structure you need in order to fix the offset. */}
              {structureFileUrl ? (
                <Suspense fallback={
                  <div className="flex items-center justify-center h-full">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
                  </div>
                }>
                  <div
                    className={
                      comparisonActive
                        ? 'grid grid-cols-2 gap-1 h-full'
                        : 'h-full'
                    }
                  >
                    {/* h-full matters: the Mol* root is height:100% and an
                        auto-height wrapper collapses it to nothing. */}
                    <div className="relative h-full min-h-0 min-w-0">
                      {comparisonActive && (
                        <span
                          data-testid="pane-label"
                          className="absolute top-2 left-2 z-10 rounded bg-white/90 dark:bg-slate-900/85 px-2 py-0.5 text-[11px] font-medium text-slate-900 dark:text-slate-200 shadow-sm"
                        >
                          {selectedMetric?.label ?? 'main'}
                        </span>
                      )}
                      <LazyStructure3DComponent
                        structureFileUrl={structureFileUrl}
                        mappedResidues={mappedResidues}
                        settings={settings}
                        viewSpec={viewSpec}
                        metricLabel={selectedMetric?.label ?? ''}
                        metricUnit={selectedMetric?.unit ?? ''}
                        onResidueHover={setHighlightedResidue}
                        onResidueClick={setSelectedResidue}
                        highlightedResidue={highlightedResidue}
                        selectedResidue={selectedResidue}
                        onReady={handleViewerReady}
                        onCameraMove={comparisonActive ? handleMainCameraMove : undefined}
                      />
                    </div>

                    {comparisonActive && (
                      <div className="relative h-full min-h-0 min-w-0">
                        <span
                          data-testid="pane-label"
                          className="absolute top-2 left-2 z-10 rounded bg-white/90 dark:bg-slate-900/85 px-2 py-0.5 text-[11px] font-medium text-slate-900 dark:text-slate-200 shadow-sm"
                        >
                          {comparisonMetric?.label ?? 'comparison'}
                        </span>
                        <LazyStructure3DComponent
                          structureFileUrl={structureFileUrl}
                          mappedResidues={comparisonResidues}
                          settings={settings}
                          viewSpec={viewSpec}
                          metricLabel={comparisonMetric?.label ?? ''}
                          metricUnit={comparisonMetric?.unit ?? ''}
                          onResidueHover={setHighlightedResidue}
                          onResidueClick={setSelectedResidue}
                          highlightedResidue={highlightedResidue}
                          selectedResidue={selectedResidue}
                          onReady={handleCompareReady}
                          onCameraMove={handleCompareCameraMove}
                        />
                      </div>
                    )}
                  </div>
                </Suspense>
              ) : (
                <div className="flex items-center justify-center h-full p-6 text-slate-900 dark:text-slate-200">
                  <div className="text-center max-w-sm space-y-4">
                    <div className="w-16 h-16 mx-auto rounded-2xl bg-blue-50 dark:bg-indigo-950/60 border border-blue-200/80 dark:border-indigo-800/60 flex items-center justify-center text-blue-600 dark:text-indigo-400">
                      <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6} d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zm0 0v9m8-4.5L12 12m-8-4.5L12 12" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-base font-semibold text-slate-900 dark:text-white">Select a structure file</p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                        Upload a PDB/mmCIF file or fetch a structure from RCSB PDB / AlphaFold DB to map NMR relaxation metrics in 3D.
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setShowFileUpload(true)}
                        className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 dark:bg-indigo-600 hover:bg-blue-700 dark:hover:bg-indigo-700 text-white shadow-sm transition-colors"
                      >
                        Upload PDB / mmCIF
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowFetch(true)}
                        className="px-3.5 py-2 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition-colors"
                      >
                        Fetch PDB / AF
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {/* Hover / selection card: the hovered residue wins, the
                  selected one stays visible after a click. */}
              {(highlightedResidue || selectedResidue) && selectedMetric && (
                <div className="absolute top-3 right-3 z-20">
                  <ResidueHoverCard
                    residue={(highlightedResidue || selectedResidue) as MappedResidue}
                    metricLabel={selectedMetric.label}
                    metricUnit={selectedMetric.unit}
                    analysisHref={
                      selectedSource
                        ? `/projects/${projectUuid}/analysis/${selectedSource.analysis_uuid}`
                        : null
                    }
                    hovered={Boolean(highlightedResidue)}
                  />
                </div>
              )}
            </div>

            {/* Sequence track: coverage along the chain, linked to the selection */}
            {selectedMetric && mappedResidues.length > 0 && (
              <div className="flex-none border-t border-slate-200 dark:border-slate-700 px-3 py-2">
                <SequenceTrack
                  residues={mappedResidues}
                  settings={settings}
                  chain={settings.chain}
                  chainAuthRange={chainRange}
                  highlightedResidue={highlightedResidue}
                  selectedResidue={selectedResidue}
                  onHover={setHighlightedResidue}
                  onClick={selectResidue}
                />
              </div>
            )}
            
            {/* Metric Bar Chart */}
            {selectedMetric && mappedResidues.length > 0 && (
              <div className="flex-none h-64 border-t border-slate-200 dark:border-slate-700">
                <MetricBarChart
                  residues={mappedResidues}
                  settings={settings}
                  metricLabel={selectedMetric.label}
                  metricUnit={selectedMetric.unit}
                  highlightedResidue={highlightedResidue}
                  selectedResidue={selectedResidue}
                  onHover={setHighlightedResidue}
                  onClick={selectResidue}
                />
              </div>
            )}
          </div>
        )}
        
        {/* Right Panel: one scrollable stack, so every control card is
            reachable no matter how short the window is. */}
        {(activeTab === 'table' || activeTab === 'both') && (
          <div className={`${activeTab === 'both' ? 'w-1/2' : 'w-full'} h-full overflow-y-auto border-l border-slate-200 dark:border-slate-700`}>
            <div className="p-3 space-y-3">
              <ResidueTable
                residues={mappedResidues}
                settings={settings}
                highlightedResidue={highlightedResidue}
                selectedResidue={selectedResidue}
                onHover={setHighlightedResidue}
                onClick={setSelectedResidue}
                onRowClick={handleRowClick}
              />

              <ColorControls
                settings={settings}
                residues={mappedResidues}
                onPaletteChange={setPalette}
                onReverseChange={setReverse}
                onRangeModeChange={setRangeMode}
                onManualRangeChange={setManualRange}
                onScaleChange={setScale}
                onNoDataStyleChange={setNoDataStyle}
              />

              <ViewControls
                viewSpec={viewSpec}
                onRepresentationChange={setRepresentation}
                onSceneChange={setScene}
                onRememberCamera={handleRememberCamera}
                onResetCamera={handleResetCamera}
                onHighlightChange={setHighlight}
              />

              <SavedViews
                savedViews={savedViews}
                loadFailed={settingsError !== null}
                onSave={saveCurrentView}
                onApply={applySavedView}
                onDelete={deleteSavedView}
                onReset={handleResetView}
              />

              <MappingControls
                settings={settings}
                matchReport={matchReport}
                chains={chains}
                hasLabelNumbering={hasLabelNumbering}
                models={models}
                onModelChange={setModel}
                residues={mappedResidues}
                onChainChange={setChain}
                onNumberingChange={setNumbering}
                onOffsetChange={setOffset}
                onAllChainsChange={setAllChains}
                onAutoOffset={autoDetectOffset}
                isAutoOffsetLoading={isAutoOffsetting}
              />

              <ExportMenu
                viewSpec={viewSpec}
                projectUuid={projectUuid}
                pngExporter={viewerHandleRef}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default StructureViewer;