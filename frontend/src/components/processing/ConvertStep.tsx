import { useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import {
  apiErrorText,
  conversionProblems,
  copiedLists,
  hasSpectrum,
  isActive,
  processingUrl,
  withCarriersOf,
  type Carriers,
  type ConversionForm,
  type ProcessingRunDetail,
} from '../../lib/processing';
import ConversionFields from './ConversionFields';
import { Notice, PRIMARY_BUTTON, SECONDARY_BUTTON, SubmitBar } from './fields';

interface Props {
  projectUuid: string;
  run: ProcessingRunDetail;
  onSubmitted: (run: ProcessingRunDetail) => void;
}

const RECORDED: Carriers = { calibration: 'h2o', temperature: null };

export default function ConvertStep({ projectUuid, run, onSubmitted }: Props) {
  const url = processingUrl(projectUuid, run.run_uuid);
  // What was sent last time. Read once: later answers of the server must not undo edits.
  const [saved] = useState(run.recipe.conversion ?? null);
  const [carriers, setCarriers] = useState<Carriers>(run.recipe.carriers ?? RECORDED);
  const [form, setForm] = useState<ConversionForm | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const latest = useRef(0);

  const [initialCarriers] = useState(carriers);
  useEffect(() => {
    let current = true;
    api
      .post<ConversionForm>(`${url}/conversion-defaults`, initialCarriers)
      .then(({ data }) => {
        if (!current) return;
        const { notes, choices, interleaveFound } = data;
        setForm(saved ? { ...saved, notes, choices, interleaveFound } : data);
        setError('');
      })
      .catch((err) => {
        if (current) setError(apiErrorText(err, 'The parameter files could not be read.'));
      });
    return () => {
      current = false;
    };
  }, [url, saved, initialCarriers, attempt]);

  if (!form) {
    return error ? (
      <div className="space-y-3">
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
    ) : (
      <p className="text-sm text-slate-900 dark:text-slate-200">Reading the parameter files…</p>
    );
  }

  const readCarriers = async (next: Carriers) => {
    const request = ++latest.current;
    const previous = carriers;
    setCarriers(next);
    setIsReading(true);
    setError('');
    try {
      const { data } = await api.post<ConversionForm>(`${url}/conversion-defaults`, next);
      if (request === latest.current) setForm((now) => now && withCarriersOf(now, data));
    } catch (err) {
      if (request === latest.current) {
        setCarriers(previous);
        setError(apiErrorText(err, 'The carrier positions could not be read.'));
      }
    } finally {
      if (request === latest.current) setIsReading(false);
    }
  };

  const problems = conversionProblems(form);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSending(true);
    setError('');
    try {
      const res = await api.post<ProcessingRunDetail>(`${url}/convert`, {
        conversion: form,
        carriers,
      });
      onSubmitted(res.data);
    } catch (err) {
      setError(apiErrorText(err, 'The conversion could not be started.'));
    } finally {
      setIsSending(false);
    }
  };

  const lists = copiedLists(run);
  const invalid = Object.keys(problems).length > 0;
  return (
    <form onSubmit={submit} className="space-y-6">
      {run.recipe.values_from && (
        <Notice tone="info">
          The values started with what was set by hand for “{run.recipe.values_from.name}”.
        </Notice>
      )}
      {lists.length > 0 && (
        <Notice tone="info">
          Found with the data: {lists.join(', ')}. The planes are numbered here; you choose their
          list in step 3, when the spectrum is added to the project.
        </Notice>
      )}
      <ConversionFields
        form={form}
        onChange={setForm}
        carriers={carriers}
        onCarriers={(next) => void readCarriers(next)}
        problems={problems}
      />
      {hasSpectrum(run) && (
        <Notice tone="warning">
          Converting again removes the processed spectrum and the processing values of this run.
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <SubmitBar>
        <button
          type="submit"
          className={`${PRIMARY_BUTTON} w-full`}
          disabled={invalid || isSending || isReading || isActive(run)}
        >
          {isSending ? 'Checking the values…' : saved || run.stage !== 'staged' ? 'Convert again' : 'Convert'}
        </button>
      </SubmitBar>
    </form>
  );
}
