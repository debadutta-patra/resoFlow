import { useEffect, useState } from 'react';
import api from '../../services/api';
import {
  apiErrorText,
  isActive,
  processingProblems,
  processingUrl,
  seriesAxis,
  type ProcessingForm,
  type ProcessingRunDetail,
} from '../../lib/processing';
import ProcessingFields from './ProcessingFields';
import { Notice, PRIMARY_BUTTON, SECONDARY_BUTTON, SubmitBar } from './fields';

interface Props {
  projectUuid: string;
  run: ProcessingRunDetail;
  /** Held by the page, since the viewer's phases go into it. */
  form: ProcessingForm | null;
  onChange: (form: ProcessingForm | null) => void;
  onSubmitted: (run: ProcessingRunDetail) => void;
}

/** Mounted once the data is converted, and anew after every conversion. */
export default function ProcessStep({ projectUuid, run, form, onChange, onSubmitted }: Props) {
  const url = processingUrl(projectUuid, run.run_uuid);
  const [saved] = useState(run.recipe.processing ?? null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    if (saved) {
      onChange(saved);
      return;
    }
    let current = true;
    onChange(null);
    api
      .get<ProcessingForm>(`${url}/processing-defaults`)
      .then(({ data }) => {
        if (!current) return;
        onChange(data);
        setError('');
      })
      .catch((err) => {
        if (current) setError(apiErrorText(err, 'The processing values could not be loaded.'));
      });
    return () => {
      current = false;
    };
  }, [url, saved, attempt, onChange]);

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
      <p className="text-sm text-slate-900 dark:text-slate-200">Loading…</p>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSending(true);
    setError('');
    try {
      const res = await api.post<ProcessingRunDetail>(`${url}/process`, { processing: form });
      onSubmitted(res.data);
    } catch (err) {
      setError(apiErrorText(err, 'The processing could not be started.'));
    } finally {
      setIsSending(false);
    }
  };

  const conversion = run.recipe.conversion;
  // The indirect axis of the planes is whichever of Y and Z is not the series.
  const indirect = conversion && seriesAxis(conversion) === 1 ? 2 : 1;
  const problems = processingProblems(form);
  const invalid = Object.keys(problems).length > 0;
  return (
    <form onSubmit={submit} className="space-y-6">
      <ProcessingFields
        form={form}
        onChange={onChange}
        labels={{
          x: conversion?.dims[0].label ?? 'direct axis',
          y: conversion?.dims[indirect].label ?? 'indirect axis',
        }}
        problems={problems}
      />
      {error && <Notice tone="error">{error}</Notice>}
      <SubmitBar>
        <button
          type="submit"
          className={`${PRIMARY_BUTTON} w-full`}
          disabled={invalid || isSending || isActive(run)}
        >
          {isSending ? 'Checking the values…' : run.stage === 'process' ? 'Process again' : 'Process'}
        </button>
      </SubmitBar>
    </form>
  );
}
