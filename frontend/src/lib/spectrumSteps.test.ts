import { describe, expect, it } from 'vitest';
import { formOf, type SpectrumRecord } from './spectrumInfo';
import { jobPercent, spectrumSteps, type FittingJob, type SpectrumProgress } from './spectrumSteps';

const saved: SpectrumRecord = {
  spectrum_uuid: 's1', name: 'cest_28hz', file_path: '/a.ft2', file_path_exists: true,
  experiment_type: 'CEST', b1: 28.2, b0: 700.1, f3list_path: '/f3', peaklist_path: '/peaks',
};
const job = (status: string, done = 1, total = 4): FittingJob => ({
  id: 5, status, processors: 4, total_clusters: total, completed_clusters: done, created_at: '',
});
const steps = (extra: Partial<SpectrumProgress> = {}, spectrum = saved) =>
  spectrumSteps({ spectrum, form: formOf(spectrum), loadedPeaks: 0, job: null, results: null, ...extra });
const nextOf = (states: ReturnType<typeof steps>) => Object.entries(states).filter(([, s]) => s.next).map(([id]) => id);

describe('steps of a spectrum', () => {
  it('leads from the description to the peaks', () => {
    const fresh = { ...saved, experiment_type: null };
    expect(steps({}, fresh).general).toMatchObject({ note: 'Choose a type', next: true });
    const described = steps();
    expect(described.general).toMatchObject({ note: 'CEST · 28.2 Hz', state: 'done' });
    expect(described.viewer).toMatchObject({ note: 'Load the peaks', next: true });
    expect(steps({ loadedPeaks: 66 }).viewer).toMatchObject({ note: '66 peaks to fit', next: true });
    expect(steps({ loadedPeaks: 66 }).logs.note).toBe('Not run yet');
  });

  it('asks for a peak list before the peaks', () => {
    const states = steps({}, { ...saved, peaklist_path: null });
    expect(states.viewer).toMatchObject({ note: 'Needs a peak list', state: 'blocked' });
    expect(nextOf(states)).toEqual(['general']);
  });

  it('has nothing left to do after a fit', () => {
    const states = steps({ job: job('COMPLETED', 4), results: { peaks: 66, planes: 66, redchi: 4.841 } });
    expect(Object.values(states).map(s => s.note)).toEqual(['CEST · 28.2 Hz', '66 planes · 66 peaks', 'Fit completed', '66 peaks · χ²ᵣ 4.84']);
    expect(nextOf(states)).toEqual([]);
  });

  it('counts results that were linked, without a job', () => {
    expect(steps({ results: { peaks: 1 } }).logs).toMatchObject({ note: 'Fit completed', state: 'done' });
    expect(steps({ results: { peaks: 1, redchi: null } }).fitting.note).toBe('1 peak');
  });

  it('follows the job', () => {
    expect(steps({ job: job('PENDING', 0, 0) }).logs).toMatchObject({ note: 'Queued', state: 'busy' });
    const running = steps({ job: job('RUNNING') });
    expect(running.logs).toMatchObject({ note: '1 / 4 clusters', state: 'busy' });
    expect(nextOf(running)).toEqual([]);
    expect(steps({ job: job('FAILED') }).logs).toMatchObject({ note: 'Fit failed', next: true });
  });

  it.each([
    [{ file_path_exists: false }, 'Spectrum not found'],
    [{ peaklist_path_exists: false }, 'Peak list not found'],
    [{ f3list_path_exists: false }, 'F3 list not found'],
    [{ b1: null }, 'Incomplete'],
  ])('warns about %o', (change, note) => {
    expect(steps({}, { ...saved, ...change }).general).toMatchObject({ note, state: 'warn', next: true });
  });

  it('does not send the user back for a file that a finished fit no longer needs', () => {
    const states = steps({ results: { peaks: 66 } }, { ...saved, peaklist_path_exists: false });
    expect(states.general.state).toBe('warn');
    expect(nextOf(states)).toEqual([]);
  });

  it('ignores the lists of other experiments', () => {
    expect(steps({}, { ...saved, vdlist_path: '/old', vdlist_path_exists: false }).general.state).toBe('done');
  });

  it('says when the form was not saved or cannot be', () => {
    const form = formOf(saved);
    expect(steps({ form: { ...form, b1: '30' } }).general.note).toBe('Not saved');
    expect(steps({ form: { ...form, b1: '30 Hz' } }).general.note).toBe('Not a number');
  });

  it('gives no share of a job that has not counted its clusters', () => {
    expect([jobPercent(job('RUNNING')), jobPercent(job('RUNNING', 0, 0)), jobPercent(job('COMPLETED', 0, 0))]).toEqual([25, 0, 100]);
  });
});
