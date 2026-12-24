// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runDetail } from '../lib/processing.fixtures';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));

import ProcessingRuns from './ProcessingRuns';

const refused = (detail: string) =>
  new AxiosError('refused', '409', undefined, undefined, {
    data: { detail },
    status: 409,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

function open() {
  render(
    <MemoryRouter initialEntries={['/projects/p1/processing']}>
      <Routes>
        <Route path="/projects/:projectUuid/processing" element={<ProcessingRuns />} />
        <Route path="/projects/:projectUuid/processing/:runUuid" element={<p>Run page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  server.get.mockReset().mockResolvedValue({ data: [runDetail()] });
  server.post.mockReset();
  server.delete.mockReset().mockResolvedValue({});
});
afterEach(cleanup);

describe('processing runs', () => {
  it('starts a run and opens it', async () => {
    server.get.mockResolvedValue({ data: [] });
    server.post.mockRejectedValueOnce(refused('This is not a pseudo-3D experiment.'));
    server.post.mockResolvedValueOnce({ data: runDetail() });
    open();
    expect(await screen.findByText(/Nothing processed yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Process raw data' }));
    const start = screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Experiment folder'), {
      target: { value: '/data/sample/10' },
    });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'R1' } });
    fireEvent.click(start);
    expect(await screen.findByText('This is not a pseudo-3D experiment.')).toBeTruthy();
    fireEvent.click(start);
    expect(await screen.findByText('Run page')).toBeTruthy();
    expect(server.post).toHaveBeenLastCalledWith('/api/projects/p1/processing', {
      name: 'R1',
      source_path: '/data/sample/10',
    });
  });

  it('deletes only after a question, and says why it could not', async () => {
    server.delete.mockRejectedValueOnce(refused('A spectrum of this project uses this run.'));
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Relaxation' }));
    expect(server.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Permanently' }));
    expect(await screen.findByText('A spectrum of this project uses this run.')).toBeTruthy();
    await waitFor(() =>
      expect(server.delete).toHaveBeenCalledWith('/api/projects/p1/processing/r1'),
    );
  });

  it('does not offer to delete a run that is being worked on', async () => {
    server.get.mockResolvedValue({ data: [runDetail({ stage: 'process', status: 'RUNNING' })] });
    open();
    const button = await screen.findByRole('button', { name: 'Delete Relaxation' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it('takes the values of a finished run when asked to', async () => {
    const finished = runDetail({ stage: 'registered', status: 'COMPLETED', reusable: true });
    server.get.mockResolvedValue({
      data: [finished, runDetail({ run_uuid: 'r2', name: 'Unfinished' })],
    });
    server.post.mockResolvedValueOnce({ data: runDetail({ run_uuid: 'r3' }) });
    open();
    await screen.findByText('Relaxation');
    fireEvent.click(screen.getByRole('button', { name: 'Process raw data' }));
    const values = screen.getByLabelText('Values') as HTMLSelectElement;
    expect([...values.options].map((o) => o.text)).toEqual([
      'Read from the data',
      'As in “Relaxation”',
    ]);
    fireEvent.change(screen.getByLabelText('Experiment folder'), {
      target: { value: '/data/sample/11' },
    });
    expect(screen.queryByLabelText('Convert and process right away')).toBeNull();
    fireEvent.change(values, { target: { value: 'r1' } });
    fireEvent.click(screen.getByLabelText('Convert and process right away'));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText('Run page')).toBeTruthy();
    expect(server.post).toHaveBeenCalledWith('/api/projects/p1/processing', {
      name: 'sample/11',
      source_path: '/data/sample/11',
      values_from: 'r1',
      start: true,
    });
  });
});
