/** Step 2: window, zero filling, phase and region for each axis. */
import {
  LP_MODES,
  SOLVENTS,
  WINDOWS,
  setWindow,
  updateAxis,
  withCurrent,
  type AxisKey,
  type Problems,
  type ProcessingAxis,
  type ProcessingForm,
} from '../../lib/processing';
import { CheckField, Group, More, NumberField, SelectField, TextField } from './fields';

interface Props {
  form: ProcessingForm;
  onChange: (form: ProcessingForm) => void;
  /** Nucleus labels of the two axes, from the conversion. */
  labels: Record<AxisKey, string>;
  problems: Problems;
}

const REGIONS = ['0%', '3%', '47%', '50%', '53%', '97%', '100%', '11.5ppm', '10.5ppm', '5.5ppm'];

export default function ProcessingFields({ form, onChange, labels, problems }: Props) {
  return (
    <div className="space-y-6">
      {(['x', 'y'] as const).map((key) => (
        <AxisFields
          key={key}
          axisKey={key}
          title={`${key.toUpperCase()}: ${labels[key]} (${key === 'x' ? 'direct' : 'indirect'})`}
          axis={form[key]}
          set={(patch) => onChange(updateAxis(form, key, patch))}
          onWindow={(window) => onChange(setWindow(form, key, window))}
          problems={problems}
        />
      ))}
    </div>
  );
}

function AxisFields({
  axisKey,
  title,
  axis,
  set,
  onWindow,
  problems,
}: {
  axisKey: AxisKey;
  title: string;
  axis: ProcessingAxis;
  set: (patch: Partial<ProcessingAxis>) => void;
  onWindow: (window: string) => void;
  problems: Problems;
}) {
  const { apod, zf, ft, lp, ext, baseline } = axis;
  const at = (field: string) => problems[`${axisKey}.${field}`];
  const setApod = (patch: Partial<typeof apod>) => set({ apod: { ...apod, ...patch } });
  const window = WINDOWS[apod.window];

  return (
    <Group title={title}>
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="Phase P0 (°)"
          value={axis.p0}
          problem={at('p0')}
          onChange={(p0) => set({ p0 })}
        />
        <TextField
          label="Phase P1 (°)"
          value={axis.p1}
          problem={at('p1')}
          onChange={(p1) => set({ p1 })}
        />
      </div>

      <SelectField
        label="Window"
        value={apod.window}
        options={withCurrent(Object.keys(WINDOWS), apod.window).map((value) => ({
          value,
          label: WINDOWS[value]?.label ?? value,
        }))}
        onChange={onWindow}
      />
      <div className="grid grid-cols-3 gap-3 items-end">
        {window?.parameters.map(({ field, label }) => (
          <TextField
            key={field}
            label={label}
            value={apod[field]}
            problem={at(field)}
            onChange={(value) => setApod({ [field]: value })}
          />
        ))}
      </div>

      {axisKey === 'x' && (
        <>
          <SelectField
            label="Solvent filter"
            value={axis.sol}
            options={SOLVENTS}
            onChange={(sol) => set({ sol })}
          />
          <CheckField
            label="Keep only a region"
            checked={!!ext}
            onChange={(on) => set({ ext: on ? { x1: '0%', xn: '100%', sw: true } : null })}
          />
          {ext && (
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="From"
                value={ext.x1}
                suggestions={REGIONS}
                problem={at('x1')}
                onChange={(x1) => set({ ext: { ...ext, x1 } })}
              />
              <TextField
                label="To"
                value={ext.xn}
                suggestions={REGIONS}
                problem={at('xn')}
                onChange={(xn) => set({ ext: { ...ext, xn } })}
              />
            </div>
          )}
        </>
      )}

      {axisKey === 'y' && (
        <>
          <CheckField
            label="Linear prediction"
            checked={!!lp}
            onChange={(on) => set({ lp: on ? { mode: 'fb', pred: null, ord: 8 } : null })}
          />
          {lp && (
            <div className="grid grid-cols-3 gap-3 items-end">
              <SelectField
                label="Method"
                value={lp.mode ?? ''}
                options={LP_MODES}
                onChange={(mode) => set({ lp: { ...lp, mode: mode || null } })}
              />
              <NumberField
                label="Order"
                value={lp.ord}
                placeholder="Default"
                problem={at('lp.ord')}
                onChange={(ord) => set({ lp: { ...lp, ord: ord ?? null } })}
              />
              <NumberField
                label="Points to add"
                value={lp.pred}
                placeholder="Default"
                problem={at('lp.pred')}
                onChange={(pred) => set({ lp: { ...lp, pred: pred ?? null } })}
              />
            </div>
          )}
        </>
      )}

      <SelectField
        label="Baseline correction"
        value={baseline ? String(baseline.ord ?? 'auto') : 'none'}
        options={[
          { value: 'none', label: 'None' },
          { value: 'auto', label: 'Automatic polynomial' },
          ...withCurrent(
            ['0', '1', '2', '3', '4'],
            String(baseline?.ord ?? 0),
          ).map((ord) => ({ value: ord, label: `Polynomial of order ${ord}` })),
        ]}
        onChange={(value) =>
          set({
            baseline: value === 'none' ? null : { ord: value === 'auto' ? null : Number(value) },
          })
        }
      />

      <More title={`More for ${axisKey.toUpperCase()}`}>
        <div className="grid grid-cols-2 gap-3 items-end">
          <SelectField
            label="Zero filling"
            value={zf.mode}
            options={[
              { value: 'zf', label: 'Double the points' },
              { value: 'size', label: 'Up to a size' },
              { value: 'pad', label: 'Add points' },
            ]}
            onChange={(mode) => set({ zf: { ...zf, mode } })}
          />
          <NumberField
            label={{ zf: 'Times', size: 'Size', pad: 'Points' }[zf.mode] ?? 'Count'}
            value={zf.count}
            problem={at('zf')}
            onChange={(count) => set({ zf: { ...zf, count: count ?? NaN } })}
          />
        </div>
        <CheckField
          label="Round up to a power of 2"
          checked={zf.auto}
          onChange={(auto) => set({ zf: { ...zf, auto } })}
        />
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <CheckField
            label="Reverse the spectrum"
            hint="FT -neg"
            checked={ft.neg}
            onChange={(neg) => set({ ft: { ...ft, neg } })}
          />
          <CheckField
            label="Swap the halves"
            hint="FT -alt"
            checked={ft.alt}
            onChange={(alt) => set({ ft: { ...ft, alt } })}
          />
          <CheckField
            label="Transform mode from the header"
            hint="FT -auto"
            checked={ft.auto}
            onChange={(auto) => set({ ft: { ...ft, auto } })}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 items-end">
          <TextField
            label="Extra exponential (Hz)"
            value={apod.elb}
            problem={at('elb')}
            onChange={(elb) => setApod({ elb })}
          />
          <TextField
            label="Extra Gaussian (Hz)"
            value={apod.glb}
            problem={at('glb')}
            onChange={(glb) => setApod({ glb })}
          />
          <TextField
            label="Gaussian offset (0–1)"
            value={apod.goff}
            problem={at('goff')}
            onChange={(goff) => setApod({ goff })}
          />
          <TextField
            label="First point scale"
            value={apod.c ?? ''}
            placeholder="Automatic"
            problem={at('c')}
            onChange={(c) => setApod({ c: c.trim() === '' ? null : c })}
          />
        </div>
        {ext && (
          <CheckField
            label="Adjust width and origin to the region"
            hint="EXT -sw"
            checked={ext.sw}
            onChange={(sw) => set({ ext: { ...ext, sw } })}
          />
        )}
      </More>
    </Group>
  );
}
