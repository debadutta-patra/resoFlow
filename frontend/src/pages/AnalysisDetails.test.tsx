// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn() }));
interface EditorProps {
  projectUuid: string;
  analysis: { analysis_uuid: string };
  analyses?: unknown[];
  availableSpectra?: unknown[];
  spectra?: unknown[];
  onStatusChange: (status: string) => void;
  onUpdate: () => Promise<void>;
  onDelete: () => void;
}
/** The props of the editor that is open: the page's job is to choose it and to feed it. */
const editor = vi.hoisted(() => ({ props: {} as EditorProps }));
const stand = vi.hoisted(() => (name: string) => (props: EditorProps) => {
  editor.props = props;
  return `${name} editor`;
});
vi.mock('../services/api', () => ({ default: server }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({}) }));
vi.mock('../components/AnalysisManager', () => ({ default: stand('Relaxation') }));
vi.mock('../components/CestAnalysisManager', () => ({ default: stand('CEST') }));
vi.mock('../components/CpmgAnalysisManager', () => ({ CpmgAnalysisManager: stand('CPMG') }));
vi.mock('../components/SdmAnalysisManager', () => ({ default: stand('SDM') }));
vi.mock('../components/ExchangeAnalysisManager', () => ({ ExchangeAnalysisManager: stand('Exchange') }));

import AnalysisDetails from './AnalysisDetails';

const REPORT = 'View Interactive Report';
let analysis: Record<string, unknown>;
const spectra = [{ id: 7, spectrum_uuid: 's7', name: 'T1 600' }];

function open(path = '/projects/p1/analysis/a1') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/projects/:projectUuid" element={<p>Project page</p>} />
        <Route path="/projects/:projectUuid/analysis/:analysisUuid" element={<AnalysisDetails />} />
        <Route path="/projects/:projectUuid/analysis/:analysisUuid/report" element={<p>Report page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  analysis = { analysis_uuid: 'a1', name: 'First', analysis_type: 'R1', status: 'PENDING', spectra: [{ b0: 600.13 }] };
  server.get.mockReset().mockImplementation(answers({ '/api/projects/p1': () => ({ spectra, analyses: [{ ...analysis }] }) }));
});
afterEach(cleanup);

describe('analysis page', () => {
  it.each([
    ['R1', 'Relaxation'],
    ['R2', 'Relaxation'],
    ['hetNOE', 'Relaxation'],
    ['15N-CEST', 'CEST'],
    ['CEST', 'CEST'],
    ['CPMG', 'CPMG'],
    ['SDM', 'SDM'],
    ['EXCHANGE', 'Exchange'],
  ])('opens %s in the %s editor', async (type, name) => {
    analysis.analysis_type = type;
    open();
    expect(await screen.findByText(`${name} editor`)).toBeTruthy();
    expect(editor.props.projectUuid).toBe('p1');
    expect(editor.props.analysis.analysis_uuid).toBe('a1');
    if (name === 'SDM') expect(editor.props.analyses).toEqual([expect.objectContaining({ analysis_uuid: 'a1', b0: 600.13 })]);
    else expect(editor.props.availableSpectra ?? editor.props.spectra).toEqual(spectra);
  });

  it('offers the report once there are results', async () => {
    open();
    await screen.findByText('Relaxation editor');
    expect(screen.queryByRole('button', { name: REPORT })).toBeNull();
    analysis.status = 'COMPLETED';
    act(() => editor.props.onStatusChange('COMPLETED'));
    fireEvent.click(await screen.findByRole('button', { name: REPORT }));
    expect(screen.getByText('Report page')).toBeTruthy();
  });

  it('loads the analysis again on request, without closing the editor', async () => {
    analysis.analysis_type = 'CPMG';
    open();
    await screen.findByText('CPMG editor');
    server.get.mockRejectedValueOnce(refused('down', 503));
    await act(() => editor.props.onUpdate());
    expect(screen.getByText('CPMG editor')).toBeTruthy();
    analysis.name = 'Renamed';
    await act(() => editor.props.onUpdate());
    expect(screen.getByRole('heading', { name: 'Renamed' })).toBeTruthy();
  });

  it('goes back to the project after the analysis was deleted', async () => {
    open();
    await screen.findByText('Relaxation editor');
    act(() => editor.props.onDelete());
    expect(screen.getByText('Project page')).toBeTruthy();
  });

  it('says what is wrong when there is nothing to show', async () => {
    open('/projects/p1/analysis/gone');
    expect(await screen.findByText('Analysis not found')).toBeTruthy();
    cleanup();
    server.get.mockRejectedValue(refused('Not enough permissions', 403));
    open();
    expect(await screen.findByText('Not enough permissions')).toBeTruthy();
  });
});
