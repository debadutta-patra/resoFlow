/**
 * Processes other experiments with the values of a finished run.
 *
 * One request per experiment, in turn: copying takes a while, and each experiment is
 * accepted or refused on its own.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Folder } from 'lucide-react';
import api from '../../services/api';
import FileBrowserModal from '../FileBrowserModal';
import {
  apiErrorText,
  processingUrl,
  runNameFor,
  type ProcessingRun,
  type ProcessingRunDetail,
  type RelatedExperiment,
} from '../../lib/processing';
import { CheckField, Notice, PRIMARY_BUTTON, SECONDARY_BUTTON } from './fields';

interface Props {
  projectUuid: string;
  run: ProcessingRun;
  onClose: () => void;
}

type Outcome =
  | { state: 'waiting' }
  | { state: 'copying' }
  | { state: 'created'; run: ProcessingRunDetail }
  | { state: 'refused'; reason: string };

const added = (path: string): RelatedExperiment => ({
  path,
  name: runNameFor(path),
  title: '',
  pulse_program: '',
  alike: true,
  used_by: null,
});

function OutcomeText({ outcome, projectUuid }: { outcome: Outcome; projectUuid: string }) {
  if (outcome.state === 'waiting') return <>Waiting</>;
  if (outcome.state === 'copying') return <>Copying the data…</>;
  if (outcome.state === 'refused') {
    return <span className="text-red-700 dark:text-red-500">{outcome.reason}</span>;
  }
  const { run } = outcome;
  return (
    <>
      <Link
        to={`/projects/${projectUuid}/processing/${run.run_uuid}`}
        className="font-medium text-blue-700 dark:text-indigo-500 hover:underline"
      >
        Open
      </Link>
      {run.error_message ? (
        <span className="text-red-700 dark:text-red-500"> · Not started: {run.error_message}</span>
      ) : run.stage === 'staged' ? (
        ' · Ready for its values to be checked'
      ) : (
        ' · Started'
      )}
    </>
  );
}

export default function BatchDialog({ projectUuid, run, onClose }: Props) {
  const [experiments, setExperiments] = useState<RelatedExperiment[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [startNow, setStartNow] = useState(true);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome> | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [isBrowsing, setIsBrowsing] = useState(false);
  const [error, setError] = useState('');
  const url = processingUrl(projectUuid, run.run_uuid);

  useEffect(() => {
    let current = true;
    api
      .get<RelatedExperiment[]>(`${url}/related-experiments`)
      .then(({ data }) => {
        // Folders added by hand while the list was read stay on it.
        if (current) {
          setExperiments((now) => [
            ...(now ?? []).filter(({ path }) => !data.some((e) => e.path === path)),
            ...data,
          ]);
        }
      })
      .catch((err) => {
        if (!current) return;
        setExperiments((now) => now ?? []);
        setError(apiErrorText(err, 'The experiments beside this one could not be listed.'));
      });
    return () => {
      current = false;
    };
  }, [url]);

  const toggle = (path: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(path);
    else next.delete(path);
    setChosen(next);
  };

  const add = (path: string) => {
    setIsBrowsing(false);
    if (!experiments?.some((e) => e.path === path)) {
      setExperiments([added(path), ...(experiments ?? [])]);
    }
    toggle(path, true);
  };

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    const paths = (experiments ?? []).map((item) => item.path).filter((path) => chosen.has(path));
    const report = (path: string, outcome: Outcome) =>
      setOutcomes((now) => ({ ...now, [path]: outcome }));
    setError('');
    setIsWorking(true);
    setOutcomes(Object.fromEntries(paths.map((path) => [path, { state: 'waiting' }])));
    for (const path of paths) {
      report(path, { state: 'copying' });
      try {
        const { data } = await api.post<ProcessingRunDetail>(processingUrl(projectUuid), {
          name: runNameFor(path),
          source_path: path,
          values_from: run.run_uuid,
          start: startNow,
        });
        report(path, { state: 'created', run: data });
      } catch (err) {
        report(path, { state: 'refused', reason: apiErrorText(err, 'It could not be started.') });
      }
    }
    setIsWorking(false);
  };

  const shown = outcomes ? experiments?.filter((e) => outcomes[e.path]) : experiments;
  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !isBrowsing && !isWorking) onClose();
        }}
      >
        <form
          onSubmit={start}
          className="w-full max-w-2xl max-h-full flex flex-col gap-4 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-6"
        >
          <h2 id="batch-title" className="text-lg font-bold text-slate-900 dark:text-white">
            Process other experiments like this one
          </h2>
          <p className="text-sm text-slate-900 dark:text-slate-200">
            They get what was set by hand for “{run.name}”, and its processing values with the
            phases. Sizes, widths and frequencies are read from each experiment.
          </p>
          {error && <Notice tone="error">{error}</Notice>}
          {!shown && (
            <p className="text-sm text-slate-900 dark:text-slate-200">Looking for experiments…</p>
          )}
          {shown?.length === 0 && (
            <p className="text-sm text-slate-900 dark:text-slate-200">
              No other pseudo-3D experiments were found beside this one. Add them with Browse.
            </p>
          )}
          {!!shown?.length && (
            <ul
              aria-label="Experiments"
              aria-live={outcomes ? 'polite' : undefined}
              className="min-h-0 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              {shown.map((item) => (
                <li key={item.path} className="px-3 py-2" title={item.path}>
                  {outcomes ? (
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-200">
                      {item.name}
                    </p>
                  ) : (
                    <CheckField
                      label={item.title ? `${item.name}: ${item.title}` : item.name}
                      checked={chosen.has(item.path)}
                      onChange={(on) => toggle(item.path, on)}
                    />
                  )}
                  <p className="text-xs text-slate-900 dark:text-slate-200 break-words">
                    {outcomes ? (
                      <OutcomeText outcome={outcomes[item.path]} projectUuid={projectUuid} />
                    ) : (
                      [
                        item.pulse_program,
                        !item.alike && 'another kind of experiment',
                        item.used_by && `already processed as “${item.used_by}”`,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {!outcomes && (
            <CheckField
              label="Convert and process right away"
              checked={startNow}
              onChange={setStartNow}
            />
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {outcomes ? (
              <button
                type="button"
                className={PRIMARY_BUTTON}
                onClick={onClose}
                disabled={isWorking}
              >
                {isWorking ? 'Copying the data…' : 'Close'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={`${SECONDARY_BUTTON} mr-auto`}
                  onClick={() => setIsBrowsing(true)}
                >
                  <Folder className="w-4 h-4 mr-2" />
                  Browse
                </button>
                <button type="button" className={SECONDARY_BUTTON} onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className={PRIMARY_BUTTON} disabled={chosen.size === 0}>
                  {['Start', 'Start 1 experiment'][chosen.size] ?? `Start ${chosen.size} experiments`}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
      <FileBrowserModal
        isOpen={isBrowsing}
        onClose={() => setIsBrowsing(false)}
        onSelect={add}
        selectType="directory"
      />
    </>
  );
}
