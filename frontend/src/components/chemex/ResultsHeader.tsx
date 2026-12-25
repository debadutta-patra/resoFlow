import React from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  LayoutGrid,
  Maximize2,
} from 'lucide-react';
import type { ResultsView } from '../../hooks/useResultsView';
import type { ChemexResults, SelectedStep } from '../../lib/chemexResults';
import api from '../../services/api';

interface ResultsHeaderProps {
  analysis: { analysis_uuid: string; status: string };
  projectUuid: string;
  analysisResults: ChemexResults;
  selectedStep: string;
  view: ResultsView;
  onSelectStep: (stepName: string) => void;
  step: SelectedStep;
  title: string;
  /** Endpoint that renders the PDF report. */
  reportPath: string;
  reportFileName: string;
}

/** Title, step and view of a results tab, with the report and archive downloads. */
export const ResultsHeader: React.FC<ResultsHeaderProps> = ({
  analysis, projectUuid, analysisResults, selectedStep, view, onSelectStep, step, title,
  reportPath, reportFileName,
}) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
      <div className="flex items-center gap-3 flex-wrap">
        <h4 className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
          {title}
        </h4>

        {/* Step Selector Dropdown */}
        {analysisResults.is_multi_step && analysisResults.step_order && analysisResults.step_order.length > 1 && (
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 shadow-2xs">
            <span className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider">Step:</span>
            <select
              value={selectedStep}
              onChange={(e) => onSelectStep(e.target.value)}
              className="text-xs font-bold bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-200 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 focus:ring-1 focus:ring-blue-500 cursor-pointer"
            >
              {analysisResults.step_order.map(sname => {
                const sObj = analysisResults.steps?.[sname];
                const sStatus = sObj?.status || 'complete';
                const badge = sStatus === 'complete' ? '✓' : (sStatus === 'partial' ? '⚠' : '✗');
                const gridTag = sObj?.has_grid ? ' [grid ✓]' : '';
                const statsTag = (sObj?.has_statistics || sObj?.statistical_analyses) ? ' [+Stats]' : '';
                return (
                  <option key={sname} value={sname}>
                    {sname} ({sStatus} {badge}){gridTag}{statsTag}
                  </option>
                );
              })}
            </select>
          </div>
        )}

        {/* Statistics Affordance Button (§2) */}
        {step.hasStatistics && (
          <button
            type="button"
            onClick={() => view.setShowStepStats(prev => !prev)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all border shadow-2xs ${
              view.showStepStats
                ? 'bg-purple-600 text-white border-purple-700 shadow-purple-500/20'
                : 'bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
            }`}
            title="Step uncertainty & sampling analyses (Monte Carlo / Bootstrap / MCMC)"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Step Statistics</span>
            {view.showStepStats ? <ChevronUp className="w-3 h-3 ml-0.5" /> : <ChevronDown className="w-3 h-3 ml-0.5" />}
          </button>
        )}

        {/* View Mode Toggle: Single vs Thumbnails */}
        <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => view.setViewMode('single')}
            className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center gap-1 transition-all ${
              view.viewMode === 'single'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-500 shadow-2xs'
                : 'text-slate-900 hover:text-slate-800 dark:text-slate-200'
            }`}
            title="Single residue detailed profile"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Single</span>
          </button>
          <button
            type="button"
            onClick={() => view.setViewMode('grid')}
            className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center gap-1 transition-all ${
              view.viewMode === 'grid'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-500 shadow-2xs'
                : 'text-slate-900 hover:text-slate-800 dark:text-slate-200'
            }`}
            title="Small-multiples thumbnail layout of all residues"
          >
            <LayoutGrid className="w-3 h-3" />
            <span>Thumbnails</span>
          </button>
        </div>

        {/* Provisional State Badge */}
        {analysisResults.is_provisional && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
            <AlertTriangle className="w-3 h-3 text-amber-800" />
            Provisional
          </span>
        )}

        {/* Partial Step Badge */}
        {step.isPartial && !analysisResults.is_provisional && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
            <AlertTriangle className="w-3 h-3 text-amber-800" />
            Partial Step
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 self-start sm:self-auto">
        <button
          onClick={async () => {
            try {
              const res = await api.get(`${reportPath}?style=publication`, { responseType: 'blob' });
              const url = window.URL.createObjectURL(new Blob([res.data]));
              const link = document.createElement('a');
              link.href = url;
              link.setAttribute('download', reportFileName);
              document.body.appendChild(link);
              link.click();
              link.remove();
            } catch (err) {
              console.error('Download failed:', err);
              alert('Failed to download report. Please check if the analysis results exist.');
            }
          }}
          className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-200 rounded-lg text-[10px] font-bold flex items-center gap-1.5 transition-all border border-slate-200 dark:border-slate-700 shadow-xs"
        >
          <FileText className="w-3.5 h-3.5" />
          Report (PDF)
        </button>

        <button
          onClick={async () => {
            try {
              const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/export-token`, {
                include_data: false,
                include_plots: true,
                include_statistics: true,
                style: 'publication',
              });
              const token = res.data.token;
              window.location.href = `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/export?token=${token}`;
            } catch (err: any) {
              console.error('Export failed:', err);
              alert(err.response?.data?.detail || 'Failed to export analysis archive.');
            }
          }}
          disabled={analysis.status !== 'COMPLETED'}
          title={analysis.status !== 'COMPLETED' ? 'Analysis must be completed to export archive' : 'Download reproducible archive (ZIP)'}
          className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 text-indigo-800 dark:text-indigo-500 rounded-lg text-[10px] font-bold flex items-center gap-1.5 transition-all border border-indigo-200 dark:border-indigo-800 shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Download className="w-3.5 h-3.5" />
          Download Output (ZIP)
        </button>
      </div>
    </div>
  );
};
