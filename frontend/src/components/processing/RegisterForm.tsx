/** Step 3: adds the finished spectrum to the project, with its settings and its list. */
import { useState } from 'react';
import api from '../../services/api';
import {
  EXPERIMENTS,
  apiErrorText,
  likelyList,
  listsFor,
  processingUrl,
  type ExperimentType,
  type ProcessingRunDetail,
} from '../../lib/processing';
import { CheckField, Notice, NumberField, PRIMARY_BUTTON, SelectField, SubmitBar, TextField } from './fields';

interface Props {
  projectUuid: string;
  run: ProcessingRunDetail;
  onRegistered: (spectrumUuid: string) => void;
}

type NumberKey = 'delay' | 't_relax' | 'b1' | 'carrier' | 'temperature';

export default function RegisterForm({ projectUuid, run, onRegistered }: Props) {
  const [name, setName] = useState(run.name);
  const [type, setType] = useState<ExperimentType | ''>('');
  const [listFile, setListFile] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [hetnoeMode, setHetnoeMode] = useState('');
  const [numbers, setNumbers] = useState<Partial<Record<NumberKey, number>>>({
    // The temperature the carriers were calculated from: recorded, or typed by the user.
    temperature: run.recipe.conversion?.temperature ?? undefined,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const experiment = EXPERIMENTS.find((item) => item.value === type);
  const lists = listsFor(run.lists, type);
  const list = lists.find((item) => item.file === listFile);
  const unusable = run.lists.filter((item) => !item.usable);
  const fields: { field: NumberKey; label: string }[] = [
    ...(experiment?.fields ?? []),
    { field: 'temperature', label: 'Temperature (K)' },
  ];
  const wrong = fields.some(({ field }) => Number.isNaN(numbers[field]));
  const ready =
    name.trim() !== '' && !wrong && !isSaving && (!list?.needs_confirmation || confirmed);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError('');
    try {
      const values = Object.fromEntries(
        fields.map(({ field }) => [field, numbers[field]]).filter(([, value]) => value !== undefined),
      );
      const res = await api.post<{ spectrum_uuid: string }>(
        `${processingUrl(projectUuid, run.run_uuid)}/register`,
        {
          name: name.trim(),
          ...(type && { experiment_type: type }),
          ...(list && { list_file: list.file, confirm_list: confirmed }),
          ...(type === 'hetNOE' && hetnoeMode && { hetnoe_mode: hetnoeMode }),
          ...values,
        },
      );
      onRegistered(res.data.spectrum_uuid);
    } catch (err) {
      setError(apiErrorText(err, 'The spectrum could not be added.'));
      setIsSaving(false);
    }
  };

  const chooseList = (file: string) => {
    setListFile(file);
    setConfirmed(false);
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <TextField label="Name" value={name} onChange={setName} />
      <SelectField
        label="Experiment type"
        value={type}
        options={[
          { value: '', label: 'Set later' },
          ...EXPERIMENTS.map(({ value, label }) => ({ value, label })),
        ]}
        onChange={(value) => {
          const next = value as ExperimentType | '';
          setType(next);
          chooseList(likelyList(run.lists, next));
        }}
      />

      {lists.length > 0 && (
        <SelectField
          label="List of the planes"
          value={listFile}
          options={[
            { value: '', label: 'None' },
            ...lists.map((item) => ({ value: item.file, label: `${item.file} (${item.values})` })),
          ]}
          hint={list && !list.needs_confirmation ? list.message : undefined}
          onChange={chooseList}
        />
      )}
      {list?.needs_confirmation && (
        <Notice tone="warning">
          <p className="mb-2">{list.message}</p>
          <CheckField label="This is right" checked={confirmed} onChange={setConfirmed} />
        </Notice>
      )}
      {unusable.length > 0 && (
        <Notice tone="info">
          <ul className="space-y-1">
            {unusable.map((item) => (
              <li key={item.file}>{item.message}</li>
            ))}
          </ul>
        </Notice>
      )}

      {type === 'hetNOE' && (
        <SelectField
          label="Order of the planes"
          value={hetnoeMode}
          options={[
            { value: '', label: 'Set later' },
            { value: '0,1', label: 'Reference first, then saturated (0,1)' },
            { value: '1,0', label: 'Saturated first, then reference (1,0)' },
          ]}
          onChange={setHetnoeMode}
        />
      )}
      <div className="grid grid-cols-2 gap-3 items-end">
        {fields.map(({ field, label }) => (
          <NumberField
            key={field}
            label={label}
            value={numbers[field]}
            problem={Number.isNaN(numbers[field]) ? 'Enter a number.' : undefined}
            onChange={(value) => setNumbers((prev) => ({ ...prev, [field]: value }))}
          />
        ))}
      </div>
      <p className="text-xs text-slate-900 dark:text-slate-200">
        Everything but the processing itself can be changed later on the spectrum&apos;s page. The
        copy of the raw data is removed; the original stays where it is.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      <SubmitBar>
        <button type="submit" className={`${PRIMARY_BUTTON} w-full`} disabled={!ready}>
          {isSaving ? 'Adding…' : 'Add spectrum to project'}
        </button>
      </SubmitBar>
    </form>
  );
}
