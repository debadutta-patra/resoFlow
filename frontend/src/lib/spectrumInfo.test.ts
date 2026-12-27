import { describe, expect, it } from 'vitest';
import { formOf, infoPayload, invalidNumbers, missingInfo, shortPath } from './spectrumInfo';

const form = (values = {}) => ({ ...formOf({}), ...values });

describe('spectrum information', () => {
  it('sends numbers as numbers and empty values as null', () => {
    const payload = infoPayload(form({ file_path: ' /a.ft2 ', b0: '800.25', carrier: '0', delay: '-' }));
    expect(payload).toMatchObject({ file_path: '/a.ft2', b0: 800.25, carrier: 0, delay: null, t_relax: null, results_json_path: null });
  });

  it('keeps a value of zero in the form', () => {
    expect(formOf({ b1: 0 }).b1).toBe('0');
  });

  it('finds text that is not a number, but not one still being typed', () => {
    expect(invalidNumbers(form({ b0: '600 MHz', carrier: '-', b1: '25' }))).toEqual(['b0']);
  });

  it('asks a CPMG spectrum for either list, and then for its delay', () => {
    expect(missingInfo(form({ experiment_type: 'CPMG-RD' }))).toMatch(/^Either VC List/);
    expect(missingInfo(form({ experiment_type: 'CPMG-RD', vdlist_path: '/vd' }))).toMatch(/^T-Relax/);
    expect(missingInfo(form({ experiment_type: 'CPMG-RD', vdlist_path: '/vd', t_relax: '0.04' }))).toBeNull();
  });

  it('shortens long paths only', () => {
    expect(shortPath('/data/project/processing/ab12/spectrum.ft2')).toBe('…/processing/ab12/spectrum.ft2');
    expect(shortPath('/data/processing/cff87eb74eee42ad9b673f8cdae20275/spectrum.ft2')).toBe('…/processing/cff87eb7…/spectrum.ft2');
    expect(shortPath('/data/T1.ft2')).toBe('/data/T1.ft2');
  });
});
