import { AxiosError, AxiosHeaders } from 'axios';
import { describe, expect, it } from 'vitest';
import {
  apiErrorText,
  conversionProblems,
  describeRun,
  formPhase,
  hasSpectrum,
  isActive,
  isConverted,
  likelyList,
  listsFor,
  phasesOf,
  processingProblems,
  samePhase,
  sameProcessing,
  seriesAxis,
  setWindow,
  updateDim,
  withCarriersOf,
  withPhases,
  withSeriesAxis,
  type SeriesList,
} from './processing';
import { conversionForm, processingForm, runDetail } from './processing.fixtures';

const refused = (detail: unknown) =>
  new AxiosError('refused', '422', undefined, undefined, {
    data: { detail },
    status: 422,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe('state of a run', () => {
  it('waits for a job only once one was started', () => {
    // A copied run is PENDING too, but nothing is on its way.
    expect(isActive(runDetail())).toBe(false);
    expect(isActive(runDetail({ stage: 'convert' }))).toBe(true);
    expect(isActive(runDetail({ stage: 'process', status: 'FAILED' }))).toBe(false);
  });

  it('has a spectrum only after processing succeeded', () => {
    expect(hasSpectrum(runDetail({ stage: 'convert', status: 'COMPLETED' }))).toBe(false);
    expect(hasSpectrum(runDetail({ stage: 'process', status: 'RUNNING' }))).toBe(false);
    expect(hasSpectrum(runDetail({ stage: 'process', status: 'COMPLETED' }))).toBe(true);
    expect(hasSpectrum(runDetail({ stage: 'registered', status: 'COMPLETED' }))).toBe(true);
  });

  it('can be processed again after a failure, but not without converted data', () => {
    expect(isConverted(runDetail({ stage: 'process', status: 'FAILED' }))).toBe(true);
    expect(isConverted(runDetail({ stage: 'convert', status: 'FAILED' }))).toBe(false);
  });

  it('is described in words', () => {
    const added = { stage: 'registered', status: 'COMPLETED' } as const;
    expect(describeRun(runDetail({ ...added, in_project: true })).text).toBe('Added to the project');
    expect(describeRun(runDetail(added)).text).toBe('No longer in the project');
    expect(describeRun(runDetail()).text).toBe('Raw data copied');
    expect(describeRun(runDetail({ stage: 'convert', status: 'FAILED' }))).toEqual({
      text: 'Conversion failed',
      tone: 'bad',
    });
  });
});

describe('apiErrorText', () => {
  it("shows the server's reason", () => {
    expect(apiErrorText(refused('Convert the raw data first.'), 'x')).toBe(
      'Convert the raw data first.',
    );
    expect(
      apiErrorText(
        refused([{ loc: ['body', 'processing', 'x', 'p0'], msg: 'Value error, Not a number' }]),
        'x',
      ),
    ).toBe('processing › x › p0: Not a number');
  });

  it('falls back when there is none', () => {
    expect(apiErrorText(new Error('boom'), 'Could not load')).toBe('Could not load');
    expect(apiErrorText(refused([]), 'Could not load')).toBe('Could not load');
  });
});

describe('conversion form', () => {
  it('swaps the indirect axes with the order of the loops', () => {
    const form = conversionForm();
    expect(seriesAxis(form)).toBe(1);
    const outer = withSeriesAxis(form, 2);
    expect(seriesAxis(outer)).toBe(2);
    expect(outer.dims.map((dim) => dim.label)).toEqual(['HN', '15N', 'Tau']);
    expect(withSeriesAxis(outer, 1).dims).toEqual(form.dims);
    expect(withSeriesAxis(form, 1)).toBe(form);
  });

  it('takes new carrier positions without losing other edits, also with swapped axes', () => {
    const edited = updateDim(withSeriesAxis(conversionForm(), 2), 1, { swHz: 1700 });
    const fresh = conversionForm();
    fresh.dims[0].carPpm = 4.7;
    fresh.dims[2].carPpm = 118;
    fresh.temperature = null;
    const merged = withCarriersOf(edited, fresh);
    expect(merged.dims.map((dim) => dim.carPpm)).toEqual([4.7, 118, 0]);
    expect(merged.dims[1].swHz).toBe(1700);
    expect(merged.temperature).toBeNull();
  });

  it('accepts what spex filled in and names what is wrong', () => {
    expect(conversionProblems(conversionForm())).toEqual({});
    let form = updateDim(conversionForm(), 0, { n: 10.5, swHz: NaN, label: 'a b' });
    form = updateDim(form, 2, { t: 33 });
    expect(Object.keys(conversionProblems(form)).sort()).toEqual([
      'dims.0.label',
      'dims.0.n',
      'dims.0.swHz',
      'dims.2.t',
    ]);
    expect(conversionProblems({ ...conversionForm(), scale: 0 })).toHaveProperty('scale');
    // Half a complex point. A series may well have an odd number of planes.
    expect(Object.keys(conversionProblems(updateDim(conversionForm(), 2, { n: 31 })))).toEqual([
      'dims.2.n',
    ]);
    expect(conversionProblems(updateDim(conversionForm(), 1, { n: 3, t: 3 }))).toEqual({});
  });
});

describe('processing form', () => {
  it('accepts what spex filled in and names what is wrong', () => {
    expect(processingProblems(processingForm())).toEqual({});
    const form = processingForm();
    form.x.p0 = 'Auto';
    form.x.ext = { x1: '', xn: '5.5ppm; rm', sw: true };
    form.y.zf = { ...form.y.zf, count: NaN };
    form.y.lp = { mode: 'fb', ord: 1.5, pred: null };
    expect(Object.keys(processingProblems(form)).sort()).toEqual([
      'x.p0',
      'x.x1',
      'x.xn',
      'y.lp.ord',
      'y.zf',
    ]);
  });

  it('starts the parameters of a new window anew', () => {
    const form = setWindow(processingForm(), 'y', 'GM');
    expect(form.y.apod).toMatchObject({ window: 'GM', q1: '-10.0', q2: '15.0', q3: '0.0' });
    expect(setWindow(form, 'y', 'SP').y.apod.q3).toBe('1');
    expect(setWindow(setWindow(form, 'x', 'EM'), 'x', 'SP').x.apod.q3).toBe('2');
  });
});

describe('formPhase', () => {
  // 100 points kept of 400, from point 51 on.
  const axis = { size: 100, swHz: 1000, origHz: 500, obsMhz: 100 };
  const cut = { ...axis, ftSize: 400, extX1: 51 };
  const ppmOf = (point: number) => (500 + (1000 / 100) * (99 - point)) / 100;

  it('adds the correction to the phase the data already has', () => {
    const phase = formPhase(
      { ...axis, phase: { p0: -45, p1: 10 } },
      { p0: 15, p1: 0, pivotPpm: null },
    );
    expect(phase).toEqual({ p0: -30, p1: 10 });
  });

  it.each([
    ['the whole axis', axis, 100, 0],
    ['a region', cut, 400, 50],
  ])('turns each point of %s as the sliders did', (_name, shape, total, offset) => {
    const row = { p0: 20, p1: 90, pivotPpm: ppmOf(30) };
    const { p0, p1 } = formPhase(shape, row);
    for (const point of [0, 30, 99]) {
      const slider = row.p0 + (row.p1 * (point - 30)) / total;
      const script = p0 + (p1 * (point + offset)) / total;
      expect(script).toBeCloseTo(slider, 3);
    }
  });
});

describe('automatic phases', () => {
  it('takes a difference below the precision of the search as in phase, also across 180°', () => {
    expect([samePhase(-50, -52), samePhase(180, -179), samePhase(-219.9, 140)]).toEqual([true, true, true]);
    expect([samePhase(-50, -53), samePhase(0, 180)]).toEqual([false, false]);
  });

  it('changes only the phases of the form', () => {
    const phases = { x: { p0: -50, p1: 0 }, y: { p0: -90, p1: 3 } };
    const form = processingForm();
    const next = withPhases(form, phases);
    expect(phasesOf(next)).toEqual(phases);
    expect(withPhases(next, phasesOf(form))).toEqual(withPhases(form, phasesOf(form)));
  });
});

describe('lists', () => {
  const list = (file: string, kind: SeriesList['kind'], usable = true): SeriesList => ({
    file,
    kind,
    planes: 4,
    values: 4,
    reference_planes: 0,
    usable,
    needs_confirmation: false,
    message: '',
  });
  const lists = [list('vdlist', 'vdlist'), list('vclist', 'vclist'), list('fq3list', 'fqlist')];

  it('offers offsets for CEST only', () => {
    expect(listsFor(lists, 'CEST').map((l) => l.file)).toEqual(['fq3list']);
    expect(listsFor(lists, 'T1').map((l) => l.file)).toEqual(['vdlist', 'vclist']);
  });

  it('proposes a list only when there is no doubt', () => {
    expect(likelyList(lists, 'CPMG')).toBe('vclist');
    expect(likelyList(lists, 'hetNOE')).toBe('');
    expect(likelyList([...lists, list('fq2list', 'fqlist')], 'CEST')).toBe('');
    expect(likelyList([list('fq3list', 'fqlist', false)], 'CEST')).toBe('');
  });
});

describe('sameProcessing', () => {
  it('compares values, not how they were written down', () => {
    const form = processingForm();
    const { x, ...rest } = form;
    const { baseline, ...others } = x;
    const answer = { z: null, ...rest, x: { baseline, ...others } };
    expect(sameProcessing(form, answer)).toBe(true);
    // A baseline correction with NMRPipe's own order is not the same as none.
    expect(sameProcessing(form, { ...form, x: { ...x, baseline: null } })).toBe(false);
    expect(sameProcessing(form, { ...form, y: { ...form.y, p0: '1' } })).toBe(false);
  });
});
