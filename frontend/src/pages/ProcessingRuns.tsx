/** /projects/:projectUuid/processing: the project's processing runs, and starting a new one. */
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { FidProcessingIcon, IconTile } from '../components/icons';
import { usePageTitle } from '../hooks/usePageTitle';
import api from '../services/api';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';
import NewRunDialog from '../components/processing/NewRunDialog';
import RunBadge from '../components/processing/RunBadge';
import { Notice, PRIMARY_BUTTON } from '../components/processing/fields';
import { apiErrorText, isActive, processingUrl, type ProcessingRun } from '../lib/processing';
import { usePolling } from '../hooks/usePolling';

const POLL_MS = 3000;

const ProcessingRuns: React.FC = () => {
  const { projectUuid = '' } = useParams<{ projectUuid: string }>();
  usePageTitle('Raw data processing');
  const navigate = useNavigate();
  const [runs, setRuns] = useState<ProcessingRun[] | null>(null);
  const [error, setError] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [toDelete, setToDelete] = useState<ProcessingRun | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get<ProcessingRun[]>(processingUrl(projectUuid));
      setRuns(res.data);
      setError('');
    } catch (err) {
      setError(apiErrorText(err, 'The processing runs could not be loaded.'));
    }
  }, [projectUuid]);

  useEffect(() => {
    void load();
  }, [load]);

  const active = !!runs?.some(isActive);
  usePolling(load, POLL_MS, active);

  const remove = async () => {
    if (!toDelete) return;
    const { run_uuid } = toDelete;
    setToDelete(null);
    try {
      await api.delete(processingUrl(projectUuid, run_uuid));
      await load();
    } catch (err) {
      setError(apiErrorText(err, 'The run could not be deleted.'));
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(`/projects/${projectUuid}`)}
            aria-label="Back to the project"
            className="p-2 text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Raw data processing</h1>
            <p className="text-sm text-slate-900 dark:text-slate-200">
              From a Bruker pseudo-3D experiment to a spectrum of this project
            </p>
          </div>
        </div>
        <button type="button" className={PRIMARY_BUTTON} onClick={() => setIsCreating(true)}>
          <Plus className="w-4 h-4 mr-2" />
          Process raw data
        </button>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {runs?.length === 0 && (
        <div className="py-12 text-center border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-slate-200">
          <IconTile icon={FidProcessingIcon} size="xl" className="mx-auto mb-3" />
          Nothing processed yet. Start with the folder of a pseudo-3D experiment.
        </div>
      )}
      {!!runs?.length && (
        <ul className="divide-y divide-slate-200 dark:divide-slate-700/80 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm">
          {runs.map((run) => (
            <li key={run.run_uuid} className="flex items-center gap-4 px-5 py-4 hover:bg-slate-50/70 dark:hover:bg-slate-700/30 transition-colors">
              <IconTile icon={FidProcessingIcon} size="sm" />
              <div className="flex-1 min-w-0">
                <Link
                  to={`/projects/${projectUuid}/processing/${run.run_uuid}`}
                  className="font-semibold font-mono text-sm text-blue-700 dark:text-indigo-400 hover:underline break-words"
                >
                  {run.name}
                </Link>
                <p
                  className="text-xs font-mono text-slate-600 dark:text-slate-400 truncate mt-0.5"
                  title={run.source_path}
                >
                  {run.source_path}
                </p>
              </div>
              {run.created_at && (
                <time
                  dateTime={run.created_at}
                  className="hidden sm:block text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400"
                >
                  {new Date(run.created_at).toLocaleDateString()}
                </time>
              )}
              <RunBadge run={run} />
              <button
                type="button"
                onClick={() => setToDelete(run)}
                disabled={isActive(run)}
                aria-label={`Delete ${run.name}`}
                className="p-2 rounded-lg text-slate-900 dark:text-slate-200 hover:text-red-700 dark:hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {isCreating && (
        <NewRunDialog
          projectUuid={projectUuid}
          runs={runs ?? []}
          onClose={() => setIsCreating(false)}
          onCreated={(run) => navigate(`/projects/${projectUuid}/processing/${run.run_uuid}`)}
        />
      )}
      <DeleteConfirmationModal
        isOpen={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => void remove()}
        title="Delete processing run"
        message="This removes the run's folder with everything processed in it. The original raw data is not touched."
        itemName={toDelete?.name}
      />
    </div>
  );
};

export default ProcessingRuns;
