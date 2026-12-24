/** Starts a run: the raw data folder and a name. The server copies what it needs. */
import { useState } from 'react';
import { Folder } from 'lucide-react';
import api from '../../services/api';
import FileBrowserModal from '../FileBrowserModal';
import {
  apiErrorText,
  processingUrl,
  runNameFor,
  type ProcessingRun,
  type ProcessingRunDetail,
} from '../../lib/processing';
import {
  CheckField,
  Notice,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  SelectField,
  TextField,
} from './fields';

interface Props {
  projectUuid: string;
  /** The runs of the project; the finished ones can lend their values. */
  runs: ProcessingRun[];
  onClose: () => void;
  onCreated: (run: ProcessingRunDetail) => void;
}

export default function NewRunDialog({ projectUuid, runs, onClose, onCreated }: Props) {
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [valuesFrom, setValuesFrom] = useState('');
  const [startNow, setStartNow] = useState(false);
  const [isBrowsing, setIsBrowsing] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState('');

  const reusable = runs.filter((run) => run.reusable);

  /** The name follows the folder until the user types one. */
  const choosePath = (next: string) => {
    if (name === '' || name === runNameFor(path)) setName(runNameFor(next));
    setPath(next);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreating(true);
    setError('');
    try {
      const res = await api.post<ProcessingRunDetail>(processingUrl(projectUuid), {
        name: name.trim(),
        source_path: path.trim(),
        ...(valuesFrom && { values_from: valuesFrom, start: startNow }),
      });
      onCreated(res.data);
    } catch (err) {
      setError(apiErrorText(err, 'The run could not be started.'));
      setIsCreating(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-run-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !isBrowsing && !isCreating) onClose();
        }}
      >
        <form
          onSubmit={create}
          className="w-full max-w-lg bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4"
        >
          <h2 id="new-run-title" className="text-lg font-bold text-slate-900 dark:text-white">
            Process raw data
          </h2>
          <p className="text-sm text-slate-900 dark:text-slate-200">
            Choose the folder of a Bruker pseudo-3D experiment: the numbered one that holds the
            file ser. It is copied, never changed.
          </p>
          <div className="flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <TextField
                label="Experiment folder"
                value={path}
                onChange={choosePath}
                placeholder="/data/sample/10"
              />
            </div>
            <button type="button" className={SECONDARY_BUTTON} onClick={() => setIsBrowsing(true)}>
              <Folder className="w-4 h-4 mr-2" />
              Browse
            </button>
          </div>
          <TextField label="Name" value={name} onChange={setName} />
          {reusable.length > 0 && (
            <SelectField
              label="Values"
              value={valuesFrom}
              onChange={setValuesFrom}
              options={[
                { value: '', label: 'Read from the data' },
                ...reusable.map((run) => ({ value: run.run_uuid, label: `As in “${run.name}”` })),
              ]}
              hint={
                valuesFrom
                  ? 'What was set by hand there, and its processing values with the phases.'
                  : undefined
              }
            />
          )}
          {valuesFrom && (
            <CheckField
              label="Convert and process right away"
              checked={startNow}
              onChange={setStartNow}
            />
          )}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className={SECONDARY_BUTTON}
              onClick={onClose}
              disabled={isCreating}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={PRIMARY_BUTTON}
              disabled={!path.trim() || !name.trim() || isCreating}
            >
              {isCreating ? 'Copying the data…' : 'Start'}
            </button>
          </div>
        </form>
      </div>
      <FileBrowserModal
        isOpen={isBrowsing}
        onClose={() => setIsBrowsing(false)}
        onSelect={(chosen) => {
          setIsBrowsing(false);
          choosePath(chosen);
        }}
        selectType="directory"
      />
    </>
  );
}
