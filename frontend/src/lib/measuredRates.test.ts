import { describe, expect, it } from 'vitest';
import {
  applyMeasuredRates,
  clearMeasuredRates,
  fieldNote,
  measuredRateSource,
  residuesWithoutRate,
} from './measuredRates';
import type { ParameterConfig } from './parameterConfig';
import { configToToml } from './parameterToml';

const source = {
  analysis_uuid: 'r1-600', name: 'R1 at 600', analysis_type: 'R1', status: 'COMPLETED',
  parameters: JSON.stringify({ excludedResidues: ['12GLY'] }), spectra: [{ b0: 600.2 }],
};
const profiles = [
  { residue: '7N', full_residue: 'A7N' },
  { residue: '12N', full_residue: 'G12N' },
  { residue: '45N', full_residue: 'N45N' },
  { residue: '50N', full_residue: 'L50N' },
];
const empty: ParameterConfig = { globals: {}, residues: {} };
const apply = (config: ParameterConfig, rates: Parameters<typeof applyMeasuredRates>[3], from = source) =>
  applyMeasuredRates(config, 'r1_a', from, rates, profiles, 'now');

describe('applyMeasuredRates', () => {
  it('writes the rate of each residue to [R1_A]', () => {
    const { config, count } = apply(empty, [{ assignment: 'ALA7N-HN', rate: 1.81234, rate_err: 0.05 }, { assignment: 'L50', rate: 2.1 }]);
    expect(count).toBe(2);
    expect(config.residues['7N'].r1_a).toEqual({
      value: 1.8123, err: 0.05, source: { kind: 'inherited', sourceRunId: 'r1-600', sourceRunLabel: 'R1 at 600', at: 'now' },
    });
    expect(configToToml(config)).toContain('[R1_A]\n7N = 1.8123\n50N = 2.1');
  });

  it('leaves out rates that are not of this spin, not usable, or excluded in the source', () => {
    const { config, count } = apply(empty, [
      { assignment: 'N45ND2-HD21', rate: 0.9 }, // side chain of a residue in the fit
      { assignment: 'V7N-HN', rate: 1.5 }, // another amino acid
      { assignment: 'G12N-HN', rate: 1.4 }, // excluded in the relaxation analysis
      { assignment: 'L50N-HN', rate: NaN },
      { assignment: 'A99N-HN', rate: 1.6 }, // no CEST profile
    ]);
    expect(count).toBe(0);
    expect(config).toBe(empty);
  });

  it('replaces an earlier choice, and None removes only the measured rates', () => {
    const manual = { value: 3, source: { kind: 'manual' as const } };
    const start: ParameterConfig = { globals: {}, residues: { '7N': { cs_a: manual }, '12N': { r1_a: manual } } };
    const first = apply(start, [{ assignment: 'A7N-HN', rate: 1.8 }, { assignment: 'L50N-HN', rate: 2 }]).config;
    const second = apply(first, [{ assignment: 'A7N-HN', rate: 1.9 }], { ...source, analysis_uuid: 'other', name: 'Other' }).config;
    expect(measuredRateSource(second, 'r1_a')).toEqual({ id: 'other', label: 'Other' });
    expect(second.residues['7N'].r1_a?.value).toBe(1.9);
    expect(second.residues['50N']).toBeUndefined();
    expect(residuesWithoutRate(second, 'r1_a', profiles)).toEqual(['45N', '50N']);
    expect(clearMeasuredRates(second, 'r1_a')).toEqual(start);
  });

  it('does not take starting values of the last run for a measured rate', () => {
    const label = 'last run · STEP1';
    const config: ParameterConfig = {
      globals: {}, residues: { '7N': { r1_a: { value: 1, source: { kind: 'inherited', sourceRunId: label, sourceRunLabel: label, at: '' } } } },
    };
    expect(measuredRateSource(config, 'r1_a')).toBeNull();
    expect(clearMeasuredRates(config, 'r1_a')).toBe(config);
  });
});

describe('fieldNote', () => {
  it.each([
    [[{ b0: 600 }, { b0: 600.4 }], null],
    [[], null],
    [[{ b0: 800 }], 'measured at 600 MHz, the CEST data at 800 MHz'],
    [[{ b0: 600 }, { b0: 800 }], 'the CEST spectra are at several fields, and all start from the same rate'],
  ])('%j', (spectra, expected) => {
    expect(fieldNote(source, spectra)).toBe(expected);
  });
});
