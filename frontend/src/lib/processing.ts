/**
 * Processing of raw pseudo-3D data: the forms, what can be checked in them before
 * they are sent, and how a phase found in the viewer becomes a phase of the form.
 *
 * The field names are spex's (see backend services/processing/recipe.py). spex
 * decides whether values are valid; the checks here only spare a round trip.
 */
import axios from 'axios';
import { interleaveProblems, type Interleave, type InterleaveFound } from './interleave';

export type RunStage = 'staged' | 'convert' | 'process' | 'registered';
export type RunStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export interface Carriers {
  calibration: 'h2o' | 'o1';
  temperature?: number | null;
}

export interface ConversionAxis {
  n: number;
  t: number;
  mode: string;
  swHz: number;
  obsMhz: number;
  carPpm: number;
  label: string;
}

export interface SuggestedValue {
  value: number;
  source: string;
}

export interface ConversionForm {
  vendor: 'bruker';
  /** Three axes, or two for a 2D that is split into the planes of a series. */
  dims: ConversionAxis[];
  aq2d: string;
  options: {
    vendor: 'bruker';
    bigEndian: boolean;
    digitalFilter: { decim: string; dspfvs: string; grpdly: string } | null;
    float64: boolean;
    dmx: boolean;
  };
  scale: number | null;
  temperature: number | null;
  notes?: string[];
  choices?: Partial<Record<'swHz' | 'obsMhz' | 'carPpm', SuggestedValue[]>>;
  /** How the rows of a 2D are split; null until the user has said that they are to be. */
  interleave?: Interleave | null;
  interleaveFound?: InterleaveFound | null;
}

export interface ProcessingAxis {
  sol: string;
  lp: { mode: string | null; pred: number | null; ord: number | null } | null;
  apod: {
    window: string;
    q1: string;
    q2: string;
    q3: string;
    elb: string;
    glb: string;
    goff: string;
    c: string | null;
  };
  zf: { mode: string; count: number; auto: boolean };
  ft: { neg: boolean; alt: boolean; auto: boolean };
  p0: string;
  p1: string;
  ext: { x1: string; xn: string; sw: boolean } | null;
  baseline: { ord: number | null } | null;
}

export type ProcessingForm = Record<'x' | 'y', ProcessingAxis> & {
  pseudo3d: true;
  /** Options for NMRPipe's search, used while P0 of X is `Auto`. */
  autophase?: Record<string, unknown> | null;
};

export interface SeriesList {
  file: string;
  kind: 'vdlist' | 'vclist' | 'vplist' | 'fqlist';
  planes: number;
  values: number;
  reference_planes: number;
  usable: boolean;
  needs_confirmation: boolean;
  message: string;
}

export interface ProcessingRun {
  run_uuid: string;
  name: string;
  stage: RunStage;
  status: RunStatus;
  source_path: string;
  warnings: string[] | null;
  error_message: string | null;
  spex_version: string | null;
  nmrpipe_version: string | null;
  /** Whether other experiments can take over its values. */
  reusable: boolean;
  /** Whether a spectrum of the project has its file. */
  in_project: boolean;
  created_at: string | null;
  completed_at: string | null;
}

/** A spectrum of the project made from the same raw data as a run. */
export interface ReplaceableSpectrum {
  spectrum_uuid: string;
  name: string;
  is_fitted: boolean;
  /** Why it cannot be replaced. */
  obstacle: string | null;
  experiment_type: string | null;
  delay: number | null;
  t_relax: number | null;
  b1: number | null;
  temperature: number | null;
  carrier: number | null;
  hetnoe_mode: string | null;
}

export interface ProcessingRunDetail extends ProcessingRun {
  recipe: {
    carriers?: Carriers;
    conversion?: ConversionForm | null;
    processing?: ProcessingForm | null;
    planes?: number;
    /** The raw data: where it came from and the names of the files that were copied. */
    source?: { files?: string[] };
    /** The run whose values the forms started with. */
    values_from?: { run_uuid: string; name: string };
  };
  lists: SeriesList[];
  /** Once processed: the spectra its result could replace, or why not. */
  replaceable: ReplaceableSpectrum[];
  /** Carrier of the indirect axis in ppm (O/BF), once the data is converted. */
  recorded_carrier?: number | null;
}

/** A pseudo-3D experiment in the folder a run's raw data came from. */
export interface RelatedExperiment {
  path: string;
  name: string;
  title: string;
  pulse_program: string;
  alike: boolean;
  used_by: string | null;
}

export const processingUrl = (projectUuid: string, runUuid?: string): string =>
  `/api/projects/${projectUuid}/processing${runUuid ? `/${runUuid}` : ''}`;

/** "sample 1/10" for TopSpin's numbered experiment folders, else the folder's own name. */
export function runNameFor(path: string): string {
  const parts = path.split('/').filter(Boolean);
  const last = parts.at(-1) ?? '';
  return /^\d+$/.test(last) && parts.length > 1 ? `${parts.at(-2)}/${last}` : last;
}

// --- state of a run ---------------------------------------------------------------------

export const isActive = (run: ProcessingRun): boolean =>
  run.stage !== 'staged' && (run.status === 'PENDING' || run.status === 'RUNNING');

export const isConverted = (run: ProcessingRun): boolean =>
  run.stage === 'process' || (run.stage === 'convert' && run.status === 'COMPLETED');

export const hasSpectrum = (run: ProcessingRun): boolean =>
  run.stage === 'registered' || (run.stage === 'process' && run.status === 'COMPLETED');

export type RunTone = 'neutral' | 'busy' | 'good' | 'bad';

/** A run's state in a few words. */
export function describeRun(run: ProcessingRun): { text: string; tone: RunTone } {
  if (run.stage === 'staged') {
    return run.error_message
      ? { text: 'Values need a check', tone: 'bad' }
      : { text: 'Raw data copied', tone: 'neutral' };
  }
  if (run.stage === 'registered') {
    return run.in_project
      ? { text: 'Added to the project', tone: 'good' }
      : { text: 'No longer in the project', tone: 'neutral' };
  }
  const what = run.stage === 'convert' ? 'Conversion' : 'Processing';
  switch (run.status) {
    case 'PENDING':
      return { text: `${what} waiting to start`, tone: 'busy' };
    case 'RUNNING':
      return { text: `${what} running`, tone: 'busy' };
    case 'FAILED':
      return { text: `${what} failed`, tone: 'bad' };
    case 'CANCELLED':
      return { text: `${what} cancelled`, tone: 'neutral' };
    default:
      return run.stage === 'convert'
        ? { text: 'Converted', tone: 'neutral' }
        : { text: 'Processed, not added yet', tone: 'good' };
  }
}

/** The server's own words for a refused request. */
export function apiErrorText(err: unknown, fallback: string): string {
  const detail = axios.isAxiosError(err) ? err.response?.data?.detail : undefined;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    return detail
      .map((item: { loc?: unknown[]; msg?: string }) => {
        const where = (item.loc ?? []).filter((part) => part !== 'body').join(' › ');
        const what = (item.msg ?? 'not valid').replace(/^Value error, /, '');
        return where ? `${where}: ${what}` : what;
      })
      .join('\n');
  }
  return fallback;
}

// --- conversion form --------------------------------------------------------------------

export const DIRECT_MODES = ['DQD', 'Complex', 'Real', 'Sequential'];
export const INDIRECT_MODES = [
  'Complex',
  'Rance-Kay',
  'Echo-AntiEcho',
  'TPPI',
  'States',
  'States-TPPI',
];
export const AQ2D_MODES = ['Complex', 'States', 'Real', 'TPPI', 'Magnitude'];

/** `value` first when the menu lacks it, so a select never shows something else than is set. */
export const withCurrent = (options: string[], value: string): string[] =>
  options.includes(value) ? options : [value, ...options];

/** Whether the data is a 2D, whose rows belong to several experiments. */
export const is2D = (form: ConversionForm): boolean => form.dims.length === 2;

/** Which of the two indirect axes (1 = Y, 2 = Z) is the series of planes; 0 when unclear or a 2D. */
export function seriesAxis(form: ConversionForm): 0 | 1 | 2 {
  if (is2D(form)) return 0;
  const real = ([1, 2] as const).filter((i) => form.dims[i].mode === 'Real');
  return real.length === 1 ? real[0] : 0;
}

/** Y and Z change places when the loops ran the other way round. */
export function withSeriesAxis(form: ConversionForm, axis: 1 | 2): ConversionForm {
  if (seriesAxis(form) === axis) return form;
  const [x, y, z] = form.dims;
  return { ...form, dims: [x, z, y] };
}

/** `form` with the carrier positions of `fresh`, spex's form for another carrier source. */
export function withCarriersOf(form: ConversionForm, fresh: ConversionForm): ConversionForm {
  const series = seriesAxis(form);
  const { dims } = series === 0 ? fresh : withSeriesAxis(fresh, series);
  return {
    ...form,
    dims: form.dims.map((dim, i) => ({ ...dim, carPpm: dims[i].carPpm })),
    temperature: fresh.temperature,
    notes: fresh.notes,
    choices: fresh.choices,
  };
}

export function updateDim(
  form: ConversionForm,
  index: number,
  patch: Partial<ConversionAxis>,
): ConversionForm {
  return { ...form, dims: form.dims.map((dim, i) => (i === index ? { ...dim, ...patch } : dim)) };
}

/** Problems by field path (`dims.1.swHz`). */
export type Problems = Record<string, string>;

const LABEL = /^[A-Za-z0-9_+-]{1,16}$/;

const isCount = (value: number): boolean => Number.isInteger(value) && value > 0;

const UNPAIRED_MODES = ['Real', 'TPPI', 'Sequential'];

function checkSizes(
  dim: ConversionAxis,
  index: number,
  at: (field: string) => string,
  problems: Problems,
): void {
  if (!isCount(dim.n)) problems[at('n')] = 'Enter a whole number of points.';
  else if (index > 0 && !UNPAIRED_MODES.includes(dim.mode) && dim.n % 2) {
    problems[at('n')] = 'Enter an even number: two make one complex point.';
  }
  if (!isCount(dim.t)) problems[at('t')] = 'Enter a whole number of points.';
  else if (isCount(dim.n) && dim.t > dim.n) {
    problems[at('t')] = 'Cannot be more than the recorded points.';
  }
}

export function conversionProblems(form: ConversionForm): Problems {
  const problems: Problems = is2D(form) ? interleaveProblems(form) : {};
  form.dims.forEach((dim, i) => {
    const at = (field: string) => `dims.${i}.${field}`;
    // The rows to split say how many points the indirect axis of a 2D has.
    if (is2D(form) && i === 1) {
      if (UNPAIRED_MODES.includes(dim.mode)) {
        problems[at('mode')] = 'Two rows must make one complex point. Choose another mode.';
      }
    } else checkSizes(dim, i, at, problems);
    if (!(dim.swHz > 0)) problems[at('swHz')] = 'Enter a spectral width above 0.';
    if (!(dim.obsMhz > 0)) problems[at('obsMhz')] = 'Enter a frequency above 0.';
    if (!Number.isFinite(dim.carPpm)) problems[at('carPpm')] = 'Enter a number.';
    if (!LABEL.test(dim.label)) {
      problems[at('label')] = 'Use 1 to 16 letters, digits, "_", "+" or "-".';
    }
  });
  if (form.scale !== null && !(Number.isFinite(form.scale) && form.scale !== 0)) {
    problems.scale = 'Enter a number other than 0.';
  }
  return problems;
}

// --- processing form --------------------------------------------------------------------

/** A value whatever the order of its keys; one that is not set is left out. */
const canonical = (value: unknown): unknown =>
  value !== null && typeof value === 'object'
    ? Object.entries(value)
        .filter(([, part]) => part !== null && part !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, part]) => [key, canonical(part)])
    : value;

/** Whether two forms process the data in the same way. */
export const sameProcessing = (a: ProcessingForm, b: ProcessingForm): boolean =>
  JSON.stringify(canonical([a.x, a.y, a.autophase])) === JSON.stringify(canonical([b.x, b.y, b.autophase]));

// --- registration -----------------------------------------------------------------------

export type ExperimentType = 'T1' | 'T2' | 'hetNOE' | 'CPMG-RD' | 'CPMG' | 'CEST';

/** `field`s an experiment type needs besides the list, as on the spectrum's own page. */
export const EXPERIMENTS: {
  value: ExperimentType;
  label: string;
  list: SeriesList['kind'] | null;
  fields: { field: 'delay' | 't_relax' | 'b1' | 'carrier'; label: string }[];
}[] = [
  { value: 'T1', label: 'T1', list: 'vdlist', fields: [] },
  { value: 'T2', label: 'T2', list: 'vclist', fields: [{ field: 'delay', label: 'Delay (s)' }] },
  { value: 'hetNOE', label: 'hetNOE', list: null, fields: [] },
  {
    value: 'CPMG-RD',
    label: 'CPMG-RD',
    list: 'vclist',
    fields: [{ field: 't_relax', label: 'T-Relax (s)' }],
  },
  {
    value: 'CPMG',
    label: 'CPMG',
    list: 'vclist',
    fields: [{ field: 't_relax', label: 'T-Relax (s)' }],
  },
  {
    value: 'CEST',
    label: 'CEST',
    list: 'fqlist',
    fields: [
      { field: 'b1', label: 'B1 (Hz)' },
      { field: 't_relax', label: 'T-Relax (s)' },
      { field: 'carrier', label: '15N carrier during irradiation (ppm)' },
    ],
  },
];

/** The lists that can go with an experiment type; without one, all but the CEST offsets. */
export function listsFor(lists: SeriesList[], type: ExperimentType | ''): SeriesList[] {
  return lists.filter((list) => list.usable && (list.kind === 'fqlist') === (type === 'CEST'));
}

/** Lists among the copied files that can be added with the spectrum. */
export const copiedLists = (run: ProcessingRunDetail): string[] =>
  (run.recipe.source?.files ?? []).filter((name) => /^(vdlist|vclist|fq[1-8]list)$/.test(name));

/** CEST when offsets are the only list that fits; other lists leave the type open. */
export function likelyType(lists: SeriesList[]): ExperimentType | '' {
  const usable = lists.filter((list) => list.usable);
  return usable.length > 0 && usable.every((list) => list.kind === 'fqlist') ? 'CEST' : '';
}

/** The list to propose: the one of the usual kind, and only when there is no other. */
export function likelyList(lists: SeriesList[], type: ExperimentType | ''): string {
  const kind = EXPERIMENTS.find((experiment) => experiment.value === type)?.list;
  const fitting = listsFor(lists, type).filter((list) => list.kind === kind);
  return fitting.length === 1 ? fitting[0].file : '';
}
