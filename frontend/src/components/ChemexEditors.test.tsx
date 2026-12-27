// @vitest-environment jsdom
/** What the CEST and the CPMG editor have in common: set up, save, run, follow, stop, restore. */
import type { ComponentType } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('../services/api', () => ({ default: server }));
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate, useLocation: () => ({ key: 'default', pathname: '/' }) }));
vi.mock('../context/RunsContext', () => ({ useOptionalUserRuns: () => ({ refreshRuns: vi.fn() }) }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('./Plot', () => ({ default: () => null, PLOT_COLORS: { primary: '#2563eb', secondary: '#9333ea' } }));

import CestAnalysisManager from './CestAnalysisManager';
import { CpmgAnalysisManager } from './CpmgAnalysisManager';

const EDITORS = [
  { family: 'cest', type: '15N-CEST', Editor: CestAnalysisManager, savedIds: 'spectrum_ids' },
  { family: 'cpmg', type: 'CPMG', Editor: CpmgAnalysisManager, savedIds: 'selectedSpectrumIds' },
] as const;
const SPECTRA = [
  { id: 7, name: 'field 600', b0: 600, b1: 25 },
  { id: 8, name: 'field 800', b0: 800, b1: 25 },
];
const experiment = (name: string) => ({ filename: `${name}.toml`, path: `/run/${name}.toml`, toml_content: `# ${name}` });
const profile = { residue: 'G10', full_residue: 'G10N-H', experiments: [] };

describe.each(EDITORS)('$family editor', ({ family, type, Editor, savedIds }) => {
  const URL = `/api/projects/p1/analysis/a1`;
  const Page = Editor as unknown as ComponentType<Record<string, unknown>>;
  let config: Record<string, unknown> | null;
  let hasBackup: boolean;
  let log: { status: string; logs: string };
  let routes: Record<string, unknown>;
  let posts: Record<string, unknown>;
  const onUpdate = vi.fn();

  const open = async (status = 'SETUP') => {
    log.status = status;
    const spectra = SPECTRA.map((s) => ({ ...s, experiment_type: type, is_fitted: true }));
    render(
      <Page
        projectUuid="p1"
        analysis={{ id: 1, analysis_uuid: 'a1', name: 'Fit', analysis_type: type, status }}
        availableSpectra={spectra}
        spectra={spectra}
        allAnalyses={[]}
        onUpdate={onUpdate}
      />,
    );
    await pass(0); // the saved configuration is loaded …
    await pass(500); // … and, once it has settled, counts as saved
  };
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
  const click = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
  const ticked = (name: string) => (screen.getByRole('checkbox', { name: new RegExp(name) }) as HTMLInputElement).checked;
  const sent = (path: string) => server.post.mock.calls.filter(([url]) => url === URL + path).map(([, body]) => body);

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    config = { [savedIds]: [7], model: '2st', generatedExperiments: [experiment('old')], profiles: [profile] };
    hasBackup = false;
    log = { status: 'SETUP', logs: '' };
    routes = {
      [`/${family}/config`]: () => ({ config, has_backup: hasBackup }),
      [`/${family}/profiles`]: () => ({ profiles: [profile] }),
      [`/${family}/logs`]: () => ({ ...log }),
    };
    posts = {
      [`/${family}/generate`]: { experiments: [experiment('new')], profiles: [profile], total_data_files: 2 },
      '/chemex/validate': { valid: true },
      [`/${family}/run`]: { status: 'PENDING' },
      [`/${family}/stop`]: {},
      [`/${family}/restore`]: {},
      '/continue': { analysis_uuid: 'a2' },
    };
    server.get.mockReset().mockImplementation((url: string) => answers(routes)(url));
    server.post.mockReset().mockImplementation((url: string, body: unknown) => answers(posts)(url, body));
    server.put.mockReset().mockImplementation(async (_url: string, body: Record<string, unknown>) => {
      config = JSON.parse(JSON.stringify(body));
      return { data: {} };
    });
    navigate.mockReset();
    onUpdate.mockReset();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens with the saved setup and saves what was changed', async () => {
    await open();
    expect(ticked('field 600')).toBe(true);
    expect(ticked('field 800')).toBe(false);
    expect(button('Save').disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /field 800/ }));
    await click('Save (unsaved changes)');
    expect(server.put).toHaveBeenCalledWith(`${URL}/${family}/config`, expect.objectContaining({ [savedIds]: [7, 8] }));
    await pass(500);
    expect(button('Save').disabled).toBe(true);
  });

  it('opens the step of the link, and the usual one for a link it does not know', async () => {
    window.history.replaceState(null, '', '/?tab=methods');
    await open();
    expect(button(/^Methods/).getAttribute('aria-current')).toBe('step');
    await click(/^Logs/);
    expect(window.location.search).toBe('?tab=logs');
    cleanup();
    window.history.replaceState(null, '', '/?tab=nonsense');
    await open();
    expect(button(/^Experiments/).getAttribute('aria-current')).toBe('step');
  });

  it('shows the method step of the link', async () => {
    const globals = (kex: number) => ({ kex_ab: { value: kex, stderr: 1 } });
    const residues = { G10: { chi2_red: 1 } };
    routes['/results'] = {
      status: 'COMPLETED',
      results: { is_multi_step: true, step_order: ['ONE', 'TWO'], residues, steps: { ONE: { globals: globals(111), residues }, TWO: { globals: globals(222), residues } } },
    };
    log.status = 'COMPLETED';
    window.history.replaceState(null, '', '/?tab=results&step=ONE');
    await open('COMPLETED');
    const chosen = screen.getByDisplayValue(/ONE/);
    fireEvent.change(chosen, { target: { value: 'TWO' } });
    expect(new URLSearchParams(window.location.search).get('step')).toBe('TWO');
  });

  it('keeps unsaved changes when saving fails', async () => {
    server.put.mockRejectedValue(refused('The project folder is read-only.', 403));
    await open();
    fireEvent.click(screen.getByRole('checkbox', { name: /field 800/ }));
    await click('Save (unsaved changes)');
    expect(screen.getByText('The project folder is read-only.')).toBeTruthy();
    await pass(500);
    expect(button('Save (unsaved changes)').disabled).toBe(false);
  });

  it('makes the ChemEx files of the chosen spectra', async () => {
    await open();
    fireEvent.click(screen.getByRole('checkbox', { name: /field 800/ }));
    await click('Generate Data Files');
    expect(sent(`/${family}/generate`)).toEqual([expect.objectContaining({ spectrum_ids: [7, 8] })]);
    expect(screen.getByText('new.toml')).toBeTruthy();
    expect(screen.queryByText('old.toml')).toBeNull();
  });

  it('still has the new files after the page is opened again', async () => {
    // Where the server itself keeps them: the CPMG run list comes from the page's own save.
    const kept = family === 'cest' ? 'generatedExperiments' : 'experiments';
    const made = posts[`/${family}/generate`] as { experiments: unknown };
    posts[`/${family}/generate`] = () => {
      config = { ...config, [kept]: made.experiments };
      return made;
    };
    await open();
    await click('Generate Data Files');
    await pass(500);
    cleanup();
    await open();
    expect(screen.getByText('new.toml')).toBeTruthy();
    expect(screen.queryByText('old.toml')).toBeNull();
  });

  it('says why no files could be made', async () => {
    posts[`/${family}/generate`] = refused('field 600 has no peak fit.', 400);
    await open();
    await click('Generate Data Files');
    expect(screen.getByText('field 600 has no peak fit.')).toBeTruthy();
    expect(button('Generate Data Files').disabled).toBe(false);
  });

  it('checks the setup, runs it and shows the results when it is done', async () => {
    await open();
    await click('Run ChemEx');
    expect(sent('/chemex/validate')).toHaveLength(1);
    expect(sent(`/${family}/run`)).toEqual([
      expect.objectContaining({ model: '2st', fit_mode: 'global', parameter_toml: expect.any(String), method_toml: expect.any(String) }),
    ]);
    expect(onUpdate).toHaveBeenCalled();
    log = { status: 'RUNNING', logs: 'Iteration 12' };
    await pass(3100);
    expect(screen.getByText(/Iteration 12/)).toBeTruthy();
    expect(button('Running...').disabled).toBe(true);
    log = { status: 'COMPLETED', logs: 'Done' };
    await pass(3100);
    expect(screen.getByText('COMPLETED')).toBeTruthy();
    expect(button('Run ChemEx').disabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Results' })).toBeTruthy();
  });

  it('says why no run can start yet, and which step comes next', async () => {
    config = { ...config, generatedExperiments: [], profiles: [] };
    routes['/cest/profiles'] = { profiles: [] };
    await open();
    expect(button('Run ChemEx').disabled).toBe(true);
    expect(button('Run ChemEx').title).toBe('Cannot run: generate the data files in Experiments first');
    const noteOf = (step: string) => document.getElementById(button(step).getAttribute('aria-describedby')!)?.textContent;
    expect(noteOf('Experiments')).toBe('Choose spectra, next step');
    expect(noteOf('Parameters')).toBe('Needs experiments');
    expect(button('Results').disabled).toBe(true);
  });

  it('has its name, the way back and the report in one row', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1, name: 'Fit' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Interactive Report' })).toBeNull();
    await click('Back to project');
    expect(navigate).toHaveBeenLastCalledWith('/projects/p1');
    cleanup();
    await open('COMPLETED');
    await click('Interactive Report');
    expect(navigate).toHaveBeenLastCalledWith('/projects/p1/analysis/a1/report');
  });

  it('does not run a setup that ChemEx would refuse', async () => {
    posts['/chemex/validate'] = { valid: false, errors: [{ type: 'Value', message: 'Unknown parameter KEXX' }] };
    await open();
    await click('Run ChemEx');
    expect(screen.getByText(/Unknown parameter KEXX/)).toBeTruthy();
    expect(sent(`/${family}/run`)).toEqual([]);
    expect(button('Run ChemEx').disabled).toBe(false);
  });

  it('says why a run could not start', async () => {
    posts[`/${family}/run`] = refused('The project folder is read-only.', 403);
    await open();
    await click('Run ChemEx');
    expect(screen.getByText('The project folder is read-only.')).toBeTruthy();
    expect(button('Run ChemEx').disabled).toBe(false);
  });

  it('overwrites results only after a question', async () => {
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await open('COMPLETED');
    await click('Run ChemEx');
    expect(sent(`/${family}/run`)).toEqual([]);
    await click('Run ChemEx');
    expect(sent(`/${family}/run`)).toHaveLength(1);
  });

  it('offers the run before this one as soon as a new one has started', async () => {
    const offer = () => screen.queryByRole('button', { name: 'Restore previous results' });
    posts[`/${family}/run`] = () => {
      hasBackup = true; // the start keeps it
      return { status: 'PENDING' };
    };
    await open('COMPLETED');
    expect(offer()).toBeNull();
    await click('Run ChemEx');
    await pass(0);
    expect(offer()).toBeTruthy();
  });

  it('stops a run after a question', async () => {
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await open('RUNNING');
    await click('Stop Run');
    expect(sent(`/${family}/stop`)).toEqual([]);
    posts[`/${family}/stop`] = () => ({ status: 'CANCELLED' });
    await click('Stop Run');
    expect(sent(`/${family}/stop`)).toHaveLength(1);
    expect(screen.getByText('CANCELLED')).toBeTruthy();
  });

  it('does not call a run cancelled before it has ended', async () => {
    posts[`/${family}/stop`] = () => ({ message: 'The fit is still being stopped', status: 'RUNNING' });
    await open('RUNNING');
    await click('Stop Run');
    expect(screen.getByText('The fit is still being stopped')).toBeTruthy();
    expect(screen.queryByText('CANCELLED')).toBeNull();
    log = { ...log, status: 'CANCELLED' };
    await pass(3100);
    expect(screen.getByText('CANCELLED')).toBeTruthy();
  });

  it('goes on following a run that could not be stopped', async () => {
    posts[`/${family}/stop`] = refused('No connection');
    await open('RUNNING');
    await click('Stop Run');
    expect(screen.getByText('No connection')).toBeTruthy();
    expect(screen.queryByText('FAILED')).toBeNull();
    log = { ...log, status: 'COMPLETED' };
    await pass(3100);
    expect(screen.getAllByText('COMPLETED').length).toBeGreaterThan(0);
  });

  it('brings back the previous results', async () => {
    hasBackup = true;
    await open('COMPLETED');
    await click('Restore previous results');
    expect(sent(`/${family}/restore`)).toHaveLength(1);
    expect(screen.getByText('Results restored successfully!')).toBeTruthy();
  });

  it('shows the restored results, and compares the settings with the run they are from', async () => {
    hasBackup = true;
    config = { ...config, last_run_hash: 'newer' };
    const notice = () => screen.queryByText('Config changed since last run');
    const asked = () => server.get.mock.calls.filter(([url]) => url === `${URL}/results`).length;
    let askedBefore = 0;
    posts[`/${family}/restore`] = () => {
      askedBefore = asked();
      config = { ...config, last_run_hash: '' }; // kept before there was a record of the run
      return {};
    };
    routes['/results'] = { status: 'COMPLETED', results: { residues: {}, step_order: [], steps: {} } };
    await open('COMPLETED');
    expect(notice()).toBeTruthy();
    await click('Restore previous results');
    await pass(500);
    expect(asked()).toBeGreaterThan(askedBefore);
    expect(notice()).toBeNull();
    expect(button('Save').disabled).toBe(true);
  });
});
