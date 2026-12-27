/**
 * /projects/:projectUuid/processing/:runUuid: one raw data set on its way to a spectrum.
 *
 * Forms on the left (convert, process, add to the project), the result on the right. The
 * forms hold values only; the scripts made from them can be read, never edited.
 */
import React, { Suspense, lazy, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { usePageTitle } from '../hooks/usePageTitle';
import { ArrowLeft } from 'lucide-react';
import api from '../services/api';
import BatchDialog from '../components/processing/BatchDialog';
import ConvertStep from '../components/processing/ConvertStep';
import ProcessStep from '../components/processing/ProcessStep';
import RegisterForm from '../components/processing/RegisterForm';
import RunBadge from '../components/processing/RunBadge';
import { RunLog, RunScripts } from '../components/processing/RunLog';
import { Notice, SECONDARY_BUTTON } from '../components/processing/fields';
import { useProcessingRun } from '../hooks/useProcessingRun';
import { useChoiceInLink } from '../hooks/useStepInLink';
import { STEP_PARAM } from '../lib/pageLink';
import {
  apiErrorText,
  hasFids,
  hasSpectrum,
  isActive,
  isConverted,
  processingUrl,
  type AxisKey,
  type Phase,
  type ProcessingForm,
  type ProcessingRunDetail,
} from '../lib/processing';

const SpectrumPanel = lazy(() => import('../components/processing/SpectrumPanel'));

const STEPS = ['convert', 'process', 'register'] as const;
type Step = (typeof STEPS)[number];
const VIEWS = ['spectrum', 'fids', 'log', 'scripts'] as const;
type View = (typeof VIEWS)[number];

const TAB =
  'px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const TAB_ON = 'border-blue-600 dark:border-indigo-500 text-blue-700 dark:text-indigo-500';
const TAB_OFF =
  'border-transparent text-slate-900 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600';

function Tabs<T extends string>({
  label,
  tabs,
  current,
  onSelect,
}: {
  label: string;
  tabs: { id: T; text: string; disabled?: boolean }[];
  current: T;
  onSelect: (id: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex-none flex gap-1 px-4 border-b border-slate-200 dark:border-slate-700"
    >
      {tabs.map(({ id, text, disabled }) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === current}
          disabled={disabled}
          onClick={() => onSelect(id)}
          className={`${TAB} ${id === current ? TAB_ON : TAB_OFF}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

class ViewerErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Spectrum viewer failed to render.' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6">
          <Notice tone="error">
            The interactive spectrum viewer could not initialize ({this.state.message}). You can still inspect the Log and Scripts tabs.
          </Notice>
        </div>
      );
    }
    return this.props.children;
  }
}

const ProcessingRunPage: React.FC = () => {
  const { projectUuid = '', runUuid = '' } = useParams<{ projectUuid: string; runUuid: string }>();
  // A new run starts with fresh forms and a fresh viewer.
  return <Workspace key={runUuid} projectUuid={projectUuid} runUuid={runUuid} />;
};

function Workspace({ projectUuid, runUuid }: { projectUuid: string; runUuid: string }) {
  const navigate = useNavigate();
  const { run, error, accept, refresh } = useProcessingRun(projectUuid, runUuid);
  usePageTitle(run?.name);
  const [chosenStep, setStep] = useChoiceInLink(STEP_PARAM, STEPS);
  const [chosenView, setView] = useChoiceInLink('view', VIEWS);
  const [processing, setProcessing] = useState<ProcessingForm | null>(null);
  // While the same data is processed again, the viewer stays with its zoom and contours.
  const [keepViewer, setKeepViewer] = useState(false);
  const [actionError, setActionError] = useState('');
  const [isBatching, setIsBatching] = useState(false);
  const [isCopying, setIsCopying] = useState(false);

  if (!run) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 space-y-4">
        {error ? (
          <>
            <Notice tone="error">{error}</Notice>
            <button type="button" className={SECONDARY_BUTTON} onClick={() => void refresh()}>
              Try again
            </button>
          </>
        ) : (
          <p className="text-sm text-slate-900 dark:text-slate-200">Loading…</p>
        )}
      </div>
    );
  }

  const url = processingUrl(projectUuid, runUuid);
  const active = isActive(run);
  const ready = hasSpectrum(run);
  const finished = run.stage === 'registered';
  const showViewer = ready || (active && run.stage === 'process' && keepViewer);

  const possible: Record<Step, boolean> = {
    convert: !finished,
    process: !finished && isConverted(run),
    register: run.stage === 'process' && ready,
  };
  const step: Step =
    chosenStep && possible[chosenStep] ? chosenStep : possible.process ? 'process' : 'convert';
  const showable: Record<View, boolean> = {
    spectrum: showViewer,
    fids: hasFids(run),
    log: true,
    scripts: true,
  };
  const view: View =
    chosenView && showable[chosenView]
      ? chosenView
      : showViewer
        ? 'spectrum'
        : run.stage === 'convert' && showable.fids
          ? 'fids'
          : 'log';

  const submitted = (next: ProcessingRunDetail) => {
    setKeepViewer(next.stage === 'process' && ready);
    setStep(null);
    setView(null);
    setActionError('');
    accept(next);
  };

  const cancel = async () => {
    setActionError('');
    try {
      await api.post(`${url}/cancel`);
    } catch (err) {
      setActionError(apiErrorText(err, 'The job could not be cancelled.'));
    }
    await refresh();
  };

  /** The raw data copy of a finished run is gone, so a new run takes the original and the values. */
  const processAgain = async () => {
    setActionError('');
    setIsCopying(true);
    try {
      const { data } = await api.post<ProcessingRunDetail>(processingUrl(projectUuid), {
        name: run.name,
        source_path: run.source_path,
        values_from: run.run_uuid,
        start: true,
      });
      navigate(`/projects/${projectUuid}/processing/${data.run_uuid}`);
    } catch (err) {
      setActionError(apiErrorText(err, 'The data could not be processed again.'));
      setIsCopying(false);
    }
  };

  const applyPhase = (axis: AxisKey, phase: Phase) => {
    setProcessing(
      (form) =>
        form && {
          ...form,
          [axis]: { ...form[axis], p0: String(phase.p0), p1: String(phase.p1) },
        },
    );
    setStep('process');
  };

  return (
    // Desktop uses the left sidebar only (full dvh).
    <div className="flex flex-col bg-slate-50 dark:bg-slate-900 lg:h-dvh">
      <header className="flex-none flex flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-6 lg:px-8 py-2 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
        <Link
          to={`/projects/${projectUuid}/processing`}
          aria-label="Back to the processing runs"
          className="p-2 text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white truncate">{run.name}</h1>
          <p
            className="text-xs text-slate-900 dark:text-slate-200 truncate"
            title={run.source_path}
          >
            {run.source_path}
          </p>
        </div>
        <RunBadge run={run} />
        {finished && run.reusable && (
          <button
            type="button"
            className={SECONDARY_BUTTON}
            disabled={isCopying}
            onClick={() => void processAgain()}
          >
            {isCopying ? 'Copying the data…' : 'Process again'}
          </button>
        )}
        {run.reusable && (
          <button type="button" className={SECONDARY_BUTTON} onClick={() => setIsBatching(true)}>
            Use for other experiments
          </button>
        )}
        {active && (
          <button type="button" className={SECONDARY_BUTTON} onClick={() => void cancel()}>
            Cancel
          </button>
        )}
      </header>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {!finished && (
          <section
            aria-label="Values"
            className="lg:w-96 xl:w-[27rem] flex-none flex flex-col min-h-0 bg-white dark:bg-slate-800 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-700"
          >
            <Tabs
              label="Steps"
              current={step}
              onSelect={setStep}
              tabs={[
                { id: 'convert', text: '1. Convert' },
                { id: 'process', text: '2. Process', disabled: !possible.process },
                { id: 'register', text: '3. Add to project', disabled: !possible.register },
              ]}
            />
            <div className="flex-1 min-h-0 overflow-y-auto p-4">
              {/* Hidden rather than removed, so that values survive a look at another step. */}
              <div hidden={step !== 'convert'}>
                <ConvertStep projectUuid={projectUuid} run={run} onSubmitted={submitted} />
              </div>
              {possible.process && (
                <div hidden={step !== 'process'}>
                  <ProcessStep
                    projectUuid={projectUuid}
                    run={run}
                    form={processing}
                    onChange={setProcessing}
                    onSubmitted={submitted}
                  />
                </div>
              )}
              {possible.register && (
                <div hidden={step !== 'register'}>
                  <RegisterForm
                    projectUuid={projectUuid}
                    run={run}
                    onRegistered={(spectrum) =>
                      navigate(`/projects/${projectUuid}/spectra/${spectrum}`)
                    }
                  />
                </div>
              )}
            </div>
          </section>
        )}

        <section aria-label="Result" className="flex-1 min-w-0 min-h-0 flex flex-col">
          <Tabs
            label="Result"
            current={view}
            onSelect={setView}
            tabs={[
              { id: 'fids', text: 'FIDs', disabled: !showable.fids },
              { id: 'spectrum', text: 'Spectrum', disabled: !showViewer },
              { id: 'log', text: 'Log' },
              { id: 'scripts', text: 'Scripts' },
            ]}
          />
          {(error || actionError || run.error_message || !!run.warnings?.length) && (
            <div className="flex-none p-4 pb-0 space-y-2">
              {(actionError || error) && <Notice tone="error">{actionError || error}</Notice>}
              {run.error_message && <Notice tone="error">{run.error_message}</Notice>}
              {run.warnings?.map((warning) => (
                <Notice key={warning} tone="warning">
                  {warning}
                </Notice>
              ))}
            </div>
          )}
          <div className="relative flex-1 min-h-[70vh] lg:min-h-0">
            {showViewer && (
              // Kept at full size behind the other tabs: a canvas of size 0 loses its view.
              <div
                className={`absolute inset-0 ${view === 'spectrum' ? '' : 'invisible'}`}
                inert={active || view !== 'spectrum'}
              >
                <ViewerErrorBoundary>
                  <Suspense
                    fallback={
                      <p className="p-4 text-sm text-slate-700 dark:text-slate-200">
                        Loading the viewer…
                      </p>
                    }
                  >
                    <SpectrumPanel
                      projectUuid={projectUuid}
                      runUuid={runUuid}
                      version={ready ? run.completed_at : null}
                      onUsePhase={finished ? undefined : applyPhase}
                    />
                  </Suspense>
                </ViewerErrorBoundary>
              </div>
            )}
            {showViewer && active && view === 'spectrum' && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-900/50">
                <RunBadge run={run} />
              </div>
            )}
            {view === 'fids' && (
              <div className="absolute inset-0">
                <ViewerErrorBoundary>
                  <Suspense
                    fallback={
                      <p className="p-4 text-sm text-slate-700 dark:text-slate-200">
                        Loading the viewer…
                      </p>
                    }
                  >
                    <SpectrumPanel projectUuid={projectUuid} runUuid={runUuid} fids version={null} />
                  </Suspense>
                </ViewerErrorBoundary>
              </div>
            )}
            {view === 'log' && (
              <div className="p-4 h-full overflow-y-auto">
                {run.stage === 'staged' ? (
                  <p className="text-sm text-slate-900 dark:text-slate-200">
                    Check the values on the left, then convert the data. The spectrum appears here
                    once it is processed.
                  </p>
                ) : (
                  <RunLog key={run.stage} url={url} active={active} />
                )}
              </div>
            )}
            {view === 'scripts' && (
              <div className="p-4 h-full overflow-y-auto">
                <RunScripts key={`${run.stage} ${run.status}`} url={url} />
              </div>
            )}
          </div>
          {(run.spex_version || run.nmrpipe_version) && (
            <p className="flex-none px-4 py-1.5 text-xs text-slate-900 dark:text-slate-200 border-t border-slate-200 dark:border-slate-700">
              {[
                run.spex_version && `spex ${run.spex_version}`,
                run.nmrpipe_version && `NMRPipe ${run.nmrpipe_version}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </section>
      </div>
      {isBatching && (
        <BatchDialog projectUuid={projectUuid} run={run} onClose={() => setIsBatching(false)} />
      )}
    </div>
  );
}

export default ProcessingRunPage;
