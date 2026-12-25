// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({}) }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('../components/FileBrowserModal', () => ({
  default: ({ isOpen, onSelect }: { isOpen: boolean; onSelect: (path: string) => void }) =>
    isOpen ? <button onClick={() => onSelect('/data/ubiquitin/T1.ft2')}>Pick T1.ft2</button> : null,
}));

import ProjectDetails from './ProjectDetails';

let project: Record<string, unknown> & { spectra: unknown[]; analyses: unknown[] };
let features: Record<string, boolean>;

const Elsewhere = () => <p>{useLocation().pathname}</p>;
async function open(tab?: 'Spectra' | 'Analysis') {
  render(
    <MemoryRouter initialEntries={['/projects/p1']}>
      <Routes>
        <Route path="/projects/:projectUuid" element={<ProjectDetails />} />
        <Route path="*" element={<Elsewhere />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: 'Ubiquitin' });
  if (tab) fireEvent.click(screen.getByRole('button', { name: tab }));
}

beforeEach(() => {
  features = {};
  project = {
    project_uuid: 'p1',
    name: 'Ubiquitin',
    local_directory_path: '/data/ubiquitin',
    protein_sequence: 'MQIFVK',
    molecular_weight: '8.6',
    experiments: '',
    spectra: [{ id: 1, spectrum_uuid: 's1', name: 'T1 600', file_path: '/data/ubiquitin/T1_600.ft2' }],
    analyses: [
      { id: 1, analysis_uuid: 'a1', name: 'R1 600', analysis_type: 'R1', status: 'COMPLETED', created_at: '2026-01-02T10:00:00Z' },
    ],
  };
  server.get.mockReset().mockImplementation(
    answers({ '/api/projects/p1': () => ({ ...project }), '/api/capabilities': () => ({ features }) }),
  );
  server.post.mockReset().mockResolvedValue({ data: {} });
  server.put.mockReset();
  server.delete.mockReset().mockResolvedValue({ data: {} });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('project page', () => {
  it('saves the project information', async () => {
    server.put.mockImplementation(async (_url: string, body: object) => ({ data: { ...project, ...body } }));
    await open();
    fireEvent.change(screen.getByDisplayValue('Ubiquitin'), { target: { value: 'Ubiquitin 298 K' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(await screen.findByText('Project updated successfully!')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Ubiquitin 298 K' })).toBeTruthy();
    expect(server.put).toHaveBeenCalledWith('/api/projects/p1', {
      name: 'Ubiquitin 298 K',
      protein_sequence: 'MQIFVK',
      molecular_weight: '8.6',
      experiments: '',
    });
  });

  it('keeps what was typed when saving fails', async () => {
    server.put.mockRejectedValue(refused('read-only', 500));
    await open();
    fireEvent.change(screen.getByDisplayValue('MQIFVK'), { target: { value: 'MQIFVKTLTG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(await screen.findByText('Failed to save project updates.')).toBeTruthy();
    expect(screen.getByDisplayValue('MQIFVKTLTG')).toBeTruthy();
  });

  it('adds the chosen file as a spectrum', async () => {
    await open('Spectra');
    expect(screen.getByRole('link', { name: /T1 600/ }).getAttribute('href')).toBe('/projects/p1/spectra/s1');
    fireEvent.click(screen.getByRole('button', { name: 'Add Spectrum' }));
    project.spectra.push({ id: 2, spectrum_uuid: 's2', name: 'T1.ft2', file_path: '/data/ubiquitin/T1.ft2' });
    fireEvent.click(screen.getByRole('button', { name: 'Pick T1.ft2' }));
    expect((await screen.findByRole('link', { name: /T1\.ft2/ })).getAttribute('href')).toBe('/projects/p1/spectra/s2');
    expect(server.post).toHaveBeenCalledWith('/api/projects/p1/spectra', {
      name: 'T1.ft2',
      file_path: '/data/ubiquitin/T1.ft2',
    });
  });

  it('removes a spectrum only after a question', async () => {
    await open('Spectra');
    fireEvent.click(screen.getByTitle('Remove Spectrum'));
    expect(server.delete).not.toHaveBeenCalled();
    project.spectra = [];
    fireEvent.click(screen.getByRole('button', { name: 'Delete Permanently' }));
    expect(await screen.findByText('No spectra added yet.')).toBeTruthy();
    expect(server.delete).toHaveBeenCalledWith('/api/projects/p1/spectra/s1');
  });

  it('offers raw-data processing only where the server has it', async () => {
    await open('Spectra');
    expect(screen.queryByRole('link', { name: 'Process Raw Data' })).toBeNull();
    cleanup();
    features = { processing: true };
    await open('Spectra');
    expect((await screen.findByRole('link', { name: 'Process Raw Data' })).getAttribute('href')).toBe('/projects/p1/processing');
  });

  it.each([
    [/T1 Relaxation/, 'R1'],
    [/T2 Relaxation/, 'R2'],
    [/hetNOE Ratio/, 'hetNOE'],
    [/Spectral Density/, 'SDM'],
    [/15N-CEST/, '15N-CEST'],
    [/^CPMG/, 'CPMG'],
    [/^Exchange/, 'EXCHANGE'],
  ])('creates an analysis of the chosen type (%s)', async (button, analysis_type) => {
    await open('Analysis');
    fireEvent.click(screen.getByRole('button', { name: 'Add New Analysis' }));
    const create = screen.getByRole('button', { name: 'Create Analysis' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText(/T1 Relaxation Room Temp/), { target: { value: 'New one' } });
    fireEvent.click(screen.getByRole('button', { name: button }));
    fireEvent.click(create);
    await waitFor(() =>
      expect(server.post).toHaveBeenCalledWith('/api/projects/p1/analysis', { name: 'New one', analysis_type }),
    );
    expect(await screen.findByText('Analysis created successfully')).toBeTruthy();
  });

  it('opens an analysis', async () => {
    await open('Analysis');
    fireEvent.click(screen.getByRole('heading', { name: 'R1 600' }));
    expect(screen.getByText('/projects/p1/analysis/a1')).toBeTruthy();
  });

  it('deletes an analysis only after a question, and stays on the page', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    await open('Analysis');
    fireEvent.click(screen.getByTitle('Delete Analysis'));
    expect(server.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTitle('Delete Analysis'));
    expect(await screen.findByText('No analyses yet')).toBeTruthy();
    expect(server.delete).toHaveBeenCalledWith('/api/projects/p1/analysis/a1');
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});
