// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProcessingForm, ProcessingRunDetail } from '../lib/processing';
import type { ProcessingHost } from '../lib/spexProcessing';
import { conversionForm, interleavedForm, processingForm, runDetail } from '../lib/processing.fixtures';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
// The viewers need WebGL.
vi.mock('../components/processing/SpectrumPanel', () => ({
  default: () => <div data-testid="viewer" />,
}));
// spex's window: Execute with another phase, and what became of it.
vi.mock('../components/processing/SpexProcessing', () => ({
  default: function Spex({
    run,
    form,
    withPanel,
    process,
    cancel,
  }: ProcessingHost & { run: ProcessingRunDetail; form: ProcessingForm; withPanel: boolean }) {
    const [start] = useState(form);
    const [refusal, setRefusal] = useState('');
    const next = { ...start, y: { ...start.y, p0: '12' } };
    return (
      <div data-testid="spex" data-status={run.status} data-p0={start.y.p0} data-panel={withPanel}>
        <button onClick={() => process(next).catch((err: Error) => setRefusal(err.message))}>Execute</button>
        <button onClick={() => void cancel()}>Cancel job</button>
        <output>{refusal}</output>
      </div>
    );
  },
}));

import ProcessingRunPage from './ProcessingRun';

let run: ProcessingRunDetail;

function open() {
  render(
    <MemoryRouter initialEntries={['/projects/p1/processing/r1']}>
      <Routes>
        <Route path="/projects/:projectUuid/processing/:runUuid" element={<ProcessingRunPage />} />
        <Route path="/projects/:projectUuid/spectra/:uuid" element={<p>Spectrum page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const BASE = '/api/projects/p1/processing/r1';
const sent = (path: string) => server.post.mock.calls.filter(([url]) => url === `${BASE}${path}`);
const field = (label: string | RegExp, index = 0) =>
  screen.getAllByLabelText(label)[index] as HTMLInputElement;

beforeEach(() => {
  run = runDetail();
  server.get.mockReset().mockImplementation(async (url: string) => {
    if (url === BASE) return { data: run };
    if (url.endsWith('/processing-defaults')) return { data: processingForm() };
    if (url.endsWith('/log')) return { data: { text: '', next_offset: 0 } };
    if (url.endsWith('/scripts')) return { data: { 'fid.com': '#!/bin/csh' } };
    throw new Error(`unexpected GET ${url}`);
  });
  server.post.mockReset().mockImplementation(async (url: string) => {
    if (url.endsWith('/conversion-defaults')) return { data: conversionForm() };
    if (url.endsWith('/convert')) run = { ...run, stage: 'convert', status: 'RUNNING' };
    if (url.endsWith('/process')) run = { ...run, stage: 'process', status: 'RUNNING' };
    if (url.endsWith('/register')) return { data: { spectrum_uuid: 's1' } };
    return { data: run };
  });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  window.history.replaceState(null, '', '/');
});

const processed = (patch: Partial<ProcessingRunDetail> = {}) =>
  runDetail({
    stage: 'process',
    status: 'COMPLETED',
    completed_at: '2026-01-02T10:05:00',
    recipe: { conversion: conversionForm(), processing: processingForm(), planes: 4 },
    ...patch,
  });

describe('processing a run', () => {
  it('converts with the recorded temperature, then moves on to processing by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    const convert = await screen.findByRole('button', { name: 'Convert' });
    expect(server.post).toHaveBeenCalledWith(`${BASE}/conversion-defaults`, {
      calibration: 'h2o',
      temperature: null,
    });
    fireEvent.change(field('Points used (complex)', 1), { target: { value: '12' } });
    fireEvent.click(convert);
    await waitFor(() => expect(sent('/convert')).toHaveLength(1));
    expect(sent('/convert')[0][1].conversion.dims[2].t).toBe(12);
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeTruthy();

    run = { ...run, status: 'COMPLETED', recipe: { conversion: conversionForm(), planes: 4 } };
    await act(() => vi.advanceTimersByTimeAsync(1600));
    // spex opens with the usual values for the data.
    expect((await screen.findByTestId('spex')).dataset).toMatchObject({ p0: '0.0', panel: 'true' });
    expect(server.get).toHaveBeenCalledWith(`${BASE}/processing-defaults`);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect((screen.getByRole('button', { name: '3. Add to project' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not send values that cannot be right', async () => {
    open();
    const convert = (await screen.findByRole('button', { name: 'Convert' })) as HTMLButtonElement;
    fireEvent.change(field('Spectral width (Hz)'), { target: { value: 'wide' } });
    expect(convert.disabled).toBe(true);
    expect(field('Spectral width (Hz)').getAttribute('aria-invalid')).toBe('true');
  });

  it('reads the carriers again for another temperature and keeps other edits', async () => {
    open();
    await screen.findByRole('button', { name: 'Convert' });
    fireEvent.change(field('Spectral width (Hz)', 1), { target: { value: '1700' } });
    const fresh = conversionForm();
    fresh.dims[0].carPpm = 4.65;
    server.post.mockImplementationOnce(async () => ({ data: fresh }));
    fireEvent.change(field('Sample temperature (K)'), { target: { value: '310' } });
    fireEvent.blur(field('Sample temperature (K)'));
    await waitFor(() => expect(field('Carrier (ppm)').value).toBe('4.65'));
    expect(sent('/conversion-defaults').at(-1)?.[1]).toEqual({
      calibration: 'h2o',
      temperature: 310,
    });
    expect(field('Spectral width (Hz)', 1).value).toBe('1700');
  });

  it('shows how a 2D of several experiments is split, and sends corrections', async () => {
    server.post.mockImplementationOnce(async () => ({ data: interleavedForm() }));
    open();
    const convert = (await screen.findByRole('button', { name: 'Convert' })) as HTMLButtonElement;
    expect(screen.queryByLabelText('The series of planes is')).toBeNull();
    expect(screen.getAllByLabelText('Points used (complex)')).toHaveLength(1);
    expect(screen.getByText('16 complex points for each experiment')).toBeTruthy();
    expect(screen.getByText('NONOE 1, NOE 1, NONOE 2, NOE 2, …')).toBeTruthy();
    fireEvent.change(field('Rows to split'), { target: { value: '62' } });
    expect(convert.disabled).toBe(true);
    fireEvent.change(field('Rows to split'), { target: { value: '60' } });
    fireEvent.change(field('Plane 1'), { target: { value: 'Ref' } });
    fireEvent.change(field('Order of the rows'), { target: { value: 'outer' } });
    fireEvent.click(convert);
    await waitFor(() => expect(sent('/convert')).toHaveLength(1));
    expect(sent('/convert')[0][1].conversion.interleave).toMatchObject({
      names: ['Ref', 'NOE'],
      order: 'outer',
      rows: 60,
    });
  });

  it('splits a 2D that is not clear only when its user says so', async () => {
    server.post.mockImplementationOnce(async () => ({ data: interleavedForm(false) }));
    open();
    const convert = (await screen.findByRole('button', { name: 'Convert' })) as HTMLButtonElement;
    expect(convert.disabled).toBe(true);
    expect(screen.queryByLabelText('Rows to split')).toBeNull();
    fireEvent.click(screen.getByLabelText('It holds several experiments'));
    expect(convert.disabled).toBe(false);
    fireEvent.change(field('Number of experiments'), { target: { value: '' } });
    expect(convert.disabled).toBe(true);
    fireEvent.change(field('Number of experiments'), { target: { value: '4' } });
    expect(field('Plane 1').value).toBe('NONOE');
    expect(field('Plane 4').value).toBe('Exp4');
    expect(convert.disabled).toBe(false);
  });

  it('proposes hetNOE and the order of its planes', async () => {
    run = processed({
      recipe: { conversion: interleavedForm(), processing: processingForm(), planes: 2 },
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: '3. Add to project' }));
    expect(field('Experiment type').value).toBe('hetNOE');
    expect(field('Order of the planes').value).toBe('0,1');
  });

  it('names the lists that came with the data', async () => {
    run = runDetail({ recipe: { source: { files: ['acqus', 'fq3list', 'ser'] } } });
    open();
    expect(await screen.findByText(/Found with the data: fq3list\./)).toBeTruthy();
  });

  it('shows why a stage failed instead of an old spectrum', async () => {
    run = processed({ status: 'FAILED', error_message: 'NMRPipe stopped with an error.' });
    open();
    expect(await screen.findByText('NMRPipe stopped with an error.')).toBeTruthy();
    expect(screen.queryByTestId('viewer')).toBeNull();
    expect((screen.getByRole('button', { name: '3. Add to project' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers no way to change a script', async () => {
    run = processed();
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Scripts' }));
    const script = await screen.findByLabelText('fid.com');
    expect(script.tagName).toBe('PRE');
    expect(script.closest('section')?.querySelector('input, textarea, [contenteditable]')).toBeNull();
  });
});

describe("processing in spex's window", () => {
  const spex = () => screen.getByTestId('spex');
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('has the page to itself and runs its values as a job', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    run = processed();
    open();
    const before = await screen.findByTestId('spex');
    expect(server.get).not.toHaveBeenCalledWith(`${BASE}/processing-defaults`);
    expect(screen.getByRole('button', { name: 'Spex' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Convert again' })).toBeNull();
    press('Execute');
    await waitFor(() => expect(sent('/process')).toHaveLength(1));
    expect(Object.keys(sent('/process')[0][1])).toEqual(['processing']);
    expect(sent('/process')[0][1].processing.y.p0).toBe('12');
    await waitFor(() => expect(spex().dataset.status).toBe('RUNNING'));
    press('Cancel job');
    await waitFor(() => expect(sent('/cancel')).toHaveLength(1));

    run = { ...run, status: 'COMPLETED', completed_at: '2026-01-02T10:09:00' };
    await act(() => vi.advanceTimersByTimeAsync(1600));
    expect(spex().dataset.status).toBe('COMPLETED');
    expect(spex()).toBe(before);
  });

  it('stays open behind the log and beside the forms, there without its panel', async () => {
    run = processed();
    open();
    const before = await screen.findByTestId('spex');
    press('Log');
    expect(await screen.findByLabelText('Log', { selector: 'pre' })).toBeTruthy();
    expect(spex()).toBe(before);
    press('3. Add to project');
    expect(screen.getByRole('button', { name: 'Add spectrum to project' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Spectrum' }).getAttribute('aria-pressed')).toBe('true');
    expect(spex().dataset.panel).toBe('false');
    press('2. Process');
    expect(spex()).toBe(before);
    expect(spex().dataset.panel).toBe('true');
  });

  it('starts anew after another conversion', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    run = processed();
    open();
    const before = await screen.findByTestId('spex');
    press('1. Convert');
    fireEvent.click(await screen.findByRole('button', { name: 'Convert again' }));
    await waitFor(() => expect(screen.queryByTestId('spex')).toBeNull());
    expect(screen.getByRole('button', { name: 'Log' }).getAttribute('aria-pressed')).toBe('true');
    run = { ...run, status: 'COMPLETED' };
    await act(() => vi.advanceTimersByTimeAsync(1600));
    expect(await screen.findByTestId('spex')).not.toBe(before);
    expect(spex().dataset.panel).toBe('true');
  });

  it('shows why the server refused the values', async () => {
    run = processed();
    open();
    await screen.findByTestId('spex');
    server.post.mockRejectedValueOnce(new Error('offline'));
    press('Execute');
    expect(await screen.findAllByText('The processing could not be started.')).toHaveLength(2);
  });

  it('can load the values again when that failed', async () => {
    run = runDetail({ stage: 'convert', status: 'COMPLETED' });
    const answer = server.get.getMockImplementation()!;
    server.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/processing-defaults')) throw new Error('offline');
      return answer(url);
    });
    open();
    expect(await screen.findByText('The processing values could not be loaded.')).toBeTruthy();
    server.get.mockImplementation(answer);
    press('Try again');
    expect(await screen.findByTestId('spex')).toBeTruthy();
  });

  it('needs converted data', async () => {
    open();
    const tab = (await screen.findByRole('button', { name: 'FIDs' })) as HTMLButtonElement;
    expect(tab.disabled).toBe(true);
    expect((screen.getByRole('button', { name: '2. Process' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('adding the spectrum', () => {
  const offsets = {
    file: 'fq3list',
    kind: 'fqlist' as const,
    planes: 4,
    values: 3,
    reference_planes: 1,
    usable: true,
    needs_confirmation: true,
    message: 'The first plane is taken as a reference.',
  };

  it('asks before it uses a list that does not match the planes', async () => {
    run = processed({ lists: [offsets], recorded_carrier: 116 });
    open();
    fireEvent.click(await screen.findByRole('button', { name: '3. Add to project' }));
    const add = screen.getByRole('button', { name: 'Add spectrum to project' }) as HTMLButtonElement;
    // Offsets are the only list, so this is CEST.
    expect(field('Experiment type').value).toBe('CEST');
    expect(field('15N carrier during irradiation (ppm)').value).toBe('116');
    expect(field('List of the planes').value).toBe('fq3list');
    expect(add.disabled).toBe(true);
    fireEvent.click(field('This is right'));
    fireEvent.change(field('B1 (Hz)'), { target: { value: '25' } });
    fireEvent.click(add);
    expect(await screen.findByText('Spectrum page')).toBeTruthy();
    expect(sent('/register')[0][1]).toEqual({
      name: 'Relaxation',
      experiment_type: 'CEST',
      list_file: 'fq3list',
      confirm_list: true,
      b1: 25,
      carrier: 116,
      temperature: 298.15,
    });
  });

  it('leaves everything but the name open', async () => {
    run = processed({ recipe: { conversion: { ...conversionForm(), temperature: null } } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: '3. Add to project' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add spectrum to project' }));
    await waitFor(() => expect(sent('/register')).toHaveLength(1));
    expect(sent('/register')[0][1]).toEqual({ name: 'Relaxation' });
  });

  it('is over for a run that was added: only the spectrum is left', async () => {
    run = processed({ stage: 'registered' });
    open();
    expect(await screen.findByTestId('viewer')).toBeTruthy();
    expect(screen.queryByTestId('spex')).toBeNull();
    expect(screen.queryByLabelText('Values')).toBeNull();
  });

  it('processes the data of a finished run again in a new run with its values', async () => {
    run = processed({ stage: 'registered', reusable: true, in_project: true });
    open();
    const again = await screen.findByRole('button', { name: 'Process again' });
    server.post.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(again);
    expect(await screen.findByText('The data could not be processed again.')).toBeTruthy();
    server.post.mockImplementationOnce(async () => ({ data: runDetail({ run_uuid: 'r2' }) }));
    fireEvent.click(again);
    await waitFor(() =>
      expect(server.get).toHaveBeenCalledWith('/api/projects/p1/processing/r2'),
    );
    expect(server.post).toHaveBeenLastCalledWith('/api/projects/p1/processing', {
      name: 'Relaxation',
      source_path: '/data/sample/10',
      values_from: 'r1',
      start: true,
    });
  });

  const earlier = {
    spectrum_uuid: 's1',
    name: 'Relaxation',
    is_fitted: true,
    obstacle: null,
    experiment_type: 'CEST',
    delay: null,
    t_relax: 0.4,
    b1: 25,
    temperature: 298,
    carrier: 118,
    hetnoe_mode: null,
  };

  it('replaces the spectrum made from the same data, and says that its fit goes', async () => {
    run = processed({ replaceable: [earlier] });
    open();
    fireEvent.click(await screen.findByRole('button', { name: '3. Add to project' }));
    expect(screen.getByText(/That fit is taken out/)).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Replace spectrum' }));
    expect(await screen.findByText('Spectrum page')).toBeTruthy();
    expect(sent('/replace-spectrum')[0][1]).toEqual({ spectrum_uuid: 's1' });
    expect(sent('/register')).toHaveLength(0);
  });

  it('adds the spectrum beside one that is in use, with its settings', async () => {
    run = processed({ replaceable: [{ ...earlier, obstacle: 'The analysis “Fit” uses it.' }] });
    open();
    fireEvent.click(await screen.findByRole('button', { name: '3. Add to project' }));
    expect(screen.getByText(/cannot be replaced\. The analysis “Fit” uses it\./)).toBeTruthy();
    expect(screen.queryByLabelText('Use the spectrum to')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add spectrum to project' }));
    await waitFor(() => expect(sent('/register')).toHaveLength(1));
    expect(sent('/register')[0][1]).toEqual({
      name: 'Relaxation (reprocessed)',
      experiment_type: 'CEST',
      b1: 25,
      t_relax: 0.4,
      carrier: 118,
      temperature: 298,
    });
  });

  it('processes other experiments with the same values, one after the other', async () => {
    run = processed({ reusable: true });
    const experiment = (name: string, patch = {}) => ({
      path: `/data/sample/${name}`,
      name,
      title: '',
      pulse_program: 'cest',
      alike: true,
      used_by: null,
      ...patch,
    });
    const answer = server.get.getMockImplementation()!;
    server.get.mockImplementation(async (url: string) =>
      url.endsWith('/related-experiments')
        ? {
            data: [
              experiment('11', { title: 'CEST 50 Hz' }),
              experiment('12', { used_by: 'Older run' }),
              experiment('13', { alike: false }),
            ],
          }
        : answer(url),
    );
    let release = () => {};
    server.post.mockImplementation(async (url: string, body: { source_path: string }) => {
      expect(url).toBe('/api/projects/p1/processing');
      if (body.source_path.endsWith('13')) throw new Error('offline');
      if (body.source_path.endsWith('12')) {
        return { data: runDetail({ run_uuid: 'r12', error_message: 'ser is too short.' }) };
      }
      await new Promise<void>((resolve) => (release = resolve));
      return { data: runDetail({ run_uuid: 'r11', stage: 'convert' }) };
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Use for other experiments' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(await dialog.findByLabelText('11: CEST 50 Hz'));
    expect(dialog.getByText('cest · already processed as “Older run”')).toBeTruthy();
    expect(dialog.getByText('cest · another kind of experiment')).toBeTruthy();
    fireEvent.click(dialog.getByLabelText('12'));
    fireEvent.click(dialog.getByLabelText('13'));
    fireEvent.click(dialog.getByRole('button', { name: 'Start 3 experiments' }));

    const row = (name: string) => dialog.getByTitle(`/data/sample/${name}`).textContent;
    await waitFor(() => expect(row('11')).toContain('Copying the data…'));
    expect(row('12')).toContain('Waiting');
    const batch = () => server.post.mock.calls.filter(([, body]) => body?.values_from);
    expect(batch()).toHaveLength(1);
    release();
    await waitFor(() => expect(row('13')).toContain('It could not be started.'));
    expect(row('11')).toContain('Started');
    expect(row('12')).toContain('Not started: ser is too short.');
    expect(batch()[0][1]).toEqual({
      name: 'sample/11',
      source_path: '/data/sample/11',
      values_from: 'r1',
      start: true,
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says whose values it started with', async () => {
    run = runDetail({ recipe: { values_from: { run_uuid: 'r0', name: 'First field' } } });
    open();
    expect(await screen.findByText(/set by hand for “First field”/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use for other experiments' })).toBeNull();
  });

  it('keeps the chosen step and view in the link, and follows the run without one', async () => {
    run = processed();
    open();
    expect(await screen.findByTestId('spex')).toBeTruthy();
    expect(window.location.search).toBe('');
    fireEvent.click(screen.getByRole('button', { name: '1. Convert' }));
    fireEvent.click(screen.getByRole('button', { name: 'Scripts' }));
    expect(window.location.search).toBe('?tab=convert&view=scripts');
    cleanup();
    open();
    expect((await screen.findByRole('button', { name: 'Scripts' })).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '1. Convert' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('opens links to views there are no more', async () => {
    run = processed();
    window.history.replaceState(null, '', '?view=spectrum');
    open();
    expect((await screen.findByTestId('spex')).dataset.panel).toBe('true');
  });
});
