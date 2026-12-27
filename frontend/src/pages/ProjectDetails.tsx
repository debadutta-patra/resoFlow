import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { usePageTitle } from '../hooks/usePageTitle';
import api from '../services/api';
import { useTheme } from '../context/ThemeContext';
import nmrSpectraDark from '../assets/nmr_spectra_dark.webp';
import nmrSpectraLight from '../assets/nmr_spectra_light.webp';
import { 
  ArrowLeft, 
  Save, 
  Activity, 
  Info,
  Folder,
  X,
  Plus,
  Settings,
  Clock,
  CheckCircle,
  CircleDashed,
  AlertCircle,
  Trash2,
  Box
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Link } from 'react-router-dom';
import FileBrowserModal from '../components/FileBrowserModal';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';


interface Spectrum {
  id: number;
  spectrum_uuid: string;
  project_id: number;
  name: string;
  file_path: string;
  experiment_type?: string;
  is_fitted?: boolean;
  b0?: number;
  has_backup?: boolean;
  peaklist_path?: string;
  peaktable_json_path?: string;
}

interface Analysis {
  id: number;
  analysis_uuid: string;
  name: string;
  analysis_type: string;
  status: string;
  parameters?: string;
  spectra: Spectrum[];
  use_height: boolean;
  has_backup: boolean;
  created_at: string;
  completed_at?: string;
}

interface Project {
  id: number;
  project_uuid: string;
  name: string;
  local_directory_path: string;
  protein_sequence: string | null;
  molecular_weight: string | null;
  experiments: string | null;
  created_at: string;
  user_id: number;
  spectra: Spectrum[];
  analyses: Analysis[];
}

const ProjectDetails: React.FC = () => {
  const { projectUuid } = useParams<{ projectUuid: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  useAuth();
  const { theme } = useTheme();
  const isDarkTheme = theme === 'dark';
  const nmrSpectraIcon = isDarkTheme ? nmrSpectraDark : nmrSpectraLight;

  const [project, setProject] = useState<Project | null>(null);
  usePageTitle(project?.name);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isFileBrowserOpen, setIsFileBrowserOpen] = useState(false);
  const [deleteModal, setDeleteModal] = useState({ isOpen: false, spectrum: null as Spectrum | null });
  
  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<'general' | 'spectra' | 'analysis' | 'structure'>(
    tabParam === 'spectra' || tabParam === 'analysis' ? tabParam : 'general'
  );

  useEffect(() => {
    setActiveTab(tabParam === 'spectra' || tabParam === 'analysis' ? tabParam : 'general');
  }, [tabParam]);

  const selectTab = (tab: 'general' | 'spectra' | 'analysis') => {
    setActiveTab(tab);
    if (tab === 'general') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab }, { replace: true });
    }
  };
  const [isNewAnalysisModalOpen, setIsNewAnalysisModalOpen] = useState(false);
  const [newAnalysisData, setNewAnalysisData] = useState({ name: '', type: 'R1' });
  
  // Form State
  const [formData, setFormData] = useState({
    name: '',
    protein_sequence: '',
    molecular_weight: '',
    experiments: ''
  });

  useEffect(() => {
    fetchProjectDetails();
  }, [projectUuid]);

  const [processingEnabled, setProcessingEnabled] = useState(false);
  useEffect(() => {
    // Absent means "off": an older server, or an installation without NMRPipe.
    api
      .get('/api/capabilities')
      .then((res) => setProcessingEnabled(Boolean(res.data?.features?.processing)))
      .catch(() => setProcessingEnabled(false));
  }, []);

  const fetchProjectDetails = async () => {
    try {
      setIsLoading(true);
      const response = await api.get(`/api/projects/${projectUuid}`);
      setProject(response.data);
      setFormData({
        name: response.data.name || '',
        protein_sequence: response.data.protein_sequence || '',
        molecular_weight: response.data.molecular_weight || '',
        experiments: response.data.experiments || ''
      });
    } catch (err) {
      setError('Failed to load project details.');
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleAddSpectrum = async (path: string) => {
    setIsFileBrowserOpen(false);
    try {
      setIsLoading(true);
      const name = path.split('/').pop() || path;
      await api.post(`/api/projects/${projectUuid}/spectra`, {
        name,
        file_path: path
      });
      setSuccessMsg(`Added spectrum ${name}`);
      setTimeout(() => setSuccessMsg(''), 3000);
      fetchProjectDetails();
    } catch (err) {
      setError('Failed to add spectrum');
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRemoveSpectrum = async () => {
    if (!deleteModal.spectrum) return;
    try {
      setIsLoading(true);
      await api.delete(`/api/projects/${projectUuid}/spectra/${deleteModal.spectrum.spectrum_uuid}`);
      setDeleteModal({ isOpen: false, spectrum: null });
      setSuccessMsg('Spectrum removed');
      setTimeout(() => setSuccessMsg(''), 3000);
      fetchProjectDetails();
    } catch (err) {
      setError('Failed to remove spectrum');
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      setSuccessMsg('');
      setError('');
      
      const payload = { ...formData };
      
      const response = await api.put(`/api/projects/${projectUuid}`, payload);
      setProject(response.data);
      setSuccessMsg('Project updated successfully!');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err) {
      setError('Failed to save project updates.');
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateAnalysis = async () => {
    try {
      setIsLoading(true);
      await api.post(`/api/projects/${projectUuid}/analysis`, {
        name: newAnalysisData.name,
        analysis_type: newAnalysisData.type
      });
      setIsNewAnalysisModalOpen(false);
      setNewAnalysisData({ name: '', type: 'R1' });
      setSuccessMsg('Analysis created successfully');
      setTimeout(() => setSuccessMsg(''), 3000);
      fetchProjectDetails();
    } catch (err) {
      setError('Failed to create analysis');
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const getStatusIcon = (status: string) => {
    switch ((status || '').toUpperCase()) {
      case 'NOT_STARTED': return <CircleDashed className="w-4 h-4 text-slate-500 dark:text-slate-400" />;
      case 'PENDING': return <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400" />;
      case 'RUNNING': return <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600 dark:border-blue-400"></div>;
      case 'COMPLETED': return <CheckCircle className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />;
      case 'FAILED': return <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400" />;
      default: return <CircleDashed className="w-4 h-4 text-slate-500 dark:text-slate-400" />;
    }
  };

  const getStatusBadgeClasses = (status: string) => {
    switch ((status || '').toUpperCase()) {
      case 'COMPLETED':
        return 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400';
      case 'RUNNING':
        return 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-400';
      case 'PENDING':
        return 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-400';
      case 'FAILED':
        return 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400';
      case 'NOT_STARTED':
      default:
        return 'bg-slate-100 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300';
    }
  };

  const formatAnalysisStatus = (status: string) => {
    switch ((status || '').toUpperCase()) {
      case 'NOT_STARTED': return 'Not Started';
      case 'PENDING': return 'Queued';
      case 'COMPLETED_WITH_ERRORS': return 'Completed (Warnings)';
      default: return status;
    }
  };

  const handleDeleteAnalysis = async (analysisUuid: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this analysis? This action cannot be undone.')) {
      return;
    }
    try {
      await api.delete(`/api/projects/${projectUuid}/analysis/${analysisUuid}`);
      setProject(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          analyses: prev.analyses.filter(a => a.analysis_uuid !== analysisUuid)
        };
      });
      setSuccessMsg('Analysis deleted successfully');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err) {
      setError('Failed to delete analysis. Please try again.');
      console.error('Failed to delete analysis:', err);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 dark:border-indigo-500"></div>
      </div>
    );
  }



  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        
        {/* Header content */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center space-x-3.5 min-w-0">
                <button 
                  onClick={() => navigate('/dashboard')}
                  className="p-2 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
                  aria-label="Back to Dashboard"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <h1 className="text-2xl font-bold font-mono tracking-tight text-slate-900 dark:text-white truncate">
                    {project?.name}
                  </h1>
                  <p className="text-slate-600 dark:text-slate-400 font-mono text-xs mt-0.5 truncate" title={project?.local_directory_path}>
                    {project?.local_directory_path}
                  </p>
                </div>
            </div>
            
            {activeTab === 'general' && (
              <button
                  onClick={handleSave}
                  disabled={isSaving}
                  className={`inline-flex items-center justify-center px-4 py-2 bg-blue-600 dark:bg-indigo-600 hover:bg-blue-700 dark:hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 dark:focus:ring-offset-slate-900 shrink-0 ${isSaving ? 'opacity-75 cursor-not-allowed' : ''}`}
              >
                  {isSaving ? (
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                  ) : (
                    <Save className="w-4 h-4 mr-2" />
                  )}
                  Save Changes
              </button>
            )}
        </div>

        {/* Alerts */}
        {error && (
            <div className="p-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl flex items-center text-red-700 dark:text-red-500 text-sm animate-in fade-in">
                <div className="w-2 h-2 bg-red-500 rounded-full mr-3"></div>
                {error}
            </div>
        )}
        
        {successMsg && (
            <div className="p-4 bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center text-emerald-800 dark:text-emerald-500 text-sm animate-in fade-in">
                <div className="w-2 h-2 bg-emerald-500 rounded-full mr-3"></div>
                {successMsg}
            </div>
        )}

        {/* Main Card with Tabs */}
        <div className="bg-white dark:bg-slate-800 shadow-sm border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden transition-colors duration-200">
            {/* Tabs Header (Mobile-only; desktop uses the left sidebar) */}
            <div className="flex md:hidden border-b border-slate-200 dark:border-slate-700 overflow-x-auto custom-scrollbar">
                <button 
                  onClick={() => selectTab('general')}
                  className={`flex items-center px-6 py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${activeTab === 'general' ? 'border-blue-500 dark:border-indigo-500 text-blue-700 dark:text-indigo-500 bg-blue-50/50 dark:bg-indigo-900/20' : 'border-transparent text-slate-900 dark:text-slate-200 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
                >
                    <Info className="w-4 h-4 mr-2" />
                    General Information
                </button>
                <button 
                  onClick={() => selectTab('spectra')}
                  className={`flex items-center px-6 py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${activeTab === 'spectra' ? 'border-blue-500 dark:border-indigo-500 text-blue-700 dark:text-indigo-500 bg-blue-50/50 dark:bg-indigo-900/20' : 'border-transparent text-slate-900 dark:text-slate-200 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
                >
                    <img src={nmrSpectraIcon} className="w-7 h-7 min-w-[28px] aspect-square object-cover rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 mr-2" alt="" />
                    Spectra
                </button>
                <button 
                  onClick={() => selectTab('analysis')}
                  className={`flex items-center px-6 py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${activeTab === 'analysis' ? 'border-blue-500 dark:border-indigo-500 text-blue-700 dark:text-indigo-500 bg-blue-50/50 dark:bg-indigo-900/20' : 'border-transparent text-slate-900 dark:text-slate-200 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
                >
                    <Activity className="w-4 h-4 mr-2" />
                    Analysis
                </button>
                <button 
                  onClick={() => navigate(`/projects/${projectUuid}/structure`)}
                  className={`flex items-center px-6 py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${activeTab === 'structure' ? 'border-blue-500 dark:border-indigo-500 text-blue-700 dark:text-indigo-500 bg-blue-50/50 dark:bg-indigo-900/20' : 'border-transparent text-slate-900 dark:text-slate-200 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
                >
                    <Box className="w-4 h-4 mr-2" />
                    Structure
                </button>
            </div>

            {/* Tab Content */}
            <div className="p-6 sm:p-8">
                {activeTab === 'general' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start animate-in fade-in duration-300">
                        <div className="lg:col-span-7 space-y-5">
                            <div>
                                <label className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-1.5">
                                    Project Name
                                </label>
                                <input
                                    type="text"
                                    name="name"
                                    value={formData.name}
                                    onChange={handleInputChange}
                                    className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg shadow-sm focus:ring-2 focus:ring-blue-500 dark:focus:ring-indigo-500 focus:border-blue-500 dark:focus:border-indigo-500 text-slate-900 dark:text-white font-mono text-sm transition-colors"
                                />
                            </div>
                            
                            <div>
                                <label className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-1.5">
                                    Protein Sequence
                                </label>
                                <textarea
                                    name="protein_sequence"
                                    rows={4}
                                    value={formData.protein_sequence}
                                    onChange={handleInputChange}
                                    placeholder="e.g. MKWVTFISLL LLFSSAYSRG VFRREAAPP..."
                                    className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg shadow-sm focus:ring-2 focus:ring-blue-500 dark:focus:ring-indigo-500 focus:border-blue-500 dark:focus:border-indigo-500 text-slate-900 dark:text-white transition-colors font-mono text-sm resize-y"
                                />
                                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Enter the primary amino acid sequence.</p>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-1.5">
                                    Molecular Weight (kDa)
                                </label>
                                <input
                                    type="number"
                                    step="any"
                                    name="molecular_weight"
                                    value={formData.molecular_weight}
                                    onChange={handleInputChange}
                                    placeholder="e.g. 15.4"
                                    className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg shadow-sm focus:ring-2 focus:ring-blue-500 dark:focus:ring-indigo-500 focus:border-blue-500 dark:focus:border-indigo-500 text-slate-900 dark:text-white font-mono tabular-nums text-sm transition-colors"
                                />
                            </div>
                        </div>

                        {/* Right-side Workspace Summary Card */}
                        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-5 space-y-4">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                                Workspace Summary
                            </h3>
                            <dl className="grid grid-cols-2 gap-3 tabular-nums">
                                <div className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800 p-3">
                                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Spectra</dt>
                                    <dd className="text-lg font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                                        {project?.spectra?.length ?? 0}
                                    </dd>
                                </div>
                                <div className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800 p-3">
                                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Analyses</dt>
                                    <dd className="text-lg font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                                        {project?.analyses?.length ?? 0}
                                    </dd>
                                </div>
                                <div className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800 p-3 col-span-2">
                                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Sequence Length</dt>
                                    <dd className="text-sm font-semibold font-mono text-slate-900 dark:text-white mt-0.5">
                                        {formData.protein_sequence.replace(/\s+/g, '').length > 0
                                          ? `${formData.protein_sequence.replace(/\s+/g, '').length} residues`
                                          : 'Not set'}
                                    </dd>
                                </div>
                            </dl>
                            <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    onClick={() => selectTab('spectra')}
                                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 hover:border-blue-400 dark:hover:border-indigo-500 transition-colors"
                                >
                                    Manage Spectra →
                                </button>
                                <button
                                    type="button"
                                    onClick={() => selectTab('analysis')}
                                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 hover:border-blue-400 dark:hover:border-indigo-500 transition-colors"
                                >
                                    View Analyses →
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {activeTab === 'spectra' && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                      <div className="bg-blue-50 dark:bg-indigo-900/20 border border-blue-100 dark:border-indigo-800/50 rounded-lg p-4 mb-6">
                        <h4 className="flex items-center text-blue-800 dark:text-indigo-500 text-sm font-medium mb-1">
                          <Info className="w-4 h-4 mr-2" />
                          Pseudo 3D Spectra Details
                        </h4>
                        <p className="text-blue-600/80 dark:text-indigo-400/80 text-xs ml-6">
                          Load pseudo 3D spectra by providing the absolute path to your processed ft2 file. Ensure the local application process has read access to this path.
                        </p>
                      </div>

                      <div className="flex justify-between items-center mb-6">
                          <h3 className="text-lg font-medium text-slate-900 dark:text-white">Project Spectra</h3>
                          <div className="flex flex-wrap justify-end gap-2">
                            {processingEnabled && (
                              <Link
                                to={`/projects/${projectUuid}/processing`}
                                className="px-4 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-200 text-sm font-medium rounded-lg transition-colors flex items-center shadow-sm"
                              >
                                <Settings className="w-4 h-4 mr-2" />
                                Process Raw Data
                              </Link>
                            )}
                            <button
                              type="button"
                              onClick={() => setIsFileBrowserOpen(true)}
                              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors flex items-center shadow-sm"
                            >
                              <Folder className="w-4 h-4 mr-2" />
                              Add Spectrum
                            </button>
                          </div>
                      </div>

                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                        {project?.spectra && project.spectra.length > 0 ? (
                          project.spectra.map((spectrum) => (
                            <div key={spectrum.spectrum_uuid} className="bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 rounded-xl p-4 shadow-sm flex items-start gap-4 transition-all hover:shadow-md hover:border-blue-400 dark:hover:border-indigo-500">
                              <Link 
                                to={`/projects/${project.project_uuid}/spectra/${spectrum.spectrum_uuid}`}
                                className="flex-1 min-w-0 flex items-start gap-4 group cursor-pointer"
                              >
                                <div className="flex-shrink-0 p-2 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 group-hover:border-blue-300 dark:group-hover:border-indigo-700 transition-colors">
                                  <img src={nmrSpectraIcon} className="w-14 h-14 min-w-[56px] aspect-square object-cover rounded-lg" alt="" />
                                </div>
                                <div className="flex-1 min-w-0 space-y-2">
                                  <div className="flex items-center flex-wrap gap-2">
                                    <h4 className="text-sm font-bold font-mono text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-indigo-400 transition-colors break-words" title={spectrum.name}>
                                      {spectrum.name}
                                    </h4>
                                    {spectrum.is_fitted && (
                                      <span className="flex-shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 uppercase tracking-tight">
                                        Fitted
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
                                    {spectrum.experiment_type && (
                                      <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-indigo-950/60 text-blue-700 dark:text-indigo-400 border border-blue-200/70 dark:border-indigo-800/60 font-semibold uppercase">
                                        {spectrum.experiment_type}
                                      </span>
                                    )}
                                    {spectrum.b0 !== undefined && (
                                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700" title={`B0: ${spectrum.b0} MHz`}>
                                        B0: {Number(spectrum.b0).toFixed(2)} MHz
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate" title={spectrum.file_path}>
                                    {spectrum.file_path}
                                  </p>
                                </div>
                              </Link>
                              <button
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setDeleteModal({ isOpen: true, spectrum });
                                }}
                                className="text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                                title="Remove Spectrum"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ))
                        ) : (
                          <div className="col-span-full py-8 text-center border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                            <img src={nmrSpectraIcon} className="w-20 h-20 min-w-[80px] aspect-square object-cover mx-auto mb-4 rounded-2xl shadow-md border border-slate-200 dark:border-slate-700" alt="" />
                            <p className="text-sm text-slate-900 dark:text-slate-200">No spectra added yet.</p>
                            <button
                              onClick={() => setIsFileBrowserOpen(true)}
                              className="mt-2 text-sm text-blue-700 dark:text-indigo-500 hover:underline font-medium"
                            >
                              Add your first spectrum
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                )}

                {activeTab === 'analysis' && (
                    <div className="space-y-6 max-w-5xl animate-in fade-in duration-300">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-lg font-medium text-slate-900 dark:text-white">Relaxation Analyses</h3>
                            <button
                                onClick={() => setIsNewAnalysisModalOpen(true)}
                                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors flex items-center shadow-sm"
                            >
                                <Plus className="w-4 h-4 mr-2" />
                                Add New Analysis
                            </button>
                        </div>

                        <div className="grid grid-cols-1 gap-4">
                            {project?.analyses && project.analyses.length > 0 ? (
                                project.analyses.map((analysis) => (
                                    <div 
                                        key={analysis.analysis_uuid}
                                        onClick={() => navigate(`/projects/${projectUuid}/analysis/${analysis.analysis_uuid}`)}
                                        className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 shadow-sm flex items-center justify-between transition-all hover:shadow-md hover:border-blue-200 dark:hover:border-indigo-800 cursor-pointer group"
                                    >
                                        <div className="flex items-center space-x-4">
                                            <div className="p-3 bg-blue-50 dark:bg-indigo-900/40 rounded-xl group-hover:bg-blue-100 dark:group-hover:bg-indigo-900/60 transition-colors">
                                                <Activity className="w-6 h-6 text-blue-700 dark:text-indigo-500" />
                                            </div>
                                            <div>
                                                <h4 className="text-base font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-indigo-400 transition-colors">
                                                    {analysis.name}
                                                </h4>
                                                <div className="flex items-center space-x-2 mt-1">
                                                    <span className="text-xs font-medium text-slate-900 dark:text-slate-200">
                                                        {analysis.analysis_type}
                                                    </span>
                                                    <span className="text-slate-900 dark:text-slate-200">•</span>
                                                    <span className="text-xs text-slate-900 dark:text-slate-200">
                                                        Created {new Date(analysis.created_at).toLocaleDateString()}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                        
                                        <div className="flex items-center space-x-4">
                                            <div className={`flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold uppercase tracking-tight ${getStatusBadgeClasses(analysis.status)}`}>
                                                {getStatusIcon(analysis.status)}
                                                <span>{formatAnalysisStatus(analysis.status)}</span>
                                            </div>
                                        <div className="flex items-center space-x-2">
                                            <button 
                                              onClick={(e) => handleDeleteAnalysis(analysis.analysis_uuid, e)}
                                              className="p-2 text-slate-900 dark:text-slate-200 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                              title="Delete Analysis"
                                            >
                                              <Trash2 className="w-4 h-4" />
                                            </button>
                                            <div className="p-2 text-slate-900 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-indigo-400 transition-colors">
                                                <Settings className="w-5 h-5" />
                                            </div>
                                        </div>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="py-12 text-center border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                                    <Activity className="w-12 h-12 mx-auto text-slate-900 dark:text-slate-200 mb-4" />
                                    <h3 className="text-lg font-medium text-slate-900 dark:text-white mb-2">No analyses yet</h3>
                                    <p className="text-slate-900 dark:text-slate-200 text-sm mb-6 max-w-sm mx-auto">
                                        Start your first relaxation analysis by selecting the type and project spectra.
                                    </p>
                                    <button
                                        onClick={() => setIsNewAnalysisModalOpen(true)}
                                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors inline-flex items-center shadow-sm"
                                    >
                                        <Plus className="w-4 h-4 mr-2" />
                                        Create First Analysis
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>



      <FileBrowserModal
        isOpen={isFileBrowserOpen}
        onClose={() => setIsFileBrowserOpen(false)}
        selectType="file"
        fileExtension=".ft2"
        onSelect={handleAddSpectrum}
      />

      <DeleteConfirmationModal
        isOpen={deleteModal.isOpen}
        onClose={() => setDeleteModal({ isOpen: false, spectrum: null })}
        onConfirm={() => handleRemoveSpectrum()}
        title="Remove Spectrum"
        message="Are you sure you want to remove this spectrum? This will permanently delete its associated metadata and fitting result files."
        itemName={deleteModal.spectrum?.name}
      />

      {/* New Analysis Modal */}
      {isNewAnalysisModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          <div className="flex items-center justify-center min-h-screen px-4 pt-4 pb-20 text-center sm:block sm:p-0">
            <div className="fixed inset-0 transition-opacity" onClick={() => setIsNewAnalysisModalOpen(false)}>
              <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"></div>
            </div>
            <span className="hidden sm:inline-block sm:align-middle sm:h-screen"></span>&#8203;
            <div className="inline-block align-bottom bg-white dark:bg-slate-800 rounded-2xl text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-lg sm:w-full border border-slate-200 dark:border-slate-700">
              <div className="px-6 py-6">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white">Create New Analysis</h3>
                  <button onClick={() => setIsNewAnalysisModalOpen(false)} className="text-slate-900 dark:text-slate-200 hover:text-slate-500 transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                
                <div className="space-y-5">
                  <div>
                    <label className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-2">Analysis Name</label>
                    <input
                      type="text"
                      placeholder="e.g. T1 Relaxation Room Temp"
                      value={newAnalysisData.name}
                      onChange={(e) => setNewAnalysisData({...newAnalysisData, name: e.target.value})}
                      className="w-full px-4 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg shadow-sm focus:ring-2 focus:ring-blue-500 dark:focus:ring-indigo-500 text-slate-900 dark:text-white"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-slate-900 dark:text-slate-200 mb-2">Analysis Type</label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <button
                        type="button"
                        onClick={() => setNewAnalysisData({...newAnalysisData, type: 'R1'})}
                        className={`px-3 py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center ${newAnalysisData.type === 'R1' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-500' : 'border-slate-100 dark:border-slate-700 text-slate-900 hover:border-slate-300 dark:hover:border-slate-600'}`}
                      >
                        <span className="font-bold text-base">R1</span>
                        <span className="text-[10px] uppercase font-bold tracking-wider opacity-60">T1 Relaxation</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAnalysisData({...newAnalysisData, type: 'R2'})}
                        className={`px-3 py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center ${newAnalysisData.type === 'R2' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-500' : 'border-slate-100 dark:border-slate-700 text-slate-900 hover:border-slate-300 dark:hover:border-slate-600'}`}
                      >
                        <span className="font-bold text-base">R2</span>
                        <span className="text-[10px] uppercase font-bold tracking-wider opacity-60">T2 Relaxation</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAnalysisData({...newAnalysisData, type: 'hetNOE'})}
                        className={`px-3 py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center ${newAnalysisData.type === 'hetNOE' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-500' : 'border-slate-100 dark:border-slate-700 text-slate-900 hover:border-slate-300 dark:hover:border-slate-600'}`}
                      >
                        <span className="font-bold text-base">Noe</span>
                        <span className="text-[10px] uppercase font-bold tracking-wider opacity-60">hetNOE Ratio</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAnalysisData({...newAnalysisData, type: 'SDM'})}
                        className={`px-3 py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center ${newAnalysisData.type === 'SDM' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-500' : 'border-slate-100 dark:border-slate-700 text-slate-900 hover:border-slate-300 dark:hover:border-slate-600'}`}
                      >
                        <span className="font-bold text-base">SDM</span>
                        <span className="text-[10px] uppercase font-bold tracking-wider opacity-60">Spectral Density</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAnalysisData({...newAnalysisData, type: '15N-CEST'})}
                        className={`px-3 py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center ${newAnalysisData.type === '15N-CEST' || newAnalysisData.type === 'CEST' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-500' : 'border-slate-100 dark:border-slate-700 text-slate-900 hover:border-slate-300 dark:hover:border-slate-600'}`}
                      >
                        <span className="font-bold text-base">CEST</span>
                        <span className="text-[10px] uppercase font-bold tracking-wider opacity-60">15N-CEST</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAnalysisData({...newAnalysisData, type: 'CPMG'})}
                        className={`px-3 py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center ${newAnalysisData.type === 'CPMG' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-500' : 'border-slate-100 dark:border-slate-700 text-slate-900 hover:border-slate-300 dark:hover:border-slate-600'}`}
                      >
                        <span className="font-bold text-base">CPMG</span>
                        <span className="text-[10px] uppercase font-bold tracking-wider opacity-60">CPMG</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAnalysisData({...newAnalysisData, type: 'EXCHANGE'})}
                        className={`px-3 py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center ${newAnalysisData.type === 'EXCHANGE' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-500' : 'border-slate-100 dark:border-slate-700 text-slate-900 hover:border-slate-300 dark:hover:border-slate-600'}`}
                      >
                        <span className="font-bold text-base">Exchange</span>
                        <span className="text-[10px] uppercase font-bold tracking-wider opacity-60">Combined</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900/50 flex justify-end space-x-3">
                <button
                  onClick={() => setIsNewAnalysisModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-900 dark:text-slate-200 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCreateAnalysis}
                  disabled={!newAnalysisData.name}
                  className="px-6 py-2 bg-blue-600 hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Create Analysis
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProjectDetails;
