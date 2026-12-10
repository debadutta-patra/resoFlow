/**
 * Structure Viewer - Pure logic for metric catalogue, mapping, and export.
 * Shared between frontend (UI) and backend (export script generation).
 */

// import { SpinSystemKey } from './spinSystem';

export interface StructureFileInfo {
  filename: string;
  path: string;
  format: 'pdb' | 'cif' | 'mmcif' | 'bcif';
  size: number;
  uploaded_at: string;
  source: 'upload' | 'rcsb' | 'alphafold';
  source_id: string | null;
}

export interface StepInfo {
  name: string;
  is_primary: boolean;
  residue_count: number;
}

export interface StructureSourceInfo {
  analysis_uuid: string;
  name: string;
  analysis_type: string;
  status: string;
  steps: StepInfo[];
  fit_mode: string;
}

export interface MetricInfo {
  key: string;
  label: string;
  unit: string;
  scope: 'per_residue' | 'global_shared' | 'fixed';
  signed: boolean;
  sign_defined: boolean;
  is_default: boolean;
  step_specific: boolean;
}

export interface MappedResidue {
  nmr_key: string;
  nmr_res_num: number;
  nmr_symbol: string | null;
  chain: string;
  struct_res_num: number;
  struct_ins_code: string;
  struct_res_name: string;
  nmr_res_name: string | null;
  value: number | null;
  error: number | null;
  has_data: boolean;
  scope: 'per_residue' | 'global_shared' | 'fixed';
  probe: string;
}

export interface MatchReport {
  total_nmr: number;
  total_struct: number;
  matched: number;
  type_matches: number;
  offset_used: number;
  chain: string;
  all_chains: boolean;
  unmatched_nmr: string[];
  unmatched_struct: number[];
}

export interface ViewerSettings {
  structure_file: string | null;
  analysis_uuid: string | null;
  step: string | null;
  metric_key: string | null;
  chain: string;
  offset: number;
  all_chains: boolean;
  scale: 'linear' | 'log' | 'rank';
  range_mode: 'auto' | 'manual';
  manual_min: number | null;
  manual_max: number | null;
  palette: string;
  no_data_style: 'thin_grey' | 'hidden';
  use_abs_for_thickness: boolean;
  color_by_signed_value: boolean;
}

export interface ViewerSettingsUpdate {
  structure_file?: string | null;
  analysis_uuid?: string | null;
  step?: string | null;
  metric_key?: string | null;
  chain?: string;
  offset?: number;
  all_chains?: boolean;
  scale?: 'linear' | 'log' | 'rank';
  range_mode?: 'auto' | 'manual';
  manual_min?: number | null;
  manual_max?: number | null;
  palette?: string;
  no_data_style?: 'thin_grey' | 'hidden';
  use_abs_for_thickness?: boolean;
  color_by_signed_value?: boolean;
}

export const DEFAULT_VIEWER_SETTINGS: ViewerSettings = {
  structure_file: null,
  analysis_uuid: null,
  step: null,
  metric_key: null,
  chain: 'A',
  offset: 0,
  all_chains: false,
  scale: 'linear',
  range_mode: 'auto',
  manual_min: null,
  manual_max: null,
  palette: 'viridis',
  no_data_style: 'thin_grey',
  use_abs_for_thickness: true,
  color_by_signed_value: true,
};

export interface ExportRequest {
  analysis_uuid: string;
  step: string;
  metric_key: string;
  chain: string;
  offset: number;
  all_chains: boolean;
  scale: 'linear' | 'log' | 'rank';
  range_mode: 'auto' | 'manual';
  manual_min: number | null;
  manual_max: number | null;
  palette: string;
  no_data_style: 'thin_grey' | 'hidden';
  structure_file: string | null;
}

// Palette definitions matching backend
export const PALETTES = {
  viridis: { name: 'viridis', diverging: false },
  plasma: { name: 'plasma', diverging: false },
  cividis: { name: 'cividis', diverging: false },
  inferno: { name: 'inferno', diverging: false },
  magma: { name: 'magma', diverging: false },
  blue_white_red: { name: 'blue white red', diverging: true },
  red_white_blue: { name: 'red white blue', diverging: true },
} as const;

export type PaletteName = keyof typeof PALETTES;

/**
 * Get default metric key for an analysis type
 */
export function getDefaultMetricKey(analysisType: string): string {
  const type = analysisType.toUpperCase();
  if (['15N-CEST', 'CEST', 'CPMG', 'EXCHANGE'].includes(type)) return 'dw_ab';
  if (['R1', 'R2'].includes(type)) return 'rate';
  if (type === 'HETNOE') return 'rate';
  if (type === 'SDM') return 'j0';
  return 'dw_ab';
}

/**
 * Normalize value based on scale
 */
export function normalizeValue(
  value: number,
  scale: 'linear' | 'log' | 'rank',
  vmin: number,
  vmax: number,
  useAbs: boolean = true
): number {
  if (scale === 'log') {
    const v = useAbs ? Math.abs(value) : value;
    if (v <= 0) return 0;
    const logV = Math.log10(v);
    const logMin = Math.log10(Math.max(vmin, 1e-10));
    const logMax = Math.log10(Math.max(vmax, 1e-10));
    if (logMax <= logMin) return 0.5;
    return Math.max(0, Math.min(1, (logV - logMin) / (logMax - logMin)));
  }
  if (scale === 'rank') {
    // Rank normalization would need all values - simplified to linear here
    return normalizeValue(value, 'linear', vmin, vmax, useAbs);
  }
  // linear
  if (vmax <= vmin) return 0.5;
  const v = useAbs ? Math.abs(value) : value;
  return Math.max(0, Math.min(1, (v - vmin) / (vmax - vmin)));
}

/**
 * Compute value range for mapped residues
 */
export function computeValueRange(
  residues: MappedResidue[],
  scale: 'linear' | 'log' | 'rank',
  useAbs: boolean = true
): { min: number; max: number } {
  const values = residues
    .filter(r => r.has_data && r.value !== null)
    .map(r => useAbs ? Math.abs(r.value!) : r.value!);
  
  if (values.length === 0) return { min: 0, max: 1 };
  
  if (scale === 'log') {
    const logValues = values.filter(v => v > 0).map(v => Math.log10(v));
    if (logValues.length === 0) return { min: 0, max: 1 };
    return { min: Math.min(...logValues), max: Math.max(...logValues) };
  }
  
  return { min: Math.min(...values), max: Math.max(...values) };
}

/**
 * Get color for a normalized value using a palette
 * Returns CSS color string
 */
export function getColorForValue(
  normalizedValue: number,
  palette: PaletteName,
  diverging: boolean = false
): string {
  // Simplified: interpolate between palette colors
  // In production, use a proper color scale library like d3-scale-chromatic
  const colors = PALETTE_COLORS[palette];
  if (!colors || colors.length < 2) return '#6366f1';
  
  if (diverging && colors.length >= 3) {
    // Diverging: negative (0) -> mid (0.5) -> positive (1)
    if (normalizedValue <= 0.5) {
      return interpolateColor(colors[0], colors[1], normalizedValue * 2);
    } else {
      return interpolateColor(colors[1], colors[2], (normalizedValue - 0.5) * 2);
    }
  }
  
  // Sequential
  const idx = normalizedValue * (colors.length - 1);
  const i = Math.floor(idx);
  const t = idx - i;
  if (i >= colors.length - 1) return colors[colors.length - 1];
  return interpolateColor(colors[i], colors[i + 1], t);
}

// Palette color stops (simplified for frontend)
const PALETTE_COLORS: Record<PaletteName, string[]> = {
  viridis: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
  plasma: ['#0d0887', '#6a00a8', '#b12a90', '#e16462', '#fca636', '#f0f921'],
  cividis: ['#00224e', '#3b6a8c', '#7ab285', '#bfd24a', '#ffea46'],
  inferno: ['#000004', '#410967', '#932567', '#dd513a', '#fb9a06', '#fcfea4'],
  magma: ['#000004', '#3b0f6f', '#8c2981', '#de4968', '#fe9f6d', '#fcfdbf'],
  blue_white_red: ['#374eb8', '#ffffff', '#df3b3b'],
  red_white_blue: ['#df3b3b', '#ffffff', '#374eb8'],
};

function interpolateColor(c1: string, c2: string, t: number): string {
  const hex1 = c1.replace('#', '');
  const hex2 = c2.replace('#', '');
  const r1 = parseInt(hex1.slice(0, 2), 16);
  const g1 = parseInt(hex1.slice(2, 4), 16);
  const b1 = parseInt(hex1.slice(4, 6), 16);
  const r2 = parseInt(hex2.slice(0, 2), 16);
  const g2 = parseInt(hex2.slice(2, 4), 16);
  const b2 = parseInt(hex2.slice(4, 6), 16);
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const b = Math.round(b1 + (b2 - b1) * t);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Sort residues by sequence position
 */
export function sortMappedResidues(residues: MappedResidue[]): MappedResidue[] {
  return [...residues].sort((a, b) => {
    // Primary sort by structure residue number
    if (a.struct_res_num !== b.struct_res_num) {
      return a.struct_res_num - b.struct_res_num;
    }
    // Secondary sort by chain
    if (a.chain !== b.chain) {
      return a.chain.localeCompare(b.chain);
    }
    return 0;
  });
}

/**
 * Get residues for bar chart (one per sequence position, using max |value| for multi-probe)
 */
export function getBarChartData(residues: MappedResidue[]): Array<{
  position: number;
  label: string;
  value: number | null;
  has_data: boolean;
  color: string;
}> {
  // Group by struct_res_num
  const grouped = new Map<number, MappedResidue[]>();
  for (const r of residues) {
    const list = grouped.get(r.struct_res_num) || [];
    list.push(r);
    grouped.set(r.struct_res_num, list);
  }
  
  return Array.from(grouped.entries())
    .sort(([a], [b]) => a - b)
    .map(([pos, items]) => {
      const withData = items.filter(i => i.has_data);
      const value = withData.length > 0 
        ? Math.max(...withData.map(i => Math.abs(i.value || 0)))
        : null;
      const hasData = value !== null;
      return {
        position: pos,
        label: `${pos}`,
        value,
        has_data: hasData,
        color: hasData ? getColorForValue(0.5, 'viridis') : '#94a3b8', // placeholder
      };
    });
}

/**
 * Client-side residue-number offset detection.
 *
 * Mirrors the backend algorithm so the UI can compute an offset without a
 * round-trip (e.g. from residues already parsed in the browser). Scores by
 * residue-type matches when a sequence is available, otherwise by the number of
 * NMR residues that land on an existing structure residue. Ties prefer the
 * offset that aligns the first NMR residue with the first structure residue.
 */
export interface ClientStructureResidue {
  chain: string;
  auth_seq_id: number;
  res_name_1letter: string;
}

export interface ClientNmrResidue {
  nmr_key: string;
  nmr_res_num: number;
  nmr_symbol: string | null;
}

export interface AutoOffsetResult {
  offset: number;
  matches: number;
  total: number;
  type_matches: number;
}

export function autoDetectOffsetClient(
  nmrResidues: ClientNmrResidue[],
  structureResidues: ClientStructureResidue[],
  projectSequence: string,
  chain: string,
  searchRange: [number, number] = [-100, 100]
): AutoOffsetResult {
  const structLookup = new Map<number, string>();
  for (const residue of structureResidues) {
    if (residue.chain === chain) {
      structLookup.set(residue.auth_seq_id, residue.res_name_1letter.toUpperCase());
    }
  }

  const nmrNumbers = nmrResidues.map(r => r.nmr_res_num);
  const structNumbers = [...structLookup.keys()];
  const startAlignedOffset =
    nmrNumbers.length && structNumbers.length
      ? Math.min(...structNumbers) - Math.min(...nmrNumbers)
      : 0;

  const evaluate = (offset: number) => {
    let matches = 0;
    let typeMatches = 0;
    for (const nmr of nmrResidues) {
      const structAA = structLookup.get(nmr.nmr_res_num + offset);
      if (!structAA) continue;
      matches += 1;
      const nmrAA = projectSequence[nmr.nmr_res_num - 1]?.toUpperCase() ?? nmr.nmr_symbol?.toUpperCase();
      if (nmrAA && nmrAA === structAA) typeMatches += 1;
    }
    return { matches, typeMatches };
  };

  let bestOffset = 0;
  let bestScore = -1;

  for (let offset = searchRange[0]; offset <= searchRange[1]; offset++) {
    const { matches, typeMatches } = evaluate(offset);
    const score = projectSequence ? typeMatches : matches;
    if (score > bestScore) {
      bestScore = score;
      bestOffset = offset;
      continue;
    }
    if (score === bestScore) {
      const distance = Math.abs(offset - startAlignedOffset);
      const bestDistance = Math.abs(bestOffset - startAlignedOffset);
      if (distance < bestDistance || (distance === bestDistance && Math.abs(offset) < Math.abs(bestOffset))) {
        bestOffset = offset;
      }
    }
  }

  const { matches, typeMatches } = evaluate(bestOffset);
  return {
    offset: bestOffset,
    matches,
    total: nmrResidues.length,
    type_matches: typeMatches,
  };
}

/**
 * Create export request from current viewer state
 */
export function createExportRequest(
  settings: ViewerSettings,
  _metricInfo: MetricInfo | null
): ExportRequest {
  return {
    analysis_uuid: settings.analysis_uuid || '',
    step: settings.step || '',
    metric_key: settings.metric_key || '',
    chain: settings.chain,
    offset: settings.offset,
    all_chains: settings.all_chains,
    scale: settings.scale,
    range_mode: settings.range_mode,
    manual_min: settings.manual_min,
    manual_max: settings.manual_max,
    palette: settings.palette,
    no_data_style: settings.no_data_style,
    structure_file: settings.structure_file,
  };
}