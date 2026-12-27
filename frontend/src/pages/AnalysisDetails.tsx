import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { usePageTitle } from '../hooks/usePageTitle';
import api from '../services/api';
import { ArrowLeft, FileText } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import AnalysisManager from '../components/AnalysisManager';
import CestAnalysisManager from '../components/CestAnalysisManager';
import { CpmgAnalysisManager } from '../components/CpmgAnalysisManager';
import SdmAnalysisManager from '../components/SdmAnalysisManager';
import { ExchangeAnalysisManager } from '../components/ExchangeAnalysisManager';


const AnalysisDetails: React.FC = () => {
  const { projectUuid, analysisUuid } = useParams<{ projectUuid: string, analysisUuid: string }>();
  const navigate = useNavigate();
  useAuth();

  const [project, setProject] = useState<any>(null);
  const [selectedAnalysis, setSelectedAnalysis] = useState<any>(null);
  usePageTitle(selectedAnalysis?.name);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchProjectDetails(true);
  }, [projectUuid, analysisUuid]);

  const fetchProjectDetails = async (initial = false) => {
    try {
      if (initial || !selectedAnalysis) {
        setIsLoading(true);
      }
      const response = await api.get(`/api/projects/${projectUuid}`);
      setProject(response.data);
      const analysis = response.data.analyses.find((a: any) => a.analysis_uuid === analysisUuid);
      if (analysis) {
        setSelectedAnalysis(analysis);
      } else {
        setError('Analysis not found');
      }
    } catch (err: any) {
      if (initial || !selectedAnalysis) {
        setError(err.response?.data?.detail || 'Failed to load analysis details');
      }
    } finally {
      if (initial || !selectedAnalysis) {
        setIsLoading(false);
      }
    }
  };

  const handleClose = () => {
    navigate(`/projects/${projectUuid}`);
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center min-h-[400px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (error || !selectedAnalysis) {
    return (
      <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-700">
        {error || 'Analysis not found'}
      </div>
    );
  }

  return (
    <div className="px-4 sm:px-6 py-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-3 min-w-0">
                <button 
                  onClick={handleClose}
                  className="p-2 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-all shrink-0"
                  aria-label="Back to project"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight truncate">
                    {selectedAnalysis.name}
                  </h1>
                </div>
            </div>
            {selectedAnalysis.status === 'COMPLETED' && ['15N-CEST', 'CEST', 'CPMG', 'R1', 'R2', 'HETNOE', 'SDM', 'EXCHANGE'].includes((selectedAnalysis.analysis_type || '').toUpperCase()) && (
              <button
                onClick={() => navigate(`/projects/${projectUuid}/analysis/${analysisUuid}/report`)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-indigo-300 bg-blue-50 dark:bg-indigo-950/60 hover:bg-blue-100 dark:hover:bg-indigo-900/60 rounded-lg border border-blue-200 dark:border-indigo-800 transition-all shadow-sm whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4" />
                View Interactive Report
              </button>
            )}
        </div>

        {selectedAnalysis.analysis_type === '15N-CEST' || selectedAnalysis.analysis_type === 'CEST' ? (
          <CestAnalysisManager
            analysis={selectedAnalysis}
            projectUuid={projectUuid!}
            availableSpectra={project?.spectra || []}
            allAnalyses={project?.analyses || []}
            onStatusChange={(status) => {
                setSelectedAnalysis({ ...selectedAnalysis, status });
            }}
            onUpdate={() => fetchProjectDetails(false)}
            onClose={handleClose}
            onDelete={handleClose}
          />
        ) : selectedAnalysis.analysis_type === 'EXCHANGE' ? (
          <ExchangeAnalysisManager
            analysis={selectedAnalysis}
            projectUuid={projectUuid!}
            availableSpectra={project?.spectra || []}
            allAnalyses={project?.analyses || []}
            onStatusChange={(status) => {
                setSelectedAnalysis({ ...selectedAnalysis, status });
            }}
            onUpdate={() => fetchProjectDetails(false)}
            onClose={handleClose}
            onDelete={handleClose}
          />
        ) : selectedAnalysis.analysis_type === 'SDM' ? (
          <SdmAnalysisManager
            analysis={selectedAnalysis}
            projectUuid={projectUuid!}
            analyses={(project?.analyses || []).map((a: any) => ({
              analysis_uuid: a.analysis_uuid,
              name: a.name,
              analysis_type: a.analysis_type,
              status: a.status,
              b0: (a.spectra || []).map((sp: any) => sp.b0).find((b: any) => b != null) ?? null,
            }))}
            onUpdate={() => fetchProjectDetails(false)}
          />
        ) : selectedAnalysis.analysis_type === 'CPMG' ? (
          <CpmgAnalysisManager
            analysis={selectedAnalysis}
            projectUuid={projectUuid!}
            spectra={project?.spectra || []}
            allAnalyses={project?.analyses || []}
            onUpdate={() => fetchProjectDetails(false)}
          />
        ) : (
          <AnalysisManager 
            analysis={selectedAnalysis} 
            projectUuid={projectUuid!} 
            availableSpectra={project?.spectra || []}
            onStatusChange={(status) => {
                setSelectedAnalysis({ ...selectedAnalysis, status });
            }}
            onClose={handleClose}
            onDelete={handleClose}
          />
        )}
    </div>
  );
};

export default AnalysisDetails;
