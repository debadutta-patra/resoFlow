/** Step 1: how the raw data was recorded. spex reads the values from the parameter files. */
import { useState } from 'react';
import {
  AQ2D_MODES,
  DIRECT_MODES,
  INDIRECT_MODES,
  is2D,
  seriesAxis,
  updateDim,
  withCurrent,
  withSeriesAxis,
  type Carriers,
  type ConversionForm,
  type Problems,
} from '../../lib/processing';
import { CheckField, Group, More, Notice, NumberField, SelectField, TextField } from './fields';
import InterleaveFields from './InterleaveFields';
import { isComposing } from '../../lib/composing';

interface Props {
  form: ConversionForm;
  onChange: (form: ConversionForm) => void;
  carriers: Carriers;
  /** Reads the carrier positions again; edits to them are lost. */
  onCarriers: (carriers: Carriers) => void;
  problems: Problems;
}

export default function ConversionFields({ form, onChange, carriers, onCarriers, problems }: Props) {
  const series = seriesAxis(form);
  const { options } = form;
  const setOptions = (patch: Partial<ConversionForm['options']>) =>
    onChange({ ...form, options: { ...options, ...patch } });

  return (
    <div className="space-y-6">
      {!!form.notes?.length && (
        <Notice tone="info">
          <ul className="space-y-1">
            {form.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </Notice>
      )}

      <Group title="Carrier positions">
        <SelectField
          label="Taken from"
          value={carriers.calibration}
          onChange={(value) =>
            onCarriers({ calibration: value as Carriers['calibration'], temperature: null })
          }
          options={[
            { value: 'h2o', label: 'Water signal at the sample temperature' },
            { value: 'o1', label: 'O1/BF1, as set on the spectrometer' },
          ]}
        />
        {carriers.calibration === 'h2o' && (
          <TemperatureField
            key={`${carriers.temperature ?? ''}`}
            carriers={carriers}
            used={form.temperature}
            onCarriers={onCarriers}
          />
        )}
      </Group>

      {!is2D(form) && (
        <Group title="Order of the loops">
          <SelectField
            label="The series of planes is"
            value={String(series)}
            onChange={(value) => {
              if (value !== '0') onChange(withSeriesAxis(form, Number(value) as 1 | 2));
            }}
            options={[
              ...(series === 0 ? [{ value: '0', label: 'Not clear' }] : []),
              { value: '1', label: 'Inner loop (planes first)' },
              { value: '2', label: 'Outer loop (one plane after the other)' },
            ]}
          />
        </Group>
      )}
      {is2D(form) && form.interleaveFound && (
        <InterleaveFields
          split={form.interleave ?? null}
          found={form.interleaveFound}
          onChange={(interleave) => onChange({ ...form, interleave })}
          problems={problems}
        />
      )}

      {form.dims.map((dim, i) => {
        const at = (field: string) => problems[`dims.${i}.${field}`];
        const set = (patch: Partial<typeof dim>) => onChange(updateDim(form, i, patch));
        const number = (value: number | undefined) => value ?? NaN;
        if (series !== 0 && i === series) {
          return (
            <Group key={i} title={`${'XYZ'[i]}: series of planes`}>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Planes"
                  value={dim.n}
                  problem={at('n') ?? at('t')}
                  onChange={(value) => set({ n: number(value), t: number(value) })}
                />
                <TextField
                  label="Label"
                  value={dim.label}
                  problem={at('label')}
                  onChange={(label) => set({ label })}
                />
              </div>
            </Group>
          );
        }
        return (
          <Group key={i} title={`${'XYZ'[i]}: ${i === 0 ? 'direct' : 'indirect'} dimension`}>
            <div className="grid grid-cols-2 gap-3">
              {!(is2D(form) && i === 1) && (
                <>
                  <NumberField
                    label="Points recorded (real + imaginary)"
                    value={dim.n}
                    problem={at('n')}
                    onChange={(value) => set({ n: number(value) })}
                  />
                  <NumberField
                    label="Points used (complex)"
                    value={dim.t}
                    problem={at('t')}
                    onChange={(value) => set({ t: number(value) })}
                  />
                </>
              )}
              <SelectField
                label="Acquisition mode"
                value={dim.mode}
                problem={at('mode')}
                options={withCurrent(i === 0 ? DIRECT_MODES : INDIRECT_MODES, dim.mode)}
                onChange={(mode) => set({ mode })}
              />
              <TextField
                label="Label"
                value={dim.label}
                problem={at('label')}
                onChange={(label) => set({ label })}
              />
              <NumberField
                label="Spectral width (Hz)"
                value={dim.swHz}
                problem={at('swHz')}
                suggestions={form.choices?.swHz}
                onChange={(value) => set({ swHz: number(value) })}
              />
              <NumberField
                label="Frequency (MHz)"
                value={dim.obsMhz}
                problem={at('obsMhz')}
                suggestions={form.choices?.obsMhz}
                onChange={(value) => set({ obsMhz: number(value) })}
              />
              <NumberField
                label="Carrier (ppm)"
                value={dim.carPpm}
                problem={at('carPpm')}
                suggestions={form.choices?.carPpm}
                onChange={(value) => set({ carPpm: number(value) })}
              />
            </div>
          </Group>
        );
      })}

      <More title="File format and scaling">
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label="2D mode"
            value={form.aq2d}
            options={withCurrent(AQ2D_MODES, form.aq2d)}
            onChange={(aq2d) => onChange({ ...form, aq2d })}
          />
          <NumberField
            label="Intensity scale"
            value={form.scale}
            placeholder="Not scaled"
            problem={problems.scale}
            onChange={(value) => onChange({ ...form, scale: value ?? null })}
          />
          <SelectField
            label="Byte order"
            value={options.bigEndian ? 'big' : 'little'}
            options={[
              { value: 'little', label: 'Little-endian' },
              { value: 'big', label: 'Big-endian' },
            ]}
            onChange={(value) => setOptions({ bigEndian: value === 'big' })}
          />
          <SelectField
            label="Data type"
            value={options.float64 ? 'float64' : 'int32'}
            options={[
              { value: 'int32', label: '32-bit integer' },
              { value: 'float64', label: '64-bit float' },
            ]}
            onChange={(value) => setOptions({ float64: value === 'float64' })}
          />
        </div>
        {options.digitalFilter && (
          <>
            <CheckField
              label="Remove the digital filter during conversion"
              hint="Otherwise it is removed during processing, which gives a better baseline"
              checked={options.dmx}
              onChange={(dmx) => setOptions({ dmx })}
            />
            <p className="text-xs text-slate-900 dark:text-slate-200">
              Digital filter: DECIM {options.digitalFilter.decim}, DSPFVS{' '}
              {options.digitalFilter.dspfvs}, GRPDLY {options.digitalFilter.grpdly}
            </p>
          </>
        )}
      </More>
    </div>
  );
}

/** Sent when the field is left, since every new value reads the parameters again. */
function TemperatureField({
  carriers,
  used,
  onCarriers,
}: {
  carriers: Carriers;
  used: number | null;
  onCarriers: (carriers: Carriers) => void;
}) {
  const [draft, setDraft] = useState<number | undefined>(
    carriers.temperature ?? undefined,
  );
  const wrong = draft !== undefined && !(draft > 200 && draft < 400);
  const commit = () => {
    if (!wrong && (draft ?? null) !== (carriers.temperature ?? null)) {
      onCarriers({ calibration: 'h2o', temperature: draft ?? null });
    }
  };
  return (
    <div
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !isComposing(e)) commit();
      }}
    >
      <NumberField
        label="Sample temperature (K)"
        value={draft}
        onChange={setDraft}
        placeholder={used !== null ? `${used} (recorded)` : 'As recorded'}
        problem={wrong ? 'Enter a temperature between 200 and 400 K.' : undefined}
        hint="Empty: the temperature recorded with the data. A new value replaces the carrier positions below."
      />
    </div>
  );
}
