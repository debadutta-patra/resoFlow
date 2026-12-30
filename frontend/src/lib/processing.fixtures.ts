/** Forms as spex returns them for a small pseudo-3D, for tests. */
import type { Interleave } from './interleave';
import type { ConversionForm, ProcessingAxis, ProcessingForm, ProcessingRunDetail } from './processing';

export const conversionForm = (): ConversionForm => ({
  vendor: 'bruker',
  dims: [
    { n: 512, t: 256, mode: 'DQD', swHz: 8000, obsMhz: 600.26, carPpm: 4.771, label: 'HN' },
    { n: 4, t: 4, mode: 'Real', swHz: 4, obsMhz: 1, carPpm: 0, label: 'Tau' },
    { n: 32, t: 16, mode: 'Complex', swHz: 1800, obsMhz: 60.83, carPpm: 117.8, label: '15N' },
  ],
  aq2d: 'Complex',
  options: { vendor: 'bruker', bigEndian: false, digitalFilter: null, float64: false, dmx: false },
  scale: 1000,
  temperature: 298.15,
  notes: ['Pseudo-3D: a series of 4 planes.'],
  choices: { carPpm: [{ value: 118, source: '(O1/BF1) 15N' }] },
});

/** A 2D of a hetNOE and its reference, as spex returns it when the pulse program is clear or not. */
export const interleavedForm = (certain = true): ConversionForm => {
  const form = conversionForm();
  const proposal: Interleave = {
    names: ['NONOE', 'NOE'],
    order: 'inner',
    rows: 64,
    output: 'separate',
    coefficients: [],
  };
  return {
    ...form,
    dims: [form.dims[0], { ...form.dims[2], n: 64, t: 32 }],
    notes: [],
    interleave: certain ? proposal : null,
    interleaveFound: { proposal, certain, evidence: 'x2 loop changes l0, inside igrad EA.' },
  };
};

const axis = (patch: Partial<ProcessingAxis>): ProcessingAxis => ({
  sol: 'none',
  lp: null,
  apod: { window: 'SP', q1: '0.5', q2: '0.95', q3: '1', elb: '0.0', glb: '0.0', goff: '0.0', c: null },
  zf: { mode: 'zf', count: 1, auto: true },
  ft: { neg: false, alt: false, auto: false },
  p0: '0.0',
  p1: '0.0',
  ext: null,
  baseline: null,
  ...patch,
});

export const processingForm = (): ProcessingForm => ({
  x: axis({ sol: 'sol', ext: { x1: '3%', xn: '47%', sw: true }, baseline: { ord: null } }),
  y: axis({}),
  pseudo3d: true,
});

export const runDetail = (patch: Partial<ProcessingRunDetail> = {}): ProcessingRunDetail => ({
  run_uuid: 'r1',
  name: 'Relaxation',
  stage: 'staged',
  status: 'PENDING',
  source_path: '/data/sample/10',
  warnings: [],
  error_message: null,
  spex_version: '0.1.0',
  nmrpipe_version: null,
  reusable: false,
  in_project: false,
  created_at: '2026-01-02T10:00:00',
  completed_at: null,
  recipe: { carriers: { calibration: 'h2o', temperature: null } },
  lists: [],
  replaceable: [],
  ...patch,
});
