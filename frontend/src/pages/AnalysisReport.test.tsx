// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({}) }));

import AnalysisReport from './AnalysisReport';

const BASE = '/api/projects/p1/analysis/abcdefgh-1';
let analysis: Record<string, unknown>;
let routes: Record<string, unknown>;
/** Names of the files the browser was asked to save. */
let saved: string[];

function open() {
  render(
    <MemoryRouter initialEntries={['/projects/p1/analysis/abcdefgh-1/report']}>
      <Routes>
        <Route path="/projects/:projectUuid/analysis/:analysisUuid" element={<p>Analysis page</p>} />
        <Route path="/projects/:projectUuid/analysis/:analysisUuid/report" element={<AnalysisReport />} />
      </Routes>
    </MemoryRouter>,
  );
}
const requested = (part: string) => server.get.mock.calls.map(([url]) => url as string).filter((url) => url.includes(part));
const report = () => document.querySelector('iframe')!;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  saved = [];
  analysis = { analysis_uuid: 'abcdefgh-1', name: 'R1 600', analysis_type: 'R1', status: 'COMPLETED' };
  routes = {
    '/api/projects/p1': () => ({ analyses: [analysis] }),
    '/report/palettes': [],
    '/report.html': (url: string) => `<p>Report in ${new URL(url, 'http://x').searchParams.get('palette')}</p>`,
    '/report.json': { schema: 'report-v1' },
    '/download': new Blob(['file']),
  };
  server.get.mockReset().mockImplementation((url: string) => answers(routes)(url));
  server.post.mockReset().mockResolvedValue({ data: { task_id: 't1', download_url: '/files/download?token=x' } });
  window.URL.createObjectURL = vi.fn(() => 'blob:file');
  window.URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('report page', () => {
  it('shows the report in a frame that cannot run scripts', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'R1 600' })).toBeTruthy();
    expect(report().srcdoc).toContain('Report in okabe_ito');
    expect(report().hasAttribute('sandbox')).toBe(true);
    expect(report().getAttribute('sandbox')).not.toContain('allow-scripts');
  });

  it('still opens when only the data model is missing', async () => {
    delete routes['/report.json'];
    open();
    expect(await screen.findByRole('heading', { name: 'R1 600' })).toBeTruthy();
  });

  it('says why there is no report, and leads back to the analysis', async () => {
    routes['/report.html'] = refused('This analysis has no results yet.', 404);
    open();
    expect(await screen.findByText('This analysis has no results yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Analysis' }));
    expect(screen.getByText('Analysis page')).toBeTruthy();
  });

  it('draws the report again in the chosen colours', async () => {
    open();
    fireEvent.click(await screen.findByTitle('Select Plot Color Theme'));
    fireEvent.click(screen.getByRole('button', { name: /Deep Violet/ }));
    await vi.waitFor(() => expect(report().srcdoc).toContain('Report in deep_violet'));
    fireEvent.click(screen.getByTitle('Select Plot Color Theme'));
    fireEvent.change(screen.getByPlaceholderText('#0072B2'), { target: { value: 'ff8800' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await vi.waitFor(() => expect(report().srcdoc).toContain('Report in #ff8800'));
  });
});

const EXPORTS = [
  { button: /PDF/, start: '/report/async', status: '/report/status/t1', direct: '/report.pdf', file: 'R1 600_abcdefgh_report.pdf', directFile: 'R1 600_report.pdf' },
  { button: /Plots/, start: '/export/plots/async', status: '/export/plots/status/t1', direct: '/export/plots', file: 'R1 600_plots_okabe_ito.zip', directFile: 'R1 600_plots_okabe_ito.zip' },
];

describe.each(EXPORTS)('download of $file', ({ button, start, status, direct, file, directFile }) => {
  it('waits until the server has made the file', async () => {
    const states = [refused('unknown', 404), { status: 'PENDING' }, { status: 'SUCCESS' }];
    routes[status] = () => states.shift();
    open();
    await screen.findByRole('heading', { name: 'R1 600' });
    fireEvent.click(screen.getByRole('button', { name: button }));
    await pass(4100);
    expect(saved).toEqual([]);
    await pass(2100);
    expect(saved).toEqual([file]);
    expect(server.post).toHaveBeenCalledWith(BASE + start, { style: 'publication', palette: 'okabe_ito' });
    expect(server.get).toHaveBeenCalledWith('/files/download?token=x', { responseType: 'blob' });
  });

  it('asks for the file directly when the background job fails', async () => {
    routes[status] = { status: 'FAILURE', error: 'worker died' };
    routes[direct] = new Blob(['file']);
    open();
    await screen.findByRole('heading', { name: 'R1 600' });
    fireEvent.click(screen.getByRole('button', { name: button }));
    await pass(2100);
    expect(saved).toEqual([directFile]);
    expect(requested(`${direct}?style=publication&palette=okabe_ito`)).toHaveLength(1);
    expect(window.alert).not.toHaveBeenCalled();
  });

  it('says what went wrong when both ways fail, and can be tried again', async () => {
    routes[status] = { status: 'FAILURE', error: 'worker died' };
    open();
    await screen.findByRole('heading', { name: 'R1 600' });
    fireEvent.click(screen.getByRole('button', { name: button }));
    await pass(2100);
    expect(saved).toEqual([]);
    expect(window.alert).toHaveBeenCalledWith('worker died');
    expect((screen.getByRole('button', { name: button }) as HTMLButtonElement).disabled).toBe(false);
  });
});
