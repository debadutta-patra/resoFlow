import { Suspense, lazy, useEffect, useState } from 'react';
import api from '../../services/api';
import {
  apiErrorText,
  processingUrl,
  type ProcessingForm,
  type ProcessingRunDetail,
} from '../../lib/processing';
import type { ProcessingHost } from '../../lib/spexProcessing';
import { Notice, SECONDARY_BUTTON } from './fields';

const SpexProcessing = lazy(() => import('./SpexProcessing'));

interface Props extends ProcessingHost {
  projectUuid: string;
  run: ProcessingRunDetail;
  /** Whether spex's processing panel is open; without it, this is the view of the data. */
  withPanel: boolean;
}

const MESSAGE = 'p-4 text-sm text-slate-900 dark:text-slate-200';

/**
 * spex's window with the values it starts with: those of the last job, or the usual ones for
 * the data. Mounted once the data is converted, and anew after every conversion.
 */
export default function ProcessStep({ projectUuid, run, ...window }: Props) {
  const url = processingUrl(projectUuid, run.run_uuid);
  const [form, setForm] = useState<ProcessingForm | null>(run.recipe.processing ?? null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const isMissing = form === null;

  useEffect(() => {
    if (!isMissing) return;
    let current = true;
    api
      .get<ProcessingForm>(`${url}/processing-defaults`)
      .then(({ data }) => {
        if (current) setForm(data);
      })
      .catch((err) => {
        if (current) setError(apiErrorText(err, 'The processing values could not be loaded.'));
      });
    return () => {
      current = false;
    };
  }, [url, isMissing, attempt]);

  if (form) {
    return (
      <Suspense fallback={<p className={MESSAGE}>Loading the viewer…</p>}>
        <SpexProcessing projectUuid={projectUuid} run={run} form={form} {...window} />
      </Suspense>
    );
  }
  if (!error) return <p className={MESSAGE}>Loading the values…</p>;
  return (
    <div className="p-4 space-y-3">
      <Notice tone="error">{error}</Notice>
      <button
        type="button"
        className={SECONDARY_BUTTON}
        onClick={() => {
          setError('');
          setAttempt((n) => n + 1);
        }}
      >
        Try again
      </button>
    </div>
  );
}
