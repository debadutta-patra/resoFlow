/**
 * ViewSpec — the single serialisable description of what the Structure Viewer
 * shows.
 *
 * It mirrors `backend/app/services/structure/view_spec.py` (the persisted
 * shape) and drives the Mol* rendering, the chart/table and every export. The
 * flat `ViewerSettings` object the components consume is now *derived* from a
 * spec, so the persisted state and the rendered state cannot drift apart.
 */

import {
  DEFAULT_VIEWER_SETTINGS,
  resolveTransform,
  type MetricInfo,
  type NumberingMode,
  type RangeMode,
  type ScaleMode,
  type StructureSourceInfo,
  type ValueTransform,
  type ViewerSettings,
} from './structureViewer';

export const VIEW_SPEC_VERSION = 1;

export type BackgroundMode = 'theme' | 'white' | 'black';
export type BaseRepresentation = 'cartoon' | 'putty' | 'ribbon' | 'surface';
export type DataMode = 'color_only' | 'width_and_color';

export interface CameraSpec {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov: number;
  /** Scene radius at capture time, used to size export clip planes. */
  radius: number | null;
}

export interface ViewSpecStructure {
  file: string | null;
  numbering: NumberingMode;
  /** Selected chains; the UI currently picks one. */
  chains: string[];
  offset: number;
  map_all_chains: boolean;
  /** Model of a multi-model file (NMR ensemble); 0 for a single model. */
  model: number;
}

export interface ViewSpecMetric {
  analysis_uuid: string | null;
  step: string | null;
  name: string | null;
  /** null = derive from the metric (CEST Δω signed, CPMG Δω magnitude). */
  transform: ValueTransform | null;
}

export interface ViewSpecRange {
  mode: RangeMode;
  min: number | null;
  max: number | null;
}

export interface ViewSpecColor {
  palette: string;
  range: ViewSpecRange;
  reverse: boolean;
  scale: ScaleMode;
  no_data_style: 'thin_grey' | 'hidden';
  no_data: string;
  failed: string;
  missing: string;
}

export interface ViewSpecRepresentation {
  base: BaseRepresentation;
  data_mode: DataMode;
  /**
   * Thinnest part drawn, as a fraction (0-1) of the thickest one. Covers
   * residues without a value too. 0 keeps the built-in thin trace.
   */
  min_width: number;
  probe_spheres: boolean;
  sphere_scale: number;
  show_sidechains: boolean;
}

export interface ViewSpecHighlight {
  threshold: number | null;
  label_residues: boolean;
}

export interface ViewSpecScene {
  background: BackgroundMode;
  ortho: boolean;
  outline: boolean;
  /** Show the colour bar, on screen and in image exports. */
  legend: boolean;
  camera: CameraSpec | null;
}

export interface ViewSpec {
  version: number;
  structure: ViewSpecStructure;
  metric: ViewSpecMetric;
  color: ViewSpecColor;
  representation: ViewSpecRepresentation;
  highlight: ViewSpecHighlight;
  scene: ViewSpecScene;
}

export interface SavedView {
  id: string;
  name: string;
  created_at: string | null;
  spec: ViewSpec;
}

export const DEFAULT_VIEW_SPEC: ViewSpec = {
  version: VIEW_SPEC_VERSION,
  structure: {
    file: null,
    numbering: 'auth',
    chains: [DEFAULT_VIEWER_SETTINGS.chain],
    offset: 0,
    map_all_chains: false,
    model: 0,
  },
  metric: {
    analysis_uuid: null,
    step: null,
    name: null,
    transform: null,
  },
  color: {
    palette: DEFAULT_VIEWER_SETTINGS.palette,
    range: { mode: 'auto', min: null, max: null },
    reverse: false,
    scale: 'linear',
    no_data_style: 'thin_grey',
    no_data: '#bbbbbb',
    failed: '#d97706',
    missing: '#ef4444',
  },
  representation: {
    base: 'putty',
    data_mode: 'width_and_color',
    min_width: 0,
    probe_spheres: false,
    sphere_scale: 1,
    show_sidechains: false,
  },
  highlight: { threshold: null, label_residues: false },
  scene: {
    background: 'theme',
    ortho: false,
    outline: false,
    legend: true,
    camera: null,
  },
};

/**
 * Reconcile the saved structure selection with the files that exist.
 *
 * A project keeps its selection in the ViewSpec, but the file behind it can be
 * deleted (or the project imported from elsewhere). Without this, every request
 * keeps addressing a file that is gone and the viewer stays blank behind a 404.
 */
export function reconcileStructureFile(
  files: Array<{ path: string }>,
  current: string | null
): { file: string | null; changed: boolean } {
  if (!current) return { file: null, changed: false };
  if (files.some(f => f.path === current)) return { file: current, changed: false };
  return { file: files[0]?.path ?? null, changed: true };
}

/**
 * Step to show for an analysis: the wanted one if the analysis has it, else the
 * primary step. The backend takes the last step as primary when none is marked.
 */
export function reconcileStep(
  source: Pick<StructureSourceInfo, 'steps'>,
  wanted: string | null
): string | null {
  const { steps } = source;
  if (steps.some(s => s.name === wanted)) return wanted;
  return (steps.find(s => s.is_primary) ?? steps[steps.length - 1])?.name ?? null;
}

/**
 * Metric to show: the wanted one if this step has it, else the default one.
 *
 * An empty list keeps the wanted name, so a saved metric is not lost while the
 * list loads or when loading it fails.
 */
export function reconcileMetricName(
  metrics: Array<Pick<MetricInfo, 'key' | 'is_default'>>,
  wanted: string | null
): string | null {
  if (metrics.length === 0 || metrics.some(m => m.key === wanted)) return wanted;
  return (metrics.find(m => m.is_default) ?? metrics[0]).key;
}

/**
 * Bare filename of a structure path.
 *
 * The structure endpoints take a filename and reject anything containing a
 * path, while the selectors hold the project-relative path.
 */
export function structureBasename(pathOrName: string): string {
  return pathOrName.split('/').pop() ?? pathOrName;
}

/** Chain currently selected (the UI selects one at a time). */
export function selectedChain(spec: ViewSpec): string {
  return spec.structure.chains[0] ?? 'A';
}

/**
 * Flatten a ViewSpec into the shape the existing components consume.
 *
 * `transform` is resolved against the metric here, so every consumer sees one
 * concrete value instead of each one re-deciding what "auto" means.
 */
export function settingsFromViewSpec(
  spec: ViewSpec,
  metric: Pick<MetricInfo, 'signed' | 'sign_defined'> | null
): ViewerSettings {
  return {
    structure_file: spec.structure.file,
    analysis_uuid: spec.metric.analysis_uuid,
    step: spec.metric.step,
    metric_key: spec.metric.name,
    chain: selectedChain(spec),
    numbering: spec.structure.numbering,
    offset: spec.structure.offset,
    all_chains: spec.structure.map_all_chains,
    model: spec.structure.model,
    scale: spec.color.scale,
    range_mode: spec.color.range.mode,
    manual_min: spec.color.range.min,
    manual_max: spec.color.range.max,
    palette: spec.color.palette,
    reverse: spec.color.reverse,
    no_data_style: spec.color.no_data_style,
    no_data_color: spec.color.no_data,
    failed_color: spec.color.failed,
    missing_color: spec.color.missing,
    use_abs_for_thickness: true,
    color_by_signed_value: spec.metric.transform !== 'abs',
    transform: resolveTransform(spec.metric, metric),
  };
}

/** Build a ViewSpec from the legacy flat settings (mirrors the backend). */
export function viewSpecFromSettings(settings: ViewerSettings): ViewSpec {
  return {
    ...DEFAULT_VIEW_SPEC,
    structure: {
      file: settings.structure_file,
      numbering: settings.numbering ?? 'auth',
      chains: [settings.chain],
      offset: settings.offset,
      map_all_chains: settings.all_chains,
      model: settings.model,
    },
    metric: {
      analysis_uuid: settings.analysis_uuid,
      step: settings.step,
      name: settings.metric_key,
      transform: settings.transform ?? null,
    },
    color: {
      ...DEFAULT_VIEW_SPEC.color,
      palette: settings.palette,
      range: {
        mode: settings.range_mode,
        min: settings.manual_min,
        max: settings.manual_max,
      },
      reverse: settings.reverse,
      scale: settings.scale,
      no_data_style: settings.no_data_style,
      no_data: settings.no_data_color,
      failed: settings.failed_color,
      missing: settings.missing_color,
    },
  };
}

const NUMBERINGS: NumberingMode[] = ['auth', 'label'];
const RANGE_MODES: RangeMode[] = ['auto', 'symmetric', 'manual'];
const SCALES: ScaleMode[] = ['linear', 'log', 'rank'];
const BACKGROUNDS: BackgroundMode[] = ['theme', 'white', 'black'];
const BASES: BaseRepresentation[] = ['cartoon', 'putty', 'ribbon', 'surface'];
const DATA_MODES: DataMode[] = ['color_only', 'width_and_color'];
const TRANSFORMS: ValueTransform[] = ['signed', 'abs'];

function oneOf<T extends string>(value: unknown, allowed: T[], fallback: T): T {
  return typeof value === 'string' && (allowed as string[]).includes(value)
    ? (value as T)
    : fallback;
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function nullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cameraSpec(value: unknown): CameraSpec | null {
  if (!isRecord(value)) return null;
  const tuple = (raw: unknown, fallback: [number, number, number]): [number, number, number] => {
    if (!Array.isArray(raw) || raw.length !== 3) return fallback;
    const [x, y, z] = raw;
    return [
      finiteNumber(x, fallback[0]),
      finiteNumber(y, fallback[1]),
      finiteNumber(z, fallback[2]),
    ];
  };
  return {
    position: tuple(value.position, [0, 0, 0]),
    target: tuple(value.target, [0, 0, 0]),
    up: tuple(value.up, [0, 1, 0]),
    fov: finiteNumber(value.fov, 45),
    radius: nullableNumber(value.radius),
  };
}

/**
 * Defensive parse of a stored ViewSpec.
 *
 * The backend already validates, but a newer server (or a hand-edited project)
 * must never break the viewer: unknown keys are dropped and bad values fall
 * back to defaults, matching the backend's leniency.
 */
export function normalizeViewSpec(raw: unknown): ViewSpec {
  if (!isRecord(raw)) return DEFAULT_VIEW_SPEC;

  const structure = isRecord(raw.structure) ? raw.structure : {};
  const metric = isRecord(raw.metric) ? raw.metric : {};
  const color = isRecord(raw.color) ? raw.color : {};
  const range = isRecord(color.range) ? color.range : {};
  const representation = isRecord(raw.representation) ? raw.representation : {};
  const highlight = isRecord(raw.highlight) ? raw.highlight : {};
  const scene = isRecord(raw.scene) ? raw.scene : {};

  const chains = Array.isArray(structure.chains)
    ? structure.chains.filter((c): c is string => typeof c === 'string' && c !== '')
    : [];

  return {
    version: VIEW_SPEC_VERSION,
    structure: {
      file: nullableString(structure.file),
      numbering: oneOf(structure.numbering, NUMBERINGS, 'auth'),
      chains: chains.length > 0 ? chains : [DEFAULT_VIEW_SPEC.structure.chains[0]],
      offset: Math.trunc(finiteNumber(structure.offset, 0)),
      map_all_chains: structure.map_all_chains === true,
      model: Math.max(0, Math.trunc(finiteNumber(structure.model, 0))),
    },
    metric: {
      analysis_uuid: nullableString(metric.analysis_uuid),
      step: nullableString(metric.step),
      name: nullableString(metric.name),
      transform:
        metric.transform === null || metric.transform === undefined
          ? null
          : oneOf(metric.transform, TRANSFORMS, 'abs'),
    },
    color: {
      palette: nullableString(color.palette) ?? DEFAULT_VIEW_SPEC.color.palette,
      range: {
        mode: oneOf(range.mode, RANGE_MODES, 'auto'),
        min: nullableNumber(range.min),
        max: nullableNumber(range.max),
      },
      reverse: color.reverse === true,
      scale: oneOf(color.scale, SCALES, 'linear'),
      no_data_style: color.no_data_style === 'hidden' ? 'hidden' : 'thin_grey',
      no_data: nullableString(color.no_data) ?? DEFAULT_VIEW_SPEC.color.no_data,
      failed: nullableString(color.failed) ?? DEFAULT_VIEW_SPEC.color.failed,
      missing: nullableString(color.missing) ?? DEFAULT_VIEW_SPEC.color.missing,
    },
    representation: {
      base: oneOf(representation.base, BASES, 'putty'),
      data_mode: oneOf(representation.data_mode, DATA_MODES, 'width_and_color'),
      min_width: Math.min(1, Math.max(0, finiteNumber(representation.min_width, 0))),
      probe_spheres: representation.probe_spheres === true,
      sphere_scale: finiteNumber(representation.sphere_scale, 1),
      show_sidechains: representation.show_sidechains === true,
    },
    highlight: {
      threshold: nullableNumber(highlight.threshold),
      label_residues: highlight.label_residues === true,
    },
    scene: {
      background: oneOf(scene.background, BACKGROUNDS, 'theme'),
      ortho: scene.ortho === true,
      outline: scene.outline === true,
      // Absent means "on": the legend is the default.
      legend: scene.legend !== false,
      camera: cameraSpec(scene.camera),
    },
  };
}

/** Shallow-merge one section of a spec, leaving the rest untouched. */
export function setSection<K extends keyof ViewSpec>(
  spec: ViewSpec,
  section: K,
  changes: Partial<ViewSpec[K]>
): ViewSpec {
  return {
    ...spec,
    [section]: { ...(spec[section] as object), ...changes },
  } as ViewSpec;
}

/** Deep copy, so saved views never alias the active spec. */
export function cloneViewSpec(spec: ViewSpec): ViewSpec {
  return normalizeViewSpec(JSON.parse(JSON.stringify(spec)));
}

/**
 * The stored view, with what was chosen before it could be loaded on top.
 *
 * A field counts as chosen when it differs from its default. Another structure
 * or analysis than the stored one takes its whole section along: the stored
 * offset, chain or step belong to the stored one.
 */
export function mergeViewSpec(stored: ViewSpec, current: ViewSpec): ViewSpec {
  const chosen = <K extends keyof ViewSpec>(section: K): Partial<ViewSpec[K]> => {
    const defaults = DEFAULT_VIEW_SPEC[section];
    return Object.fromEntries(
      Object.entries(current[section]).filter(
        ([key, value]) => JSON.stringify(value) !== JSON.stringify(defaults[key as keyof ViewSpec[K]])
      )
    ) as Partial<ViewSpec[K]>;
  };

  const { file } = current.structure;
  const { analysis_uuid } = current.metric;
  let merged = stored;
  merged = setSection(merged, 'structure',
    file && file !== stored.structure.file ? current.structure : chosen('structure'));
  merged = setSection(merged, 'metric',
    analysis_uuid && analysis_uuid !== stored.metric.analysis_uuid
      ? current.metric
      : chosen('metric'));
  merged = setSection(merged, 'color', chosen('color'));
  merged = setSection(merged, 'representation', chosen('representation'));
  merged = setSection(merged, 'highlight', chosen('highlight'));
  return setSection(merged, 'scene', chosen('scene'));
}

/** A short, human label for a saved view row. */
export function describeView(spec: ViewSpec): string {
  const metric = spec.metric.name ?? 'no metric';
  const palette = spec.color.palette;
  return `${metric} · ${palette}${spec.color.reverse ? ' (reversed)' : ''}`;
}

/** Stable-ish id for a new saved view (no crypto dependency needed). */
export function newViewId(): string {
  return `view-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
