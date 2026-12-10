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

/**
 * Why a residue does or does not have a value.
 *
 * - `ok`       — mapped to the structure and the metric has a value
 * - `failed`   — the metric was fitted but produced no value (fit failure)
 * - `no_data`  — the metric was never computed for this residue
 * - `missing`  — the NMR residue has no counterpart in the structure
 */
export type ResidueStatus = 'ok' | 'failed' | 'no_data' | 'missing';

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
  status: ResidueStatus;
  type_match: boolean;
  scope: 'per_residue' | 'global_shared' | 'fixed';
  probe: string;
  /** Same residue in the other numbering scheme(s), for exports. */
  struct_auth_res_num: number | null;
  struct_label_res_num: number | null;
}

/** Colour for a residue state that carries no value (matches the 3D view). */
export const STATUS_COLORS: Record<Exclude<ResidueStatus, 'ok'>, string> = {
  failed: '#d97706',
  no_data: '#94a3b8',
  missing: '#ef4444',
};

export const STATUS_LABELS: Record<ResidueStatus, string> = {
  ok: 'Fitted',
  failed: 'Fit failed',
  no_data: 'No data',
  missing: 'Missing from structure',
};

/** Colour for a residue that has no value, by status. */
export function statusColor(status: ResidueStatus): string {
  return status === 'ok' ? STATUS_COLORS.no_data : STATUS_COLORS[status];
}

/**
 * Does a Mol* component carry polymer residues?
 *
 * Mol*'s default preset splits a model into polymer, ligand, ion and water
 * components. Only the polymer one may receive the metric putty: a putty
 * representation over a single-atom ion is drawn as a lone sphere, which is
 * what appeared as an unexplained ball at a chain terminus.
 *
 * Kept pure and outside the viewer so it can be tested without loading Mol*.
 */
export function isPolymerComponentData(data: unknown): boolean {
  const value = data as { polymerResidueCount?: unknown } | null | undefined;
  return typeof value?.polymerResidueCount === 'number' && value.polymerResidueCount > 0;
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
  /** Numbering the offset was applied in. */
  numbering: 'auth' | 'label';
  /** True when "label" was requested but the file has no label numbering. */
  numbering_fallback: boolean;
}

/** One chain of a structure file, in both numbering schemes. */
export interface StructureChainInfo {
  id: string;
  residue_count: number;
  auth_range: number[];
  label_range: number[];
  has_label_numbering: boolean;
}

export interface StructureChainsResponse {
  chains: StructureChainInfo[];
  has_label_numbering: boolean;
}

/**
 * Mapped residues whose NMR type does not match the structure residue type.
 *
 * A non-empty list is the clearest sign that the offset is wrong: the residue
 * numbers line up, but the chemistry does not.
 */
export function typeMismatches(residues: MappedResidue[]): MappedResidue[] {
  return residues.filter(
    r => r.status !== 'missing' && !r.type_match && !!r.nmr_res_name
  );
}

/** How a metric value is presented: keep the sign, or plot its magnitude. */
export type ValueTransform = 'signed' | 'abs';

/** Colour-range strategy. Signed metrics default to a symmetric range. */
export type RangeMode = 'auto' | 'symmetric' | 'manual';

export type ScaleMode = 'linear' | 'log' | 'rank';

export type NumberingMode = 'auth' | 'label';

export interface ViewerSettings {
  structure_file: string | null;
  analysis_uuid: string | null;
  step: string | null;
  metric_key: string | null;
  chain: string;
  /** Residue numbering the offset applies to (D5). */
  numbering: NumberingMode;
  offset: number;
  all_chains: boolean;
  scale: ScaleMode;
  range_mode: RangeMode;
  manual_min: number | null;
  manual_max: number | null;
  palette: string;
  /** Flip the palette direction (low/high swapped). */
  reverse: boolean;
  no_data_style: 'thin_grey' | 'hidden';
  use_abs_for_thickness: boolean;
  color_by_signed_value: boolean;
  /**
   * Explicit Signed / |abs| choice. `null` means "decide from the metric":
   * a signed metric whose sign ChemEx determines (CEST Δω) starts as signed,
   * everything else as |abs|.
   */
  transform: ValueTransform | null;
}

export interface ViewerSettingsUpdate {
  structure_file?: string | null;
  analysis_uuid?: string | null;
  step?: string | null;
  metric_key?: string | null;
  chain?: string;
  numbering?: NumberingMode;
  offset?: number;
  all_chains?: boolean;
  scale?: ScaleMode;
  range_mode?: RangeMode;
  manual_min?: number | null;
  manual_max?: number | null;
  palette?: string;
  reverse?: boolean;
  no_data_style?: 'thin_grey' | 'hidden';
  use_abs_for_thickness?: boolean;
  color_by_signed_value?: boolean;
  transform?: ValueTransform | null;
}

export const DEFAULT_VIEWER_SETTINGS: ViewerSettings = {
  structure_file: null,
  analysis_uuid: null,
  step: null,
  metric_key: null,
  chain: 'A',
  numbering: 'auth',
  offset: 0,
  all_chains: false,
  scale: 'linear',
  range_mode: 'auto',
  manual_min: null,
  manual_max: null,
  palette: 'viridis',
  reverse: false,
  no_data_style: 'thin_grey',
  use_abs_for_thickness: true,
  color_by_signed_value: true,
  transform: null,
};

export interface ExportRequest {
  analysis_uuid: string;
  step: string;
  metric_key: string;
  chain: string;
  offset: number;
  all_chains: boolean;
  scale: ScaleMode;
  range_mode: RangeMode;
  manual_min: number | null;
  manual_max: number | null;
  palette: string;
  reverse: boolean;
  no_data_style: 'thin_grey' | 'hidden';
  structure_file: string | null;
  transform: ValueTransform;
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

/** Palettes offered in the UI, with a label that explains the scale type. */
export const PALETTE_OPTIONS: Array<{ value: PaletteName; label: string; diverging: boolean }> = [
  { value: 'viridis', label: 'Viridis (sequential)', diverging: false },
  { value: 'plasma', label: 'Plasma (sequential)', diverging: false },
  { value: 'cividis', label: 'Cividis (colour-blind safe)', diverging: false },
  { value: 'inferno', label: 'Inferno (sequential)', diverging: false },
  { value: 'magma', label: 'Magma (sequential)', diverging: false },
  { value: 'blue_white_red', label: 'Blue – white – red (diverging)', diverging: true },
  { value: 'red_white_blue', label: 'Red – white – blue (diverging)', diverging: true },
];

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
 * Resolved colour scale for one metric: the value range, and how values are
 * folded into it.
 *
 * `diverging` means the scale is centred on zero (signed metrics), so the
 * palette is interpolated through its midpoint and the bar chart gets a
 * symmetric axis.
 */
export interface RangeSpec {
  min: number;
  max: number;
  /** Centred on zero: use a diverging palette and a symmetric axis. */
  diverging: boolean;
  /** Values are folded to |value| before normalising (magnitude metrics, log scale). */
  useAbs: boolean;
}

export interface RangeOptions {
  scale: ScaleMode;
  transform: ValueTransform;
  range_mode: RangeMode;
  manual_min: number | null;
  manual_max: number | null;
}

/**
 * Decide whether a metric is shown signed or as a magnitude.
 *
 * The persisted setting wins. With no explicit choice we follow the metric:
 * a signed metric whose sign ChemEx can determine (CEST Δω) starts signed;
 * CPMG Δω has no defined sign, so it starts as |Δω|.
 */
export function resolveTransform(
  settings: Pick<ViewerSettings, 'transform'>,
  metric: Pick<MetricInfo, 'signed' | 'sign_defined'> | null
): ValueTransform {
  if (settings.transform) return settings.transform;
  return metric && metric.signed && metric.sign_defined ? 'signed' : 'abs';
}

function log10(value: number): number {
  return Math.log10(Math.max(Math.abs(value), 1e-10));
}

/**
 * Compute the colour range for the mapped residues.
 *
 * - `abs` transform: range over |value| (sequential palette).
 * - `signed` transform: symmetric range `[-M, +M]` with `M = max|value|`, so
 *   zero sits at the palette midpoint. Negative shifts are never hidden.
 * - `log` scale: range over `log10|value|`; always sequential.
 * - `manual`: the given min/max win; a symmetric range is stretched to ±max
 *   when the transform is signed.
 */
export function resolveColorRange(
  residues: MappedResidue[],
  options: RangeOptions
): RangeSpec {
  const values = residues
    .filter(r => r.has_data && r.value !== null && Number.isFinite(r.value))
    .map(r => r.value as number);

  const logScale = options.scale === 'log';
  // A signed metric on a log scale has no meaningful sign; fall back to |value|.
  const signed = options.transform === 'signed' && !logScale;

  const manual =
    options.range_mode === 'manual' &&
    options.manual_min !== null &&
    options.manual_max !== null;

  if (manual) {
    let lo = options.manual_min as number;
    let hi = options.manual_max as number;
    if (logScale) {
      lo = log10(lo);
      hi = log10(hi);
    }
    if (lo > hi) {
      const swap = lo;
      lo = hi;
      hi = swap;
    }
    if (signed) {
      // Manual bounds on a signed metric are read as ±max so zero stays centred.
      const magnitude = Math.max(Math.abs(lo), Math.abs(hi));
      lo = -magnitude;
      hi = magnitude;
    }
    if (!(hi > lo)) hi = lo + 1;
    return { min: lo, max: hi, diverging: signed && lo < 0 && hi > 0, useAbs: !signed };
  }

  const fallback: RangeSpec = signed
    ? { min: -1, max: 1, diverging: true, useAbs: false }
    : { min: 0, max: 1, diverging: false, useAbs: true };

  if (values.length === 0) return fallback;

  if (logScale) {
    const logs = values.filter(v => Math.abs(v) > 0).map(log10);
    if (logs.length === 0) return fallback;
    return {
      min: Math.min(...logs),
      max: Math.max(...logs),
      diverging: false,
      useAbs: true,
    };
  }

  if (signed) {
    const magnitude = Math.max(...values.map(v => Math.abs(v))) || 1;
    return { min: -magnitude, max: magnitude, diverging: true, useAbs: false };
  }

  const magnitudes = values.map(v => Math.abs(v));
  return {
    min: Math.min(...magnitudes),
    max: Math.max(...magnitudes),
    diverging: false,
    useAbs: true,
  };
}

/** Map a value into [0, 1] using an already-resolved range. */
export function normalizeValue(value: number, spec: RangeSpec): number {
  if (!Number.isFinite(value)) return 0.5;
  if (spec.max <= spec.min) return 0.5;
  const v = spec.useAbs ? Math.abs(value) : value;
  return Math.max(0, Math.min(1, (v - spec.min) / (spec.max - spec.min)));
}

/**
 * Pick the palette that will actually be drawn.
 *
 * A diverging scale needs a palette with a neutral midpoint. When the user has
 * chosen a sequential palette (the default is viridis) we substitute the
 * diverging pair rather than drawing a signed metric on a one-sided ramp.
 */
export function resolvePalette(
  palette: string,
  diverging: boolean
): { name: PaletteName; diverging: boolean } {
  const name = (palette in PALETTES ? palette : 'viridis') as PaletteName;
  const paletteDiverges = PALETTES[name].diverging;
  if (diverging && !paletteDiverges) {
    return { name: 'blue_white_red', diverging: true };
  }
  return { name, diverging: diverging && paletteDiverges };
}

/** Everything needed to colour one metric consistently across all views. */
export interface ColorSpec {
  range: RangeSpec;
  palette: PaletteName;
  diverging: boolean;
  colorFor: (value: number) => string;
  normalized: (value: number) => number;
}

/**
 * Resolve range + palette in one place. The 3D viewer, bar chart, table and
 * export scripts must all go through this so they cannot disagree.
 */
export function resolveColorSpec(
  residues: MappedResidue[],
  settings: ViewerSettings
): ColorSpec {
  const transform: ValueTransform = settings.transform ?? 'abs';
  const range = resolveColorRange(residues, {
    scale: settings.scale,
    transform,
    range_mode: settings.range_mode,
    manual_min: settings.manual_min,
    manual_max: settings.manual_max,
  });
  const palette = resolvePalette(settings.palette, range.diverging);
  const normalized = (value: number) => {
    const t = normalizeValue(value, range);
    return settings.reverse ? 1 - t : t;
  };
  return {
    range,
    palette: palette.name,
    diverging: palette.diverging,
    normalized,
    colorFor: (value: number) =>
      getColorForValue(normalized(value), palette.name, palette.diverging),
  };
}

/**
 * Range of |value|, used for putty thickness. Width can never encode a sign,
 * so it always uses magnitudes regardless of the colour transform.
 */
export function resolveMagnitudeRange(residues: MappedResidue[]): {
  min: number;
  max: number;
} {
  const magnitudes = residues
    .filter(r => r.has_data && r.value !== null && Number.isFinite(r.value))
    .map(r => Math.abs(r.value as number));
  if (magnitudes.length === 0) return { min: 0, max: 1 };
  return { min: Math.min(...magnitudes), max: Math.max(...magnitudes) };
}

/** Normalise |value| into [0, 1] for the putty size theme. */
export function normalizeMagnitude(
  value: number,
  scale: ScaleMode,
  range: { min: number; max: number }
): number {
  const magnitude = Math.abs(value);
  if (!Number.isFinite(magnitude)) return 0;
  if (scale === 'log') {
    if (magnitude <= 0) return 0;
    const logV = Math.log10(magnitude);
    const logMin = log10(range.min);
    const logMax = log10(range.max);
    if (logMax <= logMin) return 0.5;
    return Math.max(0, Math.min(1, (logV - logMin) / (logMax - logMin)));
  }
  if (range.max <= range.min) return 0.5;
  return Math.max(0, Math.min(1, (magnitude - range.min) / (range.max - range.min)));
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
 * One bar of the sequence chart: a (chain, residue) position and the value to
 * plot. A residue with several probes contributes a single bar — the probe with
 * the largest magnitude — but the value keeps its sign.
 */
export interface BarDatum {
  /** chain + residue number, unique per bar */
  key: string;
  position: number;
  /** axis label ("17", or "B 17" when several chains are shown) */
  label: string;
  value: number | null;
  residue: MappedResidue;
}

/** Group mapped residues into one bar per (chain, residue number). */
export function buildBarSeries(residues: MappedResidue[]): BarDatum[] {
  const grouped = new Map<string, MappedResidue[]>();
  for (const r of residues) {
    const key = `${r.chain}|${r.struct_res_num}`;
    const list = grouped.get(key) || [];
    list.push(r);
    grouped.set(key, list);
  }
  const multiChain = new Set(residues.map(r => r.chain)).size > 1;

  return Array.from(grouped.entries())
    .sort(([, a], [, b]) => {
      if (a[0].struct_res_num !== b[0].struct_res_num) {
        return a[0].struct_res_num - b[0].struct_res_num;
      }
      return a[0].chain.localeCompare(b[0].chain);
    })
    .map(([key, items]) => {
      const withData = items.filter(i => i.has_data && i.value !== null);
      const representative =
        withData.length > 0
          ? withData.reduce((best, cur) =>
              Math.abs(cur.value as number) > Math.abs(best.value as number) ? cur : best
            )
          : null;
      const residue = representative ?? items[0];
      return {
        key,
        position: residue.struct_res_num,
        label: multiChain
          ? `${residue.chain} ${residue.struct_res_num}`
          : String(residue.struct_res_num),
        value: representative ? (representative.value as number) : null,
        residue,
      };
    });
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
  metricInfo: MetricInfo | null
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
    reverse: settings.reverse,
    no_data_style: settings.no_data_style,
    structure_file: settings.structure_file,
    transform: resolveTransform(settings, metricInfo),
  };
}