import { describe, expect, it } from 'vitest';
import { parseParameters, type RelaxationProgress, relaxationRunBlocked, relaxationSteps, savedSettings, settingsPayload } from './relaxationSetup';

const progress = (over: Partial<RelaxationProgress> = {}): RelaxationProgress => ({
  spectra: [{ name: 'T2 600', b0: 600.26, is_fitted: true }],
  useHeight: true,
  uncertaintyMethod: 'covariance',
  run: { status: 'NOT_STARTED', isRunning: false },
  results: null,
  ...over,
});
const nextOf = (p: RelaxationProgress) => Object.entries(relaxationSteps(p)).filter(([, s]) => s.next).map(([id]) => id);

describe('relaxation steps', () => {
  it('starts with the spectra', () => {
    const p = progress({ spectra: [] });
    expect(relaxationSteps(p).spectra).toMatchObject({ note: 'Choose spectra', state: 'todo', next: true });
    expect(relaxationSteps(p).logs.state).toBe('blocked');
    expect(relaxationRunBlocked(p)).toMatch(/choose a spectrum/);
  });

  it('leads to a run once the spectra are chosen', () => {
    const p = progress();
    expect(relaxationSteps(p)).toMatchObject({
      spectra: { note: '1 spectrum · 600.26 MHz', state: 'done' },
      parameters: { note: 'Peak height · covariance' },
      logs: { note: 'Press Run Analysis', next: true },
    });
    expect(relaxationRunBlocked(p)).toBeNull();
  });

  it('warns about spectra that cannot be used', () => {
    const unfitted = progress({ spectra: [{ name: 'T2 800', b0: 800, is_fitted: false }] });
    expect(relaxationSteps(unfitted).spectra).toMatchObject({ state: 'warn', next: true, hint: expect.stringContaining('T2 800') });
    expect(relaxationSteps(progress({ delayError: 'no list' })).spectra).toMatchObject({ state: 'warn', hint: 'no list' });
  });

  it('tells how the run went', () => {
    const running = progress({ run: { status: 'RUNNING', isRunning: false } });
    expect(relaxationSteps(running).logs.state).toBe('busy');
    expect(nextOf(running)).toEqual([]);
    expect(relaxationRunBlocked(running)).toBe('A run is in progress');
    expect(nextOf(progress({ run: { status: 'FAILED', isRunning: false } }))).toEqual(['logs']);
    const done = progress({ run: { status: 'COMPLETED', isRunning: false }, results: { residueCount: 66 } });
    expect(relaxationSteps(done).results.note).toBe('66 residues fitted');
    expect(nextOf(done)).toEqual([]);
  });

  it('reads the saved settings back as they are sent', () => {
    const saved = { workers: 4, noise_model: 'rmsd', uncertainty_method: 'mcmc', n_samples: 200, seed: 0, excluded_planes: { 7: [1] } };
    expect(settingsPayload(savedSettings(saved))).toEqual(saved);
    expect(savedSettings(parseParameters('not json'))).toMatchObject({ workers: 1, noiseModel: 'lineshape', nSamples: 500, seed: undefined });
  });
});
