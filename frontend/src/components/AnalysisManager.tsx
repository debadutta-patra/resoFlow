import React, { useEffect, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useAnalysisIcons } from '../hooks/useAnalysisIcons';
import { togglePlaneExclusion } from '../lib/relaxationExclusions';
import api from '../services/api';
import { RelaxationHeader } from './relaxation/RelaxationHeader';
import { RelaxationInfoTab } from './relaxation/RelaxationInfoTab';
import { RelaxationLogTab } from './relaxation/RelaxationLogTab';
import { RelaxationParamsTab } from './relaxation/RelaxationParamsTab';
import { RelaxationResultsTab } from './relaxation/RelaxationResultsTab';
import { RerunDialog } from './relaxation/RerunDialog';
import type {
  PeakResult,
  RatePlotErrorType,
  RelaxationAnalysis,
  RelaxationResults,
  RelaxationSpectrum,
} from './relaxation/types';

interface AnalysisManagerProps {
  analysis: RelaxationAnalysis;
  projectUuid: string;
  availableSpectra: RelaxationSpectrum[];
  onStatusChange?: (status: string) => void;
  onDelete?: () => void;
  onClose?: () => void; // Added for the X button in the provided snippet
}

const AnalysisManager: React.FC<AnalysisManagerProps> = ({ 
  analysis, 
  projectUuid, 
  availableSpectra,
  onStatusChange,
  onDelete,
  onClose
}) => {
  const { atomSpinIcon, peakFittingIcon, fitParametersIcon, terminalLogsIcon } = useAnalysisIcons();

  const [activeTab, setActiveTab] = useState<'info' | 'params' | 'results' | 'log'>('info');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => localStorage.getItem('resoFlow_sidebar_collapsed') === 'true');
  const [currentAnalysis, setCurrentAnalysis] = useState<RelaxationAnalysis>(analysis);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<RelaxationResults | null>(null);
  const [selectedPeak, setSelectedPeak] = useState<PeakResult | null>(null);
  const [workers, setWorkers] = useState(1);
  const [noiseModel, setNoiseModel] = useState<string>('lineshape');
  const [uncertaintyMethod, setUncertaintyMethod] = useState<string>('covariance');
  const [nSamples, setNSamples] = useState<number>(500);
  const [seed, setSeed] = useState<number | undefined>(undefined);
  const [excludedPlanes, setExcludedPlanes] = useState<Record<number, number[]>>({});
  const [planeTimes, setPlaneTimes] = useState<Record<number, number[]>>({});
  const [planeTimesError, setPlaneTimesError] = useState<string>('');
  const [plotColor, setPlotColor] = useState('#f43f5e'); // Fit color (rose-500)
  const [observedColor, setObservedColor] = useState('#6366f1'); // Observed color (indigo-500)
  const [ratesColor, setRatesColor] = useState('#6366f1'); // Rates plot color (indigo-500)
  const [ratePlotErrorType, setRatePlotErrorType] = useState<RatePlotErrorType>('resampled');
  const [excludedResidues, setExcludedResidues] = useState<string[]>([]);
  const [logs, setLogs] = useState<string>('');
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [showRerunWarning, setShowRerunWarning] = useState(false);

  const fetchLogs = async () => {
    try {
      const response = await api.get(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}/logs`);
      if (response.data) {
        if (response.data.logs !== undefined) {
          setLogs(response.data.logs);
        }
        if (response.data.error_message && response.data.error_message !== currentAnalysis.error_message) {
          setCurrentAnalysis(prev => ({ ...prev, error_message: response.data.error_message }));
        }
      }
    } catch (err) {
      console.error("Failed to fetch logs", err);
    }
  };

  const handleCopyLogs = () => {
    if (!logs) return;
    navigator.clipboard.writeText(logs);
    setCopiedLogs(true);
    setTimeout(() => setCopiedLogs(false), 2000);
  };

  useEffect(() => {
    const params = JSON.parse(currentAnalysis.parameters || '{}');
    setWorkers(params.workers || 1);
    setPlotColor(params.plotColor || '#f43f5e');
    setObservedColor(params.observedColor || '#6366f1');
    setRatesColor(params.ratesColor || '#6366f1');
    setExcludedResidues(params.excludedResidues || []);
    if (params.ratePlotErrorType) {
      setRatePlotErrorType(params.ratePlotErrorType);
    }
  }, [currentAnalysis.parameters]);

  const handleToggleSpectrum = async (spectrumId: number) => {
    try {
        const isSelected = currentAnalysis.spectra.some(s => s.id === spectrumId);
        let newSpectra;
        if (isSelected) {
            newSpectra = currentAnalysis.spectra.filter(s => s.id !== spectrumId);
        } else {
            const matching = availableSpectra.find(s => s.id === spectrumId);
            if (matching) newSpectra = [...currentAnalysis.spectra, matching];
            else return;
        }

        await api.put(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}/spectra`, newSpectra.map(s => s.id));
        setCurrentAnalysis({ ...currentAnalysis, spectra: newSpectra });
    } catch (err) {
        setError('Failed to update spectra selection');
        console.error(err);
    }
  };

  const handleUpdateUseHeight = async (useHeight: boolean) => {
    try {
        await api.put(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}`, {
            use_height: useHeight
        });
        setCurrentAnalysis({ ...currentAnalysis, use_height: useHeight });
    } catch (err) {
        setError('Failed to update fitting preference');
        console.error(err);
    }
  };

  const handleUpdatePlotColor = async (color: string) => {
    try {
        const params = JSON.parse(currentAnalysis.parameters || '{}');
        params.plotColor = color;
        const paramsStr = JSON.stringify(params);
        
        await api.put(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}`, {
            parameters: paramsStr
        });
        setPlotColor(color);
        setCurrentAnalysis({ ...currentAnalysis, parameters: paramsStr });
    } catch (err) {
        console.error('Failed to update plot color:', err);
    }
  };

  const handleUpdateObservedColor = async (color: string) => {
    try {
        const params = JSON.parse(currentAnalysis.parameters || '{}');
        params.observedColor = color;
        const paramsStr = JSON.stringify(params);
        await api.put(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}`, { parameters: paramsStr });
        setObservedColor(color);
        setCurrentAnalysis({ ...currentAnalysis, parameters: paramsStr });
    } catch (err) { console.error(err); }
  };

  const handleUpdateRatesColor = async (color: string) => {
    try {
        const params = JSON.parse(currentAnalysis.parameters || '{}');
        params.ratesColor = color;
        const paramsStr = JSON.stringify(params);
        await api.put(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}`, { parameters: paramsStr });
        setRatesColor(color);
        setCurrentAnalysis({ ...currentAnalysis, parameters: paramsStr });
    } catch (err) { console.error(err); }
  };

  const handleUpdateRatePlotErrorType = async (type: RatePlotErrorType) => {
    try {
        const params = JSON.parse(currentAnalysis.parameters || '{}');
        params.ratePlotErrorType = type;
        const paramsStr = JSON.stringify(params);
        await api.put(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}`, { parameters: paramsStr });
        setRatePlotErrorType(type);
        setCurrentAnalysis({ ...currentAnalysis, parameters: paramsStr });
    } catch (err) { 
        console.error(err);
        setRatePlotErrorType(type);
    }
  };

  const handleToggleResidueExclusion = async (assignment: string) => {
    try {
        const params = JSON.parse(currentAnalysis.parameters || '{}');
        let newExclusions = [...(params.excludedResidues || [])];
        if (newExclusions.includes(assignment)) {
            newExclusions = newExclusions.filter(a => a !== assignment);
        } else {
            newExclusions.push(assignment);
        }
        params.excludedResidues = newExclusions;
        const paramsStr = JSON.stringify(params);
        await api.put(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}`, { parameters: paramsStr });
        setExcludedResidues(newExclusions);
        setCurrentAnalysis({ ...currentAnalysis, parameters: paramsStr });
    } catch (err) { console.error(err); }
  };

  useEffect(() => {
    setCurrentAnalysis(analysis);
    if (analysis.parameters) {
      try {
        const parsed = JSON.parse(analysis.parameters);
        if (parsed.workers) setWorkers(parsed.workers);
        if (parsed.noise_model) setNoiseModel(parsed.noise_model);
        if (parsed.uncertainty_method) setUncertaintyMethod(parsed.uncertainty_method);
        if (parsed.n_samples) setNSamples(parsed.n_samples);
        if (parsed.seed !== undefined && parsed.seed !== null) setSeed(parsed.seed);
        const planes = parsed.excluded_planes || {};
        setExcludedPlanes(
          Object.fromEntries(Object.entries(planes).map(([k, v]) => [Number(k), v as number[]]))
        );
      } catch (e) {
        console.error("Failed to parse analysis parameters", e);
      }
    }
  }, [analysis]);

  const relaxationType = (currentAnalysis.analysis_type || '').toUpperCase();
  const isRelaxation = ['R1', 'R2', 'T1', 'T2'].includes(relaxationType);
  const selectedSpectrumIds = currentAnalysis.spectra.map(s => s.id).join(',');

  // Delay times, one per plane, for the plane filter. Same source as the fit.
  useEffect(() => {
    if (!isRelaxation) return;
    let cancelled = false;
    (async () => {
      const failed: string[] = [];
      const entries = await Promise.all(
        currentAnalysis.spectra.map(async s => {
          try {
            // The route addresses spectra by UUID, not by database id.
            const res = await api.get(`/api/projects/${projectUuid}/spectra/${s.spectrum_uuid}/relaxation-times`);
            return [s.id, (res.data.times || []) as number[]] as const;
          } catch (err: any) {
            failed.push(`${s.name}: ${err?.response?.data?.detail || 'request failed'}`);
            return [s.id, [] as number[]] as const;
          }
        })
      );
      if (!cancelled) {
        setPlaneTimes(Object.fromEntries(entries));
        setPlaneTimesError(failed.join(' — '));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRelaxation, projectUuid, selectedSpectrumIds]);

  const togglePlane = (spectrumId: number, planeIndex: number) => {
    setExcludedPlanes(prev => togglePlaneExclusion(prev, spectrumId, planeIndex));
  };

  const handleRunAnalysis = async () => {
    try {
      setIsLoading(true);
      setError('');
      const spectrumIds = currentAnalysis.spectra.map(s => s.id);
      await api.post(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}/run`, {
        spectrum_ids: spectrumIds,
        workers: workers,
        noise_model: noiseModel,
        uncertainty_method: uncertaintyMethod,
        n_samples: nSamples,
        seed: seed !== undefined ? seed : null,
        excluded_planes: isRelaxation ? excludedPlanes : undefined,
        excluded_residues: excludedResidues,
      });
      setCurrentAnalysis({ ...currentAnalysis, status: 'RUNNING', error_message: undefined });
      setShowRerunWarning(false);
      setLogs('');
      if (onStatusChange) onStatusChange('RUNNING');
    } catch (err: any) {
      const msg = err.response?.data?.detail || 'Failed to start analysis';
      const formatted = typeof msg === 'string' ? msg : JSON.stringify(msg);
      setError(formatted);
      setCurrentAnalysis(prev => ({ ...prev, error_message: formatted }));
      console.error("Analysis start error:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRestoreAnalysis = async () => {
    try {
      setIsLoading(true);
      const response = await api.post(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}/restore`);
      setCurrentAnalysis(response.data);
      fetchResults();
    } catch (err) {
      setError('Failed to restore analysis');
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchResults = async () => {
    try {
      const response = await api.get(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}/results`);
      if (response.data.results) {
        setResults(response.data.results);
        if (response.data.results.peak_results?.length > 0 && !selectedPeak) {
            // Sort by residue number if available
            const sorted = [...response.data.results.peak_results].sort((a, b) => (a.res_num || 0) - (b.res_num || 0));
            setSelectedPeak(sorted[0]);
        }
        const savedErrorType = JSON.parse(currentAnalysis.parameters || '{}').ratePlotErrorType;
        if (!savedErrorType) {
          const hasResampled = response.data.results.peak_results?.some((p: any) => p.rate_err_resampled !== undefined);
          setRatePlotErrorType(hasResampled ? 'resampled' : 'covariance');
        }
      }
    } catch (err) {
      console.error("Failed to fetch results", err);
    }
  };

  const pollStatus = async () => {
    try {
        const response = await api.get(`/api/projects/${projectUuid}/analysis`);
        const allAnalyses = response.data;
        const updated = allAnalyses.find((a: any) => a.analysis_uuid === currentAnalysis.analysis_uuid);
        if (updated && updated.status !== currentAnalysis.status) {
            setCurrentAnalysis(updated);
            if (onStatusChange) onStatusChange(updated.status);
            if (updated.status === 'COMPLETED' || updated.status === 'COMPLETED_WITH_ERRORS') {
                fetchResults();
            } else if (updated.status === 'FAILED') {
                fetchLogs();
            }
        }
    } catch (err) {
        console.error("Polling failed", err);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Are you sure you want to delete this analysis? This action cannot be undone.')) {
      return;
    }
    try {
      await api.delete(`/api/projects/${projectUuid}/analysis/${currentAnalysis.analysis_uuid}`);
      if (onDelete) {
        onDelete();
      } else if (onClose) { // Fallback to onClose if onDelete is not provided
        onClose();
      }
    } catch (err) {
      console.error('Failed to delete analysis:', err);
      setError('Failed to delete analysis. Please try again.');
    }
  };

  useEffect(() => {
    let interval: any;
    if (currentAnalysis.status === 'RUNNING') {
        interval = setInterval(pollStatus, 3000);
    }
    return () => clearInterval(interval);
  }, [currentAnalysis.status]);

  useEffect(() => {
    if ((currentAnalysis.status === 'COMPLETED' || currentAnalysis.status === 'COMPLETED_WITH_ERRORS') && activeTab === 'results') {
        fetchResults();
    }
  }, [currentAnalysis.status, activeTab]);

  useEffect(() => {
    if (activeTab === 'log' || currentAnalysis.status === 'RUNNING' || currentAnalysis.status === 'FAILED') {
      fetchLogs();
    }
  }, [activeTab, currentAnalysis.status]);

  useEffect(() => {
    let logInterval: any;
    if (currentAnalysis.status === 'RUNNING') {
      logInterval = setInterval(fetchLogs, 2000);
    }
    return () => clearInterval(logInterval);
  }, [currentAnalysis.status]);

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-12">
      {/* Alert Error */}
      {error && (
        <div className="p-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl flex items-start justify-between text-red-700 dark:text-red-500 text-sm animate-in shake shadow-sm">
          <div className="flex items-start space-x-3 flex-1">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="font-medium leading-relaxed">{error}</div>
          </div>
          <button
            onClick={() => setError('')}
            className="p-1 -mr-1 -mt-1 text-red-500 dark:text-red-500 hover:text-red-600 dark:hover:text-red-300 rounded-lg transition-colors"
            title="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Analysis Status Header */}
      <RelaxationHeader
        onClose={onClose}
        currentAnalysis={currentAnalysis}
        isLoading={isLoading}
        setShowRerunWarning={setShowRerunWarning}
        handleRunAnalysis={handleRunAnalysis}
        handleRestoreAnalysis={handleRestoreAnalysis}
      />

      {/* Tabs */}
      <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-xl transition-colors flex flex-col md:flex-row min-h-[600px]">
        {/* Sidebar */}
        <div className={`${isSidebarCollapsed ? 'w-full md:w-20' : 'w-full md:w-64'} flex-shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/10 p-4 flex flex-row md:flex-col gap-2 overflow-x-auto md:overflow-x-visible transition-all duration-300`}>
          {[
            { id: 'info', name: 'General Information', icon: atomSpinIcon },
            { id: 'params', name: 'Fit Parameters', icon: fitParametersIcon },
            { id: 'results', name: 'Results', icon: peakFittingIcon },
            { id: 'log', name: 'Analysis Log', icon: terminalLogsIcon },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center px-4 py-3 rounded-xl transition-all duration-200 whitespace-nowrap gap-3 w-auto md:w-full ${
                isSidebarCollapsed ? 'md:justify-center' : 'md:justify-start'
              } ${
                activeTab === tab.id
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-500 font-semibold text-base scale-[1.03] shadow-sm border border-blue-100/50 dark:border-blue-900/50'
                  : 'text-sm text-slate-900 hover:text-slate-900 hover:bg-slate-50 dark:text-slate-200 dark:hover:text-white dark:hover:bg-slate-800/50'
              }`}
              title={tab.name}
            >
              <img src={tab.icon} className="w-7 h-7 min-w-[28px] aspect-square object-cover rounded-lg flex-shrink-0 shadow-sm border border-slate-200 dark:border-slate-700" alt="" />
              <span className={isSidebarCollapsed ? 'md:hidden' : 'md:inline'}>{tab.name}</span>
            </button>
          ))}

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

        <div className="flex-1 p-6 md:p-10 overflow-x-hidden">
            {activeTab === 'info' && (
                <RelaxationInfoTab
                  availableSpectra={availableSpectra}
                  onDelete={onDelete}
                  onClose={onClose}
                  currentAnalysis={currentAnalysis}
                  error={error}
                  setError={setError}
                  excludedPlanes={excludedPlanes}
                  planeTimes={planeTimes}
                  planeTimesError={planeTimesError}
                  handleToggleSpectrum={handleToggleSpectrum}
                  isRelaxation={isRelaxation}
                  togglePlane={togglePlane}
                  handleDelete={handleDelete}
                />
            )}

            {activeTab === 'params' && (
                <RelaxationParamsTab
                  currentAnalysis={currentAnalysis}
                  workers={workers}
                  setWorkers={setWorkers}
                  noiseModel={noiseModel}
                  setNoiseModel={setNoiseModel}
                  uncertaintyMethod={uncertaintyMethod}
                  setUncertaintyMethod={setUncertaintyMethod}
                  nSamples={nSamples}
                  setNSamples={setNSamples}
                  seed={seed}
                  setSeed={setSeed}
                  handleUpdateUseHeight={handleUpdateUseHeight}
                />
            )}

            {activeTab === 'results' && (
                <RelaxationResultsTab
                  projectUuid={projectUuid}
                  setActiveTab={setActiveTab}
                  currentAnalysis={currentAnalysis}
                  isLoading={isLoading}
                  error={error}
                  setError={setError}
                  results={results}
                  selectedPeak={selectedPeak}
                  setSelectedPeak={setSelectedPeak}
                  workers={workers}
                  plotColor={plotColor}
                  observedColor={observedColor}
                  ratesColor={ratesColor}
                  ratePlotErrorType={ratePlotErrorType}
                  excludedResidues={excludedResidues}
                  setShowRerunWarning={setShowRerunWarning}
                  handleUpdatePlotColor={handleUpdatePlotColor}
                  handleUpdateObservedColor={handleUpdateObservedColor}
                  handleUpdateRatesColor={handleUpdateRatesColor}
                  handleUpdateRatePlotErrorType={handleUpdateRatePlotErrorType}
                  handleToggleResidueExclusion={handleToggleResidueExclusion}
                  handleRunAnalysis={handleRunAnalysis}
                />
            )}

            {activeTab === 'log' && (
                <RelaxationLogTab
                  currentAnalysis={currentAnalysis}
                  logs={logs}
                  copiedLogs={copiedLogs}
                  handleCopyLogs={handleCopyLogs}
                />
            )}
        </div>
      </div>

      {showRerunWarning && (
        <RerunDialog
          isLoading={isLoading}
          error={error}
          setShowRerunWarning={setShowRerunWarning}
          handleRunAnalysis={handleRunAnalysis}
        />
      )}
    </div>
  );
};

export default AnalysisManager;
