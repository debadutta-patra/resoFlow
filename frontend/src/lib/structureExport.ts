/**
 * Frontend export utilities - trigger backend export endpoints.
 * The actual script generation happens on the backend for reproducibility.
 */

import api from '../services/api';
import type { ViewerSettings, MappedResidue, MetricInfo } from './structureViewer';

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

/**
 * Export PyMOL script (.pml)
 */
export async function exportPyMOL(
  projectUuid: string,
  settings: ViewerSettings,
  _metricInfo: MetricInfo | null
): Promise<void> {
  const params = new URLSearchParams({
    analysis_uuid: settings.analysis_uuid || '',
    step: settings.step || '',
    metric_key: settings.metric_key || '',
    chain: settings.chain,
    offset: settings.offset.toString(),
    all_chains: settings.all_chains.toString(),
    scale: settings.scale,
    range_mode: settings.range_mode,
    palette: settings.palette,
    reverse: settings.reverse.toString(),
    no_data_style: settings.no_data_style,
    transform: settings.transform ?? 'abs',
  });
  
  if (settings.manual_min !== null) params.set('manual_min', settings.manual_min.toString());
  if (settings.manual_max !== null) params.set('manual_max', settings.manual_max.toString());
  if (settings.structure_file) params.set('structure_file', settings.structure_file);
  
  const response = await api.get(
    `/api/projects/${projectUuid}/structure/export/pymol?${params.toString()}`,
    { responseType: 'blob' }
  );
  
  const filename = `resoflow_${settings.analysis_uuid?.slice(0, 8)}_${settings.step}_${settings.metric_key}.pml`;
  downloadBlob(response.data, filename);
}

/**
 * Export ChimeraX scripts (.defattr + .cxc as ZIP)
 */
export async function exportChimeraX(
  projectUuid: string,
  settings: ViewerSettings,
  _metricInfo: MetricInfo | null
): Promise<void> {
  const params = new URLSearchParams({
    analysis_uuid: settings.analysis_uuid || '',
    step: settings.step || '',
    metric_key: settings.metric_key || '',
    chain: settings.chain,
    offset: settings.offset.toString(),
    all_chains: settings.all_chains.toString(),
    scale: settings.scale,
    range_mode: settings.range_mode,
    palette: settings.palette,
    reverse: settings.reverse.toString(),
    no_data_style: settings.no_data_style,
    transform: settings.transform ?? 'abs',
  });
  
  if (settings.manual_min !== null) params.set('manual_min', settings.manual_min.toString());
  if (settings.manual_max !== null) params.set('manual_max', settings.manual_max.toString());
  if (settings.structure_file) params.set('structure_file', settings.structure_file);
  
  const response = await api.get(
    `/api/projects/${projectUuid}/structure/export/chimerax?${params.toString()}`,
    { responseType: 'blob' }
  );
  
  const filename = `resoflow_${settings.analysis_uuid?.slice(0, 8)}_${settings.step}_${settings.metric_key}_chimerax.zip`;
  downloadBlob(response.data, filename);
}

/**
 * Export CSV mapping
 */
export async function exportCSV(
  projectUuid: string,
  settings: ViewerSettings,
  _metricInfo: MetricInfo | null
): Promise<void> {
  const params = new URLSearchParams({
    analysis_uuid: settings.analysis_uuid || '',
    step: settings.step || '',
    metric_key: settings.metric_key || '',
    chain: settings.chain,
    offset: settings.offset.toString(),
    all_chains: settings.all_chains.toString(),
  });
  
  if (settings.structure_file) params.set('structure_file', settings.structure_file);
  
  const response = await api.get(
    `/api/projects/${projectUuid}/structure/export/csv?${params.toString()}`,
    { responseType: 'blob' }
  );
  
  const filename = `resoflow_${settings.analysis_uuid?.slice(0, 8)}_${settings.step}_${settings.metric_key}.csv`;
  downloadBlob(response.data, filename);
}

/**
 * Export PNG snapshot
 * Note: Requires backend implementation with headless rendering
 */
export async function exportPNG(
  projectUuid: string,
  settings: ViewerSettings,
  _metricInfo: MetricInfo | null
): Promise<void> {
  const params = new URLSearchParams({
    analysis_uuid: settings.analysis_uuid || '',
    step: settings.step || '',
    metric_key: settings.metric_key || '',
    chain: settings.chain,
    offset: settings.offset.toString(),
    all_chains: settings.all_chains.toString(),
    scale: settings.scale,
    range_mode: settings.range_mode,
    palette: settings.palette,
    reverse: settings.reverse.toString(),
    no_data_style: settings.no_data_style,
    transform: settings.transform ?? 'abs',
  });
  
  if (settings.manual_min !== null) params.set('manual_min', settings.manual_min.toString());
  if (settings.manual_max !== null) params.set('manual_max', settings.manual_max.toString());
  if (settings.structure_file) params.set('structure_file', settings.structure_file);
  
  const response = await api.get(
    `/api/projects/${projectUuid}/structure/export/png?${params.toString()}`,
    { responseType: 'blob' }
  );
  
  const filename = `resoflow_${settings.analysis_uuid?.slice(0, 8)}_${settings.step}_${settings.metric_key}.png`;
  downloadBlob(response.data, filename);
}

/**
 * Build CSV content from mapped residues (for client-side preview)
 */
export function buildClientCSV(
  residues: MappedResidue[],
  analysisName: string,
  analysisUuid: string,
  step: string,
  metricKey: string,
  metricLabel: string,
  metricUnit: string
): string {
  const headers = [
    'nmr_key', 'nmr_res_num', 'nmr_symbol', 'chain',
    'struct_res_num', 'struct_ins_code', 'struct_res_name',
    'nmr_res_name', 'value', 'error', 'has_data', 'scope', 'probe',
    'analysis_name', 'analysis_uuid', 'step', 'metric_key', 'metric_label', 'metric_unit'
  ];
  
  const rows = residues.map(r => [
    r.nmr_key,
    r.nmr_res_num.toString(),
    r.nmr_symbol || '',
    r.chain,
    r.struct_res_num.toString(),
    r.struct_ins_code || '',
    r.struct_res_name,
    r.nmr_res_name || '',
    r.value?.toString() || '',
    r.error?.toString() || '',
    r.has_data.toString(),
    r.scope,
    r.probe,
    analysisName,
    analysisUuid,
    step,
    metricKey,
    metricLabel,
    metricUnit,
  ]);
  
  return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
}