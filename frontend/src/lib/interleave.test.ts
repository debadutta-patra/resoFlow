import { describe, expect, it } from 'vitest';
import { describeRows, hetnoeModeOf, withExperiments } from './interleave';
import { conversionProblems, withCarriersOf, type ConversionForm } from './processing';
import { interleavedForm } from './processing.fixtures';

const split = (form: ConversionForm) => form.interleave!;

describe('split of a 2D', () => {
  it('takes whole groups of rows when the number of experiments changes', () => {
    const now = split(interleavedForm());
    const three = withExperiments(now, 3, now);
    expect(three).toMatchObject({ names: ['NONOE', 'NOE', 'Exp3'], rows: 60 });
    // The rows of the data, not those left by the number before.
    expect(withExperiments(three, 2, now).rows).toBe(64);
    // Typing a number passes through an empty field, and it may be any number.
    expect(withExperiments(now, NaN, now).names).toEqual([]);
    expect(withExperiments(now, 1e9, now).names).toHaveLength(513);
  });

  it('says what cannot be right', () => {
    const form = interleavedForm();
    expect(conversionProblems(form)).toEqual({});
    const problems = (patch: object) =>
      Object.keys(conversionProblems({ ...form, interleave: { ...split(form), ...patch } }));
    expect(problems({ rows: 62 })).toEqual(['interleave.rows']);
    expect(problems({ names: ['A'] })).toEqual(['interleave.names']);
    expect(problems({ names: ['A', '-ov'] })).toEqual(['interleave.names.1']);
    expect(Object.keys(conversionProblems(interleavedForm(false)))).toEqual(['interleave']);
    const single = form.dims.map((dim, i) => (i ? { ...dim, mode: 'TPPI' } : dim));
    expect(Object.keys(conversionProblems({ ...form, dims: single }))).toEqual(['dims.1.mode']);
  });

  it('stays when the carriers are read again', () => {
    const form = interleavedForm();
    form.interleave = { ...split(form), order: 'outer' };
    const fresh = interleavedForm();
    fresh.dims[1].carPpm = 118;
    const merged = withCarriersOf(form, fresh);
    expect(split(merged).order).toBe('outer');
    expect(merged.dims[1].carPpm).toBe(118);
  });

  it('shows the order of the rows', () => {
    const names = ['A', 'B', 'C'];
    expect(describeRows({ names, order: 'inner' })).toBe('A 1, B 1, …, A 2, B 2, …');
    expect(describeRows({ names, order: 'middle' })).toBe('A 1, A 2, B 1, B 2, …');
    expect(describeRows({ names, order: 'outer' })).toBe('all rows of A, then all of B, …');
  });

  it('knows a hetNOE by the names of its experiments', () => {
    expect(hetnoeModeOf(['NONOE', 'NOE'])).toBe('0,1');
    expect(hetnoeModeOf(['NOE', 'reference'])).toBe('1,0');
    expect(hetnoeModeOf(['Exp1', 'Exp2'])).toBe('');
    expect(hetnoeModeOf(undefined)).toBe('');
  });
});
