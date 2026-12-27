import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loader2, Save } from 'lucide-react';
import { AnalysisCard } from '../components/analysis/AnalysisCard';
import { AnalysisHeader } from '../components/analysis/AnalysisHeader';
import { RerunDialog } from '../components/analysis/RerunDialog';
import { RestoreResultsButton } from '../components/analysis/RunButtons';
import { type Step, StepIcon } from '../components/analysis/StepBar';
import { btnPrimary } from '../components/chemex/styles';
import FileBrowserModal from '../components/FileBrowserModal';
import FitResultsTab from '../components/peakfit/FitResultsTab';
import FittingLogTab from '../components/peakfit/FittingLogTab';
import SpectrumInfoTab, { DiskBadge } from '../components/peakfit/SpectrumInfoTab';
import SpectrumViewerTab from '../components/peakfit/SpectrumViewerTab';
import { useAuth } from '../context/AuthContext';
import { useAnalysisIcons } from '../hooks/useAnalysisIcons';
import { useFitResultsView } from '../hooks/useFitResultsView';
import { usePageTitle } from '../hooks/usePageTitle';
import { usePolling } from '../hooks/usePolling';
import { useStepInLink } from '../hooks/useStepInLink';
import { useSpectrumViewer } from '../hooks/useSpectrumViewer';
import { saveBlob } from '../lib/download';
import { flattenResults, peaksFromRows, type FitResultRow, type FittingSummary } from '../lib/peakFitResults';
import { formOf, infoPayload, invalidNumbers, missingInfo, shortPath, type PathField, type SpectrumForm, type SpectrumRecord } from '../lib/spectrumInfo';
import { isJobActive, spectrumSteps, type FittingJob, type SpectrumStepId } from '../lib/spectrumSteps';
import api from '../services/api';

const linkCls = 'text-xs text-blue-700 dark:text-indigo-400 hover:underline font-medium whitespace-nowrap';
const NO_ROWS: FitResultRow[] = [];

/** Errors that another results file, or none, would solve. */
const concernsResultsFile = (error: string) => /fitting results|results json|not found on disk/i.test(error);

/** A new spectrum starts with a fresh page: nothing of the one before stays. */
const SpectraAnalysis: React.FC = () => {
  const { projectUuid = '', spectrumUuid = '' } = useParams<{ projectUuid: string; spectrumUuid: string }>();
  return <SpectrumPage key={spectrumUuid} projectUuid={projectUuid} spectrumUuid={spectrumUuid} />;
};

function SpectrumPage({ projectUuid, spectrumUuid }: { projectUuid: string; spectrumUuid: string }) {
  const base = `/api/projects/${projectUuid}/spectra/${spectrumUuid}`;
  const navigate = useNavigate();
  useAuth();
  const { atomSpinIcon, nmrSpectraIcon, terminalLogsIcon, peakFittingIcon } = useAnalysisIcons();

  const [spectrum, setSpectrum] = useState<SpectrumRecord | null>(null);
  usePageTitle(spectrum?.name);
  const [form, setForm] = useState<SpectrumForm>(() => formOf({}));
  const [browsing, setBrowsing] = useState<PathField | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [job, setJob] = useState<FittingJob | null>(null);
  const [jobLogs, setJobLogs] = useState('');
  const [isFitting, setIsFitting] = useState(false);
  const [askRerun, setAskRerun] = useState(false);
  const [rows, setRows] = useState<FitResultRow[]>(NO_ROWS);
  const [summary, setSummary] = useState<FittingSummary | null>(null);
  const [fitLog, setFitLog] = useState('');
  // Without a step in the link, a fitted spectrum opens on its results.
  const [activeTab, setActiveTab] = useStepInLink<SpectrumStepId>(
    ['general', 'viewer', 'logs', 'fitting'], rows.length > 0 ? 'fitting' : 'general', !isLoading,
  );
  const resultsView = useFitResultsView();
  const viewer = useSpectrumViewer({ base, onSpectrum: setSpectrum, onMessage: setMessage, onError: setError });

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);

  /** `open`: also go to the results, as after a fit. Not while the page itself loads. */
  const loadResults = async (open = true) => {
    try {
      setIsFitting(true);
      const { data } = await api.get(`${base}/fitting/results`);
      const loaded = flattenResults(data.results || []);
      setRows(loaded);
      setSummary(data.summary || null);
      setFitLog(data.log || '');
      if (open && loaded.length > 0) setActiveTab('fitting');
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to load fitting results.');
    } finally {
      setIsFitting(false);
    }
  };

  const loadLogs = async (jobId: number) => {
    const { data } = await api.get(`${base}/fitting/jobs/${jobId}/logs`);
    if (data?.logs) setJobLogs(data.logs);
  };

  const loadLatestJob = async (hasResults: boolean) => {
    try {
      const { data } = await api.get(`${base}/fitting/latest-job`);
      setJob(data);
      await loadLogs(data.id);
      if (data.status === 'COMPLETED' && !hasResults) await loadResults(false);
    } catch (err: any) {
      // Without any job the server answers 404.
      if (err.response?.status !== 404) setError(err.response?.data?.detail || 'Failed to recover latest job status.');
    }
  };

  useEffect(() => {
    const load = async () => {
      try {
        setIsLoading(true);
        const { data } = await api.get(`/api/projects/${projectUuid}`);
        const found: SpectrumRecord | undefined = data.spectra.find((s: SpectrumRecord) => s.spectrum_uuid === spectrumUuid);
        if (!found) throw new Error('Spectrum not found');
        setSpectrum(found);
        setForm(formOf(found));
        viewer.restore(found);
        if (found.is_fitted) await loadResults(false);
        await loadLatestJob(Boolean(found.is_fitted));
      } catch (err: any) {
        setError(err.response?.data?.detail || 'Failed to load spectrum info.');
      } finally {
        setIsLoading(false);
      }
    };
    void load();
  }, [projectUuid, spectrumUuid]);

  useEffect(() => {
    if (activeTab === 'viewer') void viewer.draw();
  }, [activeTab]);

  usePolling(async () => {
    if (!job) return;
    try {
      const { data } = await api.get(`${base}/fitting/jobs/${job.id}`);
      setJob(data);
      await loadLogs(job.id);
      if (data.status === 'COMPLETED') {
        await loadResults();
      } else if (data.status === 'FAILED') {
        setIsFitting(false);
        viewer.setError('Background job failed. Check logs for details.');
      }
    } catch (err) {
      console.error('Error polling job status', err);
    }
  }, 3000, isJobActive(job));

  const saveInfo = async () => {
    if (invalidNumbers(form).length > 0) {
      setError('Please fix the formatting errors before saving.');
      return;
    }
    const missing = missingInfo(form);
    if (missing) {
      setError(missing);
      return;
    }
    try {
      setIsSaving(true);
      setError('');
      setMessage('');
      const { data } = await api.put(base, infoPayload(form));
      setSpectrum(data);
      setMessage('Spectrum information updated!');
      // The results file may be another one now.
      if (data.is_fitted && data.results_json_path) await loadResults();
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to save spectrum info.');
    } finally {
      setIsSaving(false);
    }
  };

  const unlinkResults = async () => {
    if (!window.confirm('Are you sure you want to unlink fitting results from this spectrum? This resets the fitted status and clears the results JSON path.')) return;
    try {
      setIsSaving(true);
      setError('');
      const { data } = await api.put(base, { ...infoPayload(form), is_fitted: false, results_json_path: null });
      setSpectrum(data);
      setForm(previous => ({ ...previous, results_json_path: '' }));
      setRows(NO_ROWS);
      setSummary(null);
      setFitLog('');
      setMessage('Fitting results unlinked successfully.');
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to unlink fitting data.');
    } finally {
      setIsSaving(false);
    }
  };

  const runFit = async () => {
    try {
      setIsFitting(true);
      setRows(NO_ROWS);
      setFitLog('');
      viewer.setError('');
      setJobLogs('Starting background job...');
      setAskRerun(false);
      const { data } = await api.post(`${base}/fitting/run`, viewer.runRequest());
      setJob(data);
      setActiveTab('logs');
    } catch (err: any) {
      viewer.setError(err.response?.data?.detail || 'Peak fitting failed to start. Check your configuration and file paths.');
      setIsFitting(false);
    }
  };

  const restoreResults = async () => {
    try {
      setIsLoading(true);
      const { data } = await api.post(`${base}/fitting/restore`);
      if (data.results) {
        setRows(flattenResults(data.results));
        setSummary(data.summary || null);
        setSpectrum(previous => previous && { ...previous, is_fitted: true });
        setMessage('Successfully restored fitting from backup!');
      }
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to restore fitting');
    } finally {
      setIsLoading(false);
    }
  };

  const exportPdf = async () => {
    try {
      setIsExporting(true);
      const { data } = await api.post(`${base}/fitting/export-pdf`, null, { responseType: 'blob' });
      saveBlob(new Blob([data], { type: 'application/pdf' }), `peak_fitting_report_${spectrum?.name || 'spectrum'}.pdf`);
    } catch {
      setError('Failed to export PDF report.');
    } finally {
      setIsExporting(false);
    }
  };

  const browse = (field: PathField) => {
    setActiveTab('general');
    setBrowsing(field);
  };

  const peakCount = useMemo(() => peaksFromRows(rows).length, [rows]);
  const isFitted = Boolean(spectrum?.is_fitted) || peakCount > 0;
  const states = spectrumSteps({
    spectrum,
    form,
    loadedPeaks: viewer.peaks.length,
    job,
    results: peakCount > 0
      ? { peaks: peakCount, planes: summary?.total_planes, redchi: summary?.statistics_per_plane ? summary.avg_redchi : null }
      : null,
  });
  const step = (id: SpectrumStepId, label: string, icon: string): Step<SpectrumStepId> => ({
    ...states[id], id, label, icon: <StepIcon src={icon} />, onClick: () => setActiveTab(id),
  });
  const steps = [
    step('general', 'General Information', atomSpinIcon),
    step('viewer', 'Spectra Viewer', nmrSpectraIcon),
    step('logs', 'Logs', terminalLogsIcon),
    step('fitting', 'Peak Fitting Results', peakFittingIcon),
  ];

  const isBusy = isJobActive(job);
  const [status, statusLabel] =
    job && isBusy ? [job.status, undefined]
      : isFitted ? ['COMPLETED', 'Fitted']
        : job?.status === 'FAILED' ? ['FAILED', undefined]
          : ['NOT_STARTED', 'Not fitted'];

  return (
    <div className="px-4 sm:px-6 py-4 space-y-4">
      <AnalysisHeader
        title={spectrum?.name || 'Spectra Analysis'}
        onBack={() => navigate(`/projects/${projectUuid}`)}
        status={status}
        statusLabel={statusLabel}
        isBusy={isBusy}
        badges={
          <>
            <span
              title={spectrum?.file_path || 'No file path configured'}
              className="max-w-full sm:max-w-sm truncate text-slate-700 dark:text-slate-300 text-xs border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80 font-mono"
            >
              {shortPath(spectrum?.file_path || 'No file path configured')}
            </span>
            {spectrum?.file_path && <DiskBadge exists={spectrum.file_path_exists} />}
            <button type="button" onClick={() => browse('file_path')} className={linkCls}>Update Path</button>
            {spectrum?.processing_run_uuid && (
              <Link to={`/projects/${projectUuid}/processing/${spectrum.processing_run_uuid}`} className={linkCls}>Raw data processing</Link>
            )}
          </>
        }
      >
        {spectrum?.has_backup && (
          <RestoreResultsButton
            disabled={isFitting || isLoading || isBusy}
            title="Bring back the results of the previous fit"
            onRestore={restoreResults}
          />
        )}
        <button
          type="button"
          onClick={saveInfo}
          disabled={isSaving || activeTab !== 'general'}
          title={activeTab === 'general' ? undefined : 'Saves the General Information step'}
          className={`${btnPrimary} flex items-center gap-1.5 disabled:cursor-not-allowed`}
        >
          <Save className="w-3.5 h-3.5" />
          Save Information
        </button>
      </AnalysisHeader>

      <AnalysisCard
        error={error}
        onDismissError={() => setError('')}
        errorActions={
          concernsResultsFile(error) && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
              <button
                type="button"
                onClick={() => browse('results_json_path')}
                className="px-3 py-1 bg-white dark:bg-slate-800 border border-red-300 dark:border-red-700 rounded-lg hover:bg-red-50 dark:hover:bg-slate-700 text-red-700 dark:text-red-500 transition-colors"
              >
                Browse for Results File
              </button>
              <button type="button" onClick={unlinkResults} className="px-3 py-1 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors">
                Unlink Fitting Data
              </button>
            </div>
          )
        }
        message={message}
        steps={steps}
        active={activeTab}
      >
        {isLoading && (
          <p role="status" className="py-12 flex justify-center items-center gap-3 text-sm text-slate-900 dark:text-slate-200">
            <Loader2 className="w-5 h-5 animate-spin text-blue-700 dark:text-blue-500" /> Loading the spectrum…
          </p>
        )}
        {!isLoading && activeTab === 'general' && spectrum && (
          <SpectrumInfoTab
            spectrum={spectrum}
            form={form}
            onChange={patch => setForm(previous => ({ ...previous, ...patch }))}
            onBrowse={browse}
            onUnlink={unlinkResults}
          />
        )}
        {!isLoading && activeTab === 'viewer' && (
          <SpectrumViewerTab
            viewer={viewer}
            hasPeakTable={Boolean(spectrum?.peaktable_json_path)}
            isFitted={isFitted}
            isFitting={isFitting || isBusy}
            onFitAll={isFitted ? () => setAskRerun(true) : runFit}
          />
        )}
        {!isLoading && activeTab === 'logs' && <FittingLogTab spectrumName={spectrum?.name || 'spectrum'} job={job} logs={jobLogs} />}
        {!isLoading && activeTab === 'fitting' && (
          <FitResultsTab
            base={`${base}/fitting`}
            spectrumName={spectrum?.name || 'spectrum'}
            rows={rows}
            summary={summary}
            log={fitLog}
            view={resultsView}
            isExportingPdf={isExporting}
            onExportPdf={exportPdf}
          />
        )}
      </AnalysisCard>

      <FileBrowserModal
        isOpen={browsing !== null}
        onClose={() => setBrowsing(null)}
        selectType="file"
        fileExtension={browsing === 'results_json_path' ? '.json' : undefined}
        onSelect={path => {
          if (browsing) setForm(previous => ({ ...previous, [browsing]: path }));
          setBrowsing(null);
        }}
      />

      {askRerun && <RerunDialog title="Rerun Fitting?" isLoading={false} error="" onClose={() => setAskRerun(false)} onRun={runFit} />}
    </div>
  );
}

export default SpectraAnalysis;
