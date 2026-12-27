import { describe, expect, it } from 'vitest';
import { type ChemexProgress, chemexSteps, preparedCount, runBlockedReason } from './analysisSteps';

const fitted: ChemexProgress<'pick_cest'> = {
  experiments: { count: 2, nucleus: '15N' },
  reviews: { pick_cest: { reviewed: 66, total: 66 } },
  parameters: { ready: true, staleCount: 0 },
  method: { stepCount: 2, errors: [] },
  run: { status: 'COMPLETED', isRunning: false },
  results: { redchi: 1.584, residueCount: 29 },
};
const unfitted = { ...fitted, run: { status: 'NOT_STARTED', isRunning: false }, results: null };
const nextOf = (p: ChemexProgress<string>) => Object.entries(chemexSteps(p)).filter(([, s]) => s.next).map(([id]) => id);

it('counts the prepared spectra from the files, or else from the profiles made of them', () => {
  const measured = (n: number) => ({ experiments: Array(n).fill({}) });
  expect(preparedCount([{}, {}], [measured(3)])).toBe(2);
  expect(preparedCount([], [measured(1), measured(2)], [measured(2)])).toBe(4);
  expect(preparedCount([], [])).toBe(0);
});

describe('steps of an analysis', () => {
  it('are all done after a fit, with nothing left to do', () => {
    const steps = chemexSteps(fitted);
    expect(Object.values(steps).every(s => s.state === 'done')).toBe(true);
    expect(steps.experiments.note).toBe('2 spectra · 15N');
    expect(steps.results.note).toBe('χ²ᵣ 1.58 · 29 residues');
    expect(nextOf(fitted)).toEqual([]);
    expect(runBlockedReason(fitted)).toBeNull();
  });

  it('start with the spectra', () => {
    const empty = { ...unfitted, experiments: { count: 0 }, reviews: { pick_cest: { reviewed: 0, total: 0 } }, method: { stepCount: 1, errors: ['No residues'] } };
    const steps = chemexSteps(empty);
    expect(nextOf(empty)).toEqual(['experiments']);
    expect([steps.pick_cest, steps.parameters, steps.methods, steps.logs, steps.results].map(s => s.state)).toEqual(Array(5).fill('blocked'));
    expect(runBlockedReason(empty)).toMatch(/generate the data files/);
  });

  it('go on with the review, then with the run', () => {
    expect(nextOf({ ...unfitted, reviews: { pick_cest: { reviewed: 24, total: 66 } } })).toEqual(['pick_cest']);
    expect(nextOf(unfitted)).toEqual(['logs']);
    expect(chemexSteps(unfitted).logs.note).toBe('Press Run ChemEx');
  });

  it('do not ask for a review that was skipped before a fit', () => {
    const skipped = { ...fitted, reviews: { pick_cest: { reviewed: 3, total: 66 } } };
    expect(nextOf(skipped)).toEqual([]);
    expect(chemexSteps(skipped).pick_cest.state).toBe('todo');
  });

  it('say why a run cannot start, before anything that only needs a look', () => {
    const broken = { ...fitted, parameters: { ready: true, staleCount: 1 }, method: { stepCount: 2, errors: ['Unknown parameter KEXX', 'other'] } };
    const steps = chemexSteps(broken);
    expect(nextOf(broken)).toEqual(['methods']);
    expect(steps.methods).toMatchObject({ note: '2 errors', state: 'warn', hint: 'Cannot run: Unknown parameter KEXX' });
    expect(steps.parameters).toMatchObject({ note: 'Re-sync 1 residue', state: 'warn' });
    expect(runBlockedReason(broken)).toBe('Cannot run: Unknown parameter KEXX');
    expect(nextOf({ ...fitted, parameters: { ready: true, staleCount: 3 } })).toEqual(['parameters']);
    expect(nextOf({ ...fitted, parameters: { ready: false, staleCount: 0 } })).toEqual(['parameters']);
  });

  it('follow the run', () => {
    const at = (status: string, extra: object = {}) => ({ ...fitted, run: { status, isRunning: false, ...extra } });
    const running = at('RUNNING', { progress: { kind: 'fit', iteration: 12, step: { name: 'ALL' } } });
    expect(chemexSteps(running).logs).toMatchObject({ note: 'Running ALL · iter 12', state: 'busy' });
    expect(nextOf({ ...running, reviews: { pick_cest: { reviewed: 0, total: 66 } } })).toEqual([]);
    expect(runBlockedReason(running)).toMatch(/in progress/);
    expect(chemexSteps(at('PENDING')).logs.note).toBe('Queued');
    expect(chemexSteps(at('FAILED')).logs).toMatchObject({ state: 'warn', next: true });
    expect(chemexSteps(at('CANCELLED')).logs).toMatchObject({ note: 'Run cancelled', state: 'todo' });
    expect(chemexSteps(at('COMPLETED_WITH_ERRORS')).logs.state).toBe('warn');
  });

  it('pass over a step without data of its kind', () => {
    const cpmgOnly = { ...unfitted, reviews: { pick_cest: { reviewed: 0, total: 0 }, dispersion: { reviewed: 2, total: 9 } } };
    expect(chemexSteps(cpmgOnly).pick_cest).toEqual({ note: 'No data', state: 'blocked' });
    expect(nextOf(cpmgOnly)).toEqual(['dispersion']);
  });
});
