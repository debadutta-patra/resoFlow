import { describe, expect, it } from 'vitest';
import { type SdmProgress, sdmRunBlocked, sdmSteps } from './sdmSteps';

const progress = (over: Partial<SdmProgress> = {}): SdmProgress => ({
  sources: ['R1', 'R2', 'hetNOE'].map(role => ({ role, chosen: true })),
  b0: 600.26, fieldMessage: null, constantIssues: [], isRunning: false, status: 'NOT_STARTED', results: null, ...over,
});

describe('spectral density steps', () => {
  it('names the sources that are missing', () => {
    const p = progress({ sources: [{ role: 'R1', chosen: true }, { role: 'R2', chosen: false }, { role: 'hetNOE', chosen: false }], b0: null });
    expect(sdmSteps(p).setup).toMatchObject({ note: 'Choose R2, hetNOE', state: 'todo', next: true });
    expect(sdmSteps(p).results.state).toBe('blocked');
    expect(sdmRunBlocked(p)).toMatch(/^Cannot run: choose the source of R2, hetNOE/);
  });

  it('explains fields and constants that cannot be used', () => {
    expect(sdmSteps(progress({ fieldMessage: '600 and 800' })).setup).toMatchObject({ note: 'Fields differ', state: 'warn' });
    expect(sdmRunBlocked(progress({ constantIssues: ['r_NH must be positive.'] }))).toBe('Cannot run: r_NH must be positive.');
  });

  it('leads to the run and then to the results', () => {
    expect(sdmRunBlocked(progress())).toBeNull();
    expect(sdmSteps(progress())).toMatchObject({
      setup: { note: 'R1, R2, hetNOE · 600.26 MHz', state: 'done' },
      results: { note: 'Press Run Mapping', next: true },
    });
    expect(sdmSteps(progress({ isRunning: true })).results.state).toBe('busy');
    expect(sdmSteps(progress({ status: 'FAILED' })).results.state).toBe('warn');
    expect(sdmSteps(progress({ results: { residueCount: 52, tauNs: 7.6755 } })).results.note).toBe('τm 7.68 ns · 52 residues');
    expect(sdmSteps(progress({ results: { residueCount: 1 } })).results.note).toBe('1 residue');
  });
});
