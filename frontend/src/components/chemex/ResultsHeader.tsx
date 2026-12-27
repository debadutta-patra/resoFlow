import React from 'react';
import { AlertTriangle, Download, FileText, LayoutGrid, Maximize2 } from 'lucide-react';
import type { ResultsView } from '../../hooks/useResultsView';
import type { ChemexResults, SelectedStep } from '../../lib/chemexResults';
import api from '../../services/api';
import { DownloadAction, StatisticsToggle, SummaryAction, SummaryBar, SummaryField, summaryInputCls } from '../analysis/SummaryBar';

interface ResultsHeaderProps {
  analysisUuid: string;
  /** Status of the run as the page knows it. */
  status: string;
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
  analysisUuid, status, projectUuid, analysisResults, selectedStep, view, onSelectStep, step, title,
  reportPath, reportFileName,
}) => {
  const isCompleted = status === 'COMPLETED';
  const exportArchive = async () => {
    try {
      const res = await api.post(`/api/projects/${projectUuid}/analysis/${analysisUuid}/export-token`, {
        include_data: false,
        include_plots: true,
        include_statistics: true,
        style: 'publication',
      });
      const token = res.data.token;
      window.location.href = `/api/projects/${projectUuid}/analysis/${analysisUuid}/export?token=${token}`;
    } catch (err: any) {
      console.error('Export failed:', err);
      alert(err.response?.data?.detail || 'Failed to export analysis archive.');
    }
  };

  return (
    <SummaryBar
      title={title}
      actions={
        <>
          <DownloadAction icon={FileText} path={`${reportPath}?style=publication`} fileName={reportFileName} onError={message => alert(message)}>
            Report (PDF)
          </DownloadAction>
          <SummaryAction
            icon={Download}
            primary
            onClick={exportArchive}
            disabled={!isCompleted}
            title={isCompleted ? 'Download reproducible archive (ZIP)' : 'Analysis must be completed to export archive'}
          >
            Download Output (ZIP)
          </SummaryAction>
        </>
      }
    >
      {analysisResults.is_multi_step && analysisResults.step_order && analysisResults.step_order.length > 1 && (
        <SummaryField label="Step:">
          <select value={selectedStep} onChange={(e) => onSelectStep(e.target.value)} className={`${summaryInputCls} cursor-pointer`}>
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
        </SummaryField>
      )}

      {step.hasStatistics && (
        <StatisticsToggle label="Step Statistics" open={view.showStepStats} onToggle={() => view.setShowStepStats(prev => !prev)} />
      )}

      {/* View Mode Toggle: Single vs Thumbnails */}
      <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
        <button
          type="button"
          onClick={() => view.setViewMode('single')}
          className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center gap-1 transition-all ${
            view.viewMode === 'single'
              ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-500'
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
              ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-500'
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
          <AlertTriangle className="w-3 h-3 text-amber-800 dark:text-amber-700" />
          Provisional
        </span>
      )}

      {/* Partial Step Badge */}
      {step.isPartial && !analysisResults.is_provisional && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
          <AlertTriangle className="w-3 h-3 text-amber-800 dark:text-amber-700" />
          Partial Step
        </span>
      )}
    </SummaryBar>
  );
};
