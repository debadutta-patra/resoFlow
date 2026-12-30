/** Step 3: adds the finished spectrum to the project, with its settings and its list. */
import { useState } from 'react';
import api from '../../services/api';
import {
  EXPERIMENTS,
  apiErrorText,
  likelyList,
  likelyType,
  listsFor,
  processingUrl,
  type ExperimentType,
  type ProcessingRunDetail,
} from '../../lib/processing';
import { hetnoeModeOf } from '../../lib/interleave';
import { CheckField, Notice, NumberField, PRIMARY_BUTTON, SelectField, SubmitBar, TextField } from './fields';

interface Props {
  projectUuid: string;
  run: ProcessingRunDetail;
  onRegistered: (spectrumUuid: string) => void;
}

type NumberKey = 'delay' | 't_relax' | 'b1' | 'carrier' | 'temperature';

export default function RegisterForm({ projectUuid, run, onRegistered }: Props) {
  // Another spectrum of the same data lends its settings, also when this one goes beside it.
  const earlier = run.replaceable.at(0);
  const [replaced, setReplaced] = useState(
    () => run.replaceable.find((spectrum) => !spectrum.obstacle)?.spectrum_uuid ?? '',
  );
  const [name, setName] = useState(
    run.replaceable.some((spectrum) => spectrum.name === run.name)
      ? `${run.name} (reprocessed)`
      : run.name,
  );
  const planesOfNoe = hetnoeModeOf(run.recipe.conversion?.interleave?.names);
  const [type, setType] = useState<ExperimentType | ''>(
    () =>
      EXPERIMENTS.find(({ value }) => value === earlier?.experiment_type)?.value ??
      (planesOfNoe ? 'hetNOE' : likelyType(run.lists)),
  );
  const [listFile, setListFile] = useState(() => likelyList(run.lists, type));
  const [confirmed, setConfirmed] = useState(false);
  const [hetnoeMode, setHetnoeMode] = useState(earlier?.hetnoe_mode ?? planesOfNoe);
  const [numbers, setNumbers] = useState<Partial<Record<NumberKey, number>>>({
    // The temperature the carriers were calculated from: recorded, or typed by the user.
    temperature: earlier?.temperature ?? run.recipe.conversion?.temperature ?? undefined,
    carrier: earlier?.carrier ?? run.recorded_carrier ?? undefined,
    delay: earlier?.delay ?? undefined,
    t_relax: earlier?.t_relax ?? undefined,
    b1: earlier?.b1 ?? undefined,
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

  const replace = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError('');
    try {
      await api.post(`${processingUrl(projectUuid, run.run_uuid)}/replace-spectrum`, {
        spectrum_uuid: replaced,
      });
      onRegistered(replaced);
    } catch (err) {
      setError(apiErrorText(err, 'The spectrum could not be replaced.'));
      setIsSaving(false);
    }
  };

  const chooseList = (file: string) => {
    setListFile(file);
    setConfirmed(false);
  };

  const target = run.replaceable.find((spectrum) => spectrum.spectrum_uuid === replaced);
  const free = run.replaceable.filter((spectrum) => !spectrum.obstacle);
  const inUse = run.replaceable.filter((spectrum) => spectrum.obstacle);
  const choice = (
    <>
      {free.length > 0 && (
        <SelectField
          label="Use the spectrum to"
          value={replaced}
          options={[
            ...free.map((spectrum) => ({
              value: spectrum.spectrum_uuid,
              label: `Replace the one of “${spectrum.name}”`,
            })),
            { value: '', label: 'Add another spectrum' },
          ]}
          onChange={setReplaced}
        />
      )}
      {inUse.map((spectrum) => (
        <Notice key={spectrum.spectrum_uuid} tone="info">
          “{spectrum.name}” was made from the same data and cannot be replaced. {spectrum.obstacle}
        </Notice>
      ))}
    </>
  );

  if (target) {
    return (
      <form onSubmit={replace} className="space-y-4">
        {choice}
        <p className="text-sm text-slate-900 dark:text-slate-200">
          “{target.name}” gets the new spectrum. Its settings, lists and peaks stay as they are.
        </p>
        {target.is_fitted && (
          <Notice tone="warning">
            Its peaks were fitted in the old spectrum. That fit is taken out; fit them again.
          </Notice>
        )}
        <p className="text-xs text-slate-900 dark:text-slate-200">
          The copy of the raw data is removed; the original stays where it is. The old spectrum
          stays in its own run until you delete that.
        </p>
        {error && <Notice tone="error">{error}</Notice>}
        <SubmitBar>
          <button type="submit" className={`${PRIMARY_BUTTON} w-full`} disabled={isSaving}>
            {isSaving ? 'Replacing…' : 'Replace spectrum'}
          </button>
        </SubmitBar>
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {choice}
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
            hint={
              field === 'carrier' && run.recorded_carrier != null
                ? `Recorded with the data: ${run.recorded_carrier}, on the scale of the list.`
                : undefined
            }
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
