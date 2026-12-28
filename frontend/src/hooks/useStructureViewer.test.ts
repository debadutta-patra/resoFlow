// @vitest-environment jsdom
/** What the viewer shows must be named in the ViewSpec: exports, saved views and the stored view are built from it. */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: api }));
vi.mock('./useProjectSettings', () => ({ useProjectSettings: () => ({ sequence: '' }) }));

import { DEFAULT_VIEW_SPEC, setSection, type ViewSpec } from '../lib/viewSpec';
import { useStructureViewer } from './useStructureViewer';

const FILE = 'structures/9jmt.cif';
const step = (name: string, is_primary = false) => ({ name, is_primary, residue_count: 2 });
const source = (analysis_uuid: string, steps: ReturnType<typeof step>[]) => ({
  analysis_uuid, name: analysis_uuid, analysis_type: '15N-CEST', status: 'COMPLETED', steps, fit_mode: 'global',
});
const CEST = source('cest', [step('STEP1'), step('STEP2', true)]);
const CPMG = source('cpmg', [step('FIT', true)]);
const metric = (key: string, is_default = false) => ({
  key, label: key, unit: '', scope: 'per_residue', signed: false, sign_defined: false, is_default, step_specific: false,
});
const METRICS = [metric('pb'), metric('dw_ab', true), metric('kex')];

/** Answers of the server; a test replaces what it needs. */
let server: {
  view: ViewSpec;
  saved: unknown[];
  metrics: (analysis: string, step: string) => unknown;
  /** Answers instead of the stored view, e.g. with a failure. */
  settings?: () => unknown;
};

const viewOf = (selection: Partial<ViewSpec['metric']>) =>
  setSection(setSection(DEFAULT_VIEW_SPEC, 'structure', { file: FILE }), 'metric', selection);

const requests = (path: string) => api.get.mock.calls.filter(([url]) => url.endsWith(path));
const lastStored = () => api.patch.mock.calls.at(-1)?.[1];

async function open() {
  const { result } = renderHook(() => useStructureViewer('p1'));
  await waitFor(() => expect(result.current.isSettingsLoaded).toBe(true));
  return result;
}

beforeEach(() => {
  server = { view: DEFAULT_VIEW_SPEC, saved: [], metrics: () => METRICS };
  api.patch.mockResolvedValue({ data: {} });
  api.get.mockImplementation(async (url: string, config?: { params: Record<string, string> }) => {
    if (url.endsWith('/files')) return { data: { files: [{ filename: '9jmt.cif', path: FILE }] } };
    if (url.endsWith('/sources')) return { data: { sources: [CEST, CPMG] } };
    if (url.endsWith('/chains')) return { data: { chains: [{ id: 'A' }], has_label_numbering: false, models: [] } };
    if (url.endsWith('/settings') && server.settings) return server.settings();
    if (url.endsWith('/settings')) return { data: { view_spec: server.view, saved_views: server.saved } };
    if (url.endsWith('/metrics')) {
      return { data: { metrics: await server.metrics(config!.params.analysis_uuid, config!.params.step) } };
    }
    if (url.endsWith('/mapping')) return { data: { residues: [], match_report: null } };
    throw new Error(`unexpected request ${url}`);
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('choosing in an empty view', () => {
  it('names the primary step and the default metric, and stores them', async () => {
    const viewer = await open();
    act(() => viewer.current.setSelectedStructureFile(FILE));
    act(() => viewer.current.setSelectedSource(CEST));

    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('dw_ab'));
    expect(viewer.current.selectedStep).toBe('STEP2');
    const shown = { analysis_uuid: 'cest', step: 'STEP2', name: 'dw_ab' };
    expect(viewer.current.viewSpec.metric).toMatchObject(shown);

    act(() => viewer.current.saveCurrentView('first'));
    expect(viewer.current.savedViews[0].spec.metric).toMatchObject(shown);
    await waitFor(() => expect(lastStored()?.view_spec.metric).toMatchObject(shown), { timeout: 2000 });
    // Writing the name back must not fetch the list or the mapping again.
    expect(requests('/metrics')).toHaveLength(1);
    expect(requests('/mapping')).toHaveLength(1);
  });

  it('opens another analysis at its own step and keeps the metric', async () => {
    const viewer = await open();
    act(() => viewer.current.setSelectedSource(CEST));
    await waitFor(() => expect(viewer.current.selectedMetric).not.toBeNull());
    act(() => viewer.current.setSelectedMetric(viewer.current.metrics[2]));
    act(() => viewer.current.setSelectedSource(CPMG));

    await waitFor(() => expect(requests('/metrics')).toHaveLength(2));
    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('kex'));
    expect(viewer.current.viewSpec.metric).toMatchObject({ analysis_uuid: 'cpmg', step: 'FIT', name: 'kex' });
  });

  it('ignores a metric list that arrives after another analysis was chosen', async () => {
    let answerLate = (_: unknown) => {};
    server.metrics = analysis =>
      analysis === 'cest' ? new Promise(resolve => { answerLate = resolve; }) : [metric('r2', true)];
    const viewer = await open();
    act(() => viewer.current.setSelectedSource(CEST));
    act(() => viewer.current.setSelectedSource(CPMG));
    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('r2'));

    await act(async () => answerLate(METRICS));
    expect(viewer.current.viewSpec.metric.name).toBe('r2');
    expect(viewer.current.metrics).toHaveLength(1);
  });

  it('names an uploaded structure', async () => {
    api.post.mockResolvedValue({ data: { filename: 'new.pdb', path: 'structures/new.pdb' } });
    const viewer = await open();
    await act(() => viewer.current.uploadStructureFile(new File([''], 'new.pdb')));
    expect(viewer.current.selectedStructureFile).toBe('structures/new.pdb');
    expect(viewer.current.viewSpec.structure.file).toBe('structures/new.pdb');
  });
});

describe('opening a stored view', () => {
  it('shows the stored step and metric, not the default ones', async () => {
    server.view = viewOf({ analysis_uuid: 'cest', step: 'STEP1', name: 'kex' });
    const viewer = await open();
    // Still loading the list: the stored name must already be safe.
    expect(viewer.current.viewSpec.metric.name).toBe('kex');
    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('kex'));
    expect(viewer.current.viewSpec.metric).toMatchObject({ step: 'STEP1', name: 'kex' });
    await waitFor(() => expect(lastStored()?.view_spec.metric.name).toBe('kex'), { timeout: 2000 });
    expect(requests('/settings')).toHaveLength(1);
    expect(requests('/metrics')).toHaveLength(1);
  });

  it('fills in a step and metric that an older view lacks', async () => {
    server.view = viewOf({ analysis_uuid: 'cest' });
    const viewer = await open();
    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('dw_ab'));
    expect(viewer.current.viewSpec.metric).toMatchObject({ step: 'STEP2', name: 'dw_ab' });
  });

  it('keeps the stored metric when the list cannot be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    server.metrics = () => Promise.reject(new Error('offline'));
    server.view = viewOf({ analysis_uuid: 'cest', step: 'STEP2', name: 'kex' });
    const viewer = await open();
    await waitFor(() => expect(viewer.current.error).toBe('Failed to load metrics'));
    expect(viewer.current.viewSpec.metric.name).toBe('kex');
  });
});

describe('saved views and reset', () => {
  const saved = (id: string, selection: Partial<ViewSpec['metric']>) => ({
    id, name: id, created_at: null, spec: viewOf(selection),
  });

  it('applies the metric of a view, also of another analysis, and fills in a missing one', async () => {
    server.view = viewOf({ analysis_uuid: 'cest', step: 'STEP2', name: 'dw_ab' });
    server.saved = [
      saved('old', { analysis_uuid: 'cest', step: 'STEP2' }),
      saved('other', { analysis_uuid: 'cpmg', step: 'FIT', name: 'r2' }),
    ];
    server.metrics = analysis => (analysis === 'cpmg' ? [metric('r1', true), metric('r2')] : METRICS);
    const viewer = await open();
    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('dw_ab'));

    act(() => viewer.current.applySavedView('old'));
    expect(viewer.current.selectedMetric?.key).toBe('dw_ab');
    act(() => viewer.current.applySavedView('other'));
    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('r2'));
  });

  it('resets the settings but still names what is shown', async () => {
    server.view = setSection(
      viewOf({ analysis_uuid: 'cest', step: 'STEP1', name: 'kex' }), 'color', { palette: 'magma' });
    const viewer = await open();
    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('kex'));
    act(() => viewer.current.resetViewSpec());
    expect(viewer.current.viewSpec).toEqual(viewOf({ analysis_uuid: 'cest', step: 'STEP1', name: 'kex' }));
    expect(viewer.current.selectedMetric?.key).toBe('kex');
  });
});

describe('when the stored view cannot be loaded', () => {
  const saved = { id: 'mine', name: 'mine', created_at: null, spec: viewOf({ analysis_uuid: 'cest' }) };
  /** Longer than the delay of the autosave. */
  const pastAutosave = () => act(() => new Promise(resolve => setTimeout(resolve, 700)));

  async function openFailing(settings: () => unknown = () => Promise.reject(new Error('offline'))) {
    server.view = setSection(
      viewOf({ analysis_uuid: 'cest', step: 'STEP1', name: 'kex' }), 'color', { palette: 'magma', reverse: true });
    server.view = setSection(server.view, 'structure', { offset: 86 });
    server.saved = [saved];
    server.settings = settings;
    const { result } = renderHook(() => useStructureViewer('p1'));
    await waitFor(() => expect(result.current.settingsError).not.toBeNull());
    return result;
  }
  async function loadAgain(viewer: { current: ReturnType<typeof useStructureViewer> }) {
    server.settings = undefined;
    await act(() => viewer.current.loadSettings());
    expect(viewer.current.settingsError).toBeNull();
    expect(viewer.current.isSettingsLoaded).toBe(true);
  }

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('saves nothing, also after a change, and asks only once', async () => {
    const viewer = await openFailing();
    await pastAutosave();
    act(() => viewer.current.setPalette('plasma'));
    act(() => viewer.current.saveCurrentView('new'));
    await pastAutosave();
    expect(api.patch).not.toHaveBeenCalled();
    expect(viewer.current.isSettingsLoaded).toBe(false);
    expect(requests('/settings')).toHaveLength(1);
  });

  it('takes an answer without a view as a failure', async () => {
    await openFailing(() => ({ data: '<!doctype html>' }));
    await pastAutosave();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('gives the reason of the server, and can fail again', async () => {
    const viewer = await openFailing(() => Promise.reject({ response: { data: { detail: 'Database is down' } } }));
    expect(viewer.current.settingsError).toContain('Database is down');
    await act(() => viewer.current.loadSettings());
    expect(viewer.current.settingsError).toContain('Database is down');
    expect(requests('/settings')).toHaveLength(2);
    await pastAutosave();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('shows and keeps the stored view and saved views after loading again', async () => {
    const viewer = await openFailing();
    await loadAgain(viewer);
    expect(viewer.current.viewSpec).toEqual(server.view);
    expect(viewer.current.savedViews).toEqual([saved]);
    expect(viewer.current.selectedStructureFile).toBe(FILE);
    expect(viewer.current.selectedSource).toEqual(CEST);
    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('kex'));
    await waitFor(() => expect(api.patch).toHaveBeenCalled(), { timeout: 2000 });
    for (const [, body] of api.patch.mock.calls) {
      expect(body).toEqual({ view_spec: server.view, saved_views: [saved] });
    }
    expect(requests('/settings')).toHaveLength(2);
  });

  it('keeps what was chosen before loading again', async () => {
    const viewer = await openFailing();
    act(() => viewer.current.setPalette('plasma'));
    act(() => viewer.current.setSelectedSource(CPMG));
    await waitFor(() => expect(viewer.current.selectedMetric?.key).toBe('dw_ab'));
    act(() => viewer.current.saveCurrentView('new'));

    await loadAgain(viewer);
    const { viewSpec, savedViews } = viewer.current;
    expect(viewSpec.color).toMatchObject({ palette: 'plasma', reverse: true });
    expect(viewSpec.metric).toMatchObject({ analysis_uuid: 'cpmg', step: 'FIT', name: 'dw_ab' });
    expect(viewSpec.structure).toMatchObject({ file: FILE, offset: 86 });
    expect(savedViews.map(v => v.name)).toEqual(['mine', 'new']);
    expect(viewer.current.selectedSource).toEqual(CPMG);
    expect(viewer.current.selectedStep).toBe('FIT');
    await waitFor(() => expect(lastStored()?.saved_views).toHaveLength(2), { timeout: 2000 });
  });
});
