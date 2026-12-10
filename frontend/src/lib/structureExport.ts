/**
 * Frontend export utilities - trigger backend export endpoints.
 *
 * Scripts are generated on the backend from the ViewSpec, so what is exported
 * is exactly what the viewer shows.
 */

import api from '../services/api';
import type { ViewSpec } from './viewSpec';

/**
 * Download a blob as a file
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportFilename(spec: ViewSpec, suffix: string): string {
  const analysis = spec.metric.analysis_uuid?.slice(0, 8) ?? 'analysis';
  const step = spec.metric.step ?? 'step';
  const metric = spec.metric.name ?? 'metric';
  return `resoflow_${analysis}_${step}_${metric}${suffix}`;
}

async function postExport(
  projectUuid: string,
  kind: 'pymol' | 'chimerax' | 'csv' | 'bundle' | 'bfactor',
  spec: ViewSpec
): Promise<Blob> {
  const response = await api.post(
    `/api/projects/${projectUuid}/structure/export/${kind}`,
    { view_spec: spec },
    { responseType: 'blob' }
  );
  return response.data as Blob;
}

/** The exact script text, for a "Copy script" button. */
export async function fetchPyMOLScript(projectUuid: string, spec: ViewSpec): Promise<string> {
  const response = await api.post(
    `/api/projects/${projectUuid}/structure/export/pymol`,
    { view_spec: spec },
    {
      responseType: 'text',
      transformResponse: [(data) => data],
    }
  );
  return typeof response.data === 'string' ? response.data : String(response.data);
}

/**
 * Export PyMOL script (.pml)
 */
export async function exportPyMOL(projectUuid: string, spec: ViewSpec): Promise<void> {
  const blob = await postExport(projectUuid, 'pymol', spec);
  downloadBlob(blob, exportFilename(spec, '.pml'));
}

/**
 * Export ChimeraX scripts (.defattr + .cxc as ZIP)
 */
export async function exportChimeraX(projectUuid: string, spec: ViewSpec): Promise<void> {
  const blob = await postExport(projectUuid, 'chimerax', spec);
  downloadBlob(blob, exportFilename(spec, '_chimerax.zip'));
}

/**
 * Export a self-contained ZIP: structure, both scripts, CSV, legend and README.
 */
export async function exportBundle(projectUuid: string, spec: ViewSpec): Promise<void> {
  const blob = await postExport(projectUuid, 'bundle', spec);
  downloadBlob(blob, exportFilename(spec, '_bundle.zip'));
}

/**
 * The structure file with the metric in the B-factor column.
 */
export async function exportBfactor(projectUuid: string, spec: ViewSpec): Promise<void> {
  const response = await api.post(
    `/api/projects/${projectUuid}/structure/export/bfactor`,
    { view_spec: spec },
    { responseType: 'blob' }
  );
  const extension = spec.structure.file?.toLowerCase().endsWith('.pdb') ? '.pdb' : '.cif';
  downloadBlob(response.data as Blob, exportFilename(spec, `_bfactor${extension}`));
}

/**
 * Export CSV mapping
 */
export async function exportCSV(projectUuid: string, spec: ViewSpec): Promise<void> {
  const blob = await postExport(projectUuid, 'csv', spec);
  downloadBlob(blob, exportFilename(spec, '.csv'));
}

/**
 * Export PNG snapshot
 *
 * PNG is produced client-side from the live canvas (see Structure3D); the
 * server endpoint remains a placeholder for offscreen rendering.
 */
export async function exportPNG(
  projectUuid: string,
  spec: ViewSpec
): Promise<void> {
  const params = new URLSearchParams({
    analysis_uuid: spec.metric.analysis_uuid || '',
    step: spec.metric.step || '',
    metric_key: spec.metric.name || '',
  });

  const response = await api.get(
    `/api/projects/${projectUuid}/structure/export/png?${params.toString()}`,
    { responseType: 'blob' }
  );

  downloadBlob(response.data, exportFilename(spec, '.png'));
}
