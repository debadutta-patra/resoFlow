import { describe, expect, it } from 'vitest';
import { atConditions, conditionSets } from './conditions';

const named = (...keys: string[]) => Object.fromEntries(keys.map((key, i) => [key, i + 1]));

describe('conditionSets', () => {
  it('has one set without a label for a fit without conditions or with one temperature', () => {
    expect(conditionSets([{ kex_ab: 1 }, undefined])).toEqual([{ label: '', values: {} }]);
    expect(conditionSets([named('kex_ab, t->25.0c', 'pb, t->25.0c')])).toEqual([{ label: '', values: { T: '25.0' } }]);
  });

  it('does not take static fields for sets', () => {
    expect(conditionSets([named('r2_a, b0->500.0mhz', 'r2_a, b0->800.0mhz')])).toHaveLength(1);
  });

  it('orders temperatures by number and shows them once', () => {
    const sets = conditionSets([named('kex_ab, t->35.0c', 'KEX_AB, T->5.0C', 'kex_ab, t->5.0c', 'kex_ab, t->5.0c_err')]);
    expect(sets.map(s => s.label)).toEqual(['5.0 °C', '35.0 °C']);
  });

  it('names only the conditions that differ, and a shift for all concentrations makes no set', () => {
    const sets = conditionSets([
      named('kex_ab, t->25.0c, [p]->1.000e-03m, [l]->1.000e-04m', 'kex_ab, t->25.0c, [p]->1.000e-03m, [l]->5.000e-04m'),
      named('dw_ab, t->25.0c'),
    ]);
    expect(sets.map(s => s.label)).toEqual(['[L] 0.0001 M', '[L] 0.0005 M']);
  });
});

describe('atConditions', () => {
  it('drops the conditions from the names and leaves out the other sets', () => {
    const parameters = named('chi2', 'dw_ab, t->25.0c', 'dw_ab, t->25.0c_err', 'dw_ab, t->35.0c', 'r2_a, t->25.0c, b0->600.3mhz');
    const [cold, warm] = conditionSets([parameters]);
    expect(atConditions(parameters, cold)).toEqual({ chi2: 1, dw_ab: 2, dw_ab_err: 3, 'r2_a, b0->600.3mhz': 5, r2_a: 5 });
    expect(atConditions(parameters, warm)).toEqual({ chi2: 1, dw_ab: 4 });
  });

  it('gives a value that the sets share to each of them', () => {
    const parameters = named('kex_ab, t->25.0c, [l]->1.000e-04m', 'kex_ab, t->25.0c, [l]->5.000e-04m', 'dw_ab, t->25.0c');
    expect(conditionSets([parameters]).map(set => atConditions(parameters, set).dw_ab)).toEqual([3, 3]);
  });

  it('leaves the parameters of a fit without conditions as they are', () => {
    const parameters = named('kex_ab', 'r2_a', 'r2_a, b0->500.0mhz', 'r2_a, b0->800.0mhz');
    expect(atConditions(parameters, conditionSets([parameters])[0])).toEqual(parameters);
  });
});
