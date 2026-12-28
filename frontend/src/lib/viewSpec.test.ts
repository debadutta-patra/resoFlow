import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIEW_SPEC,
  cloneViewSpec,
  mergeViewSpec,
  reconcileMetricName,
  reconcileStep,
  reconcileStructureFile,
  structureBasename,
  normalizeViewSpec,
  setSection,
  settingsFromViewSpec,
  viewSpecFromSettings,
  VIEW_SPEC_VERSION,
  type ViewSpec,
} from './viewSpec';
import { DEFAULT_VIEWER_SETTINGS } from './structureViewer';

const CEST = { signed: true, sign_defined: true };
const CPMG = { signed: true, sign_defined: false };

describe('normalizeViewSpec', () => {
  it('returns the defaults for junk input', () => {
    expect(normalizeViewSpec(null)).toEqual(DEFAULT_VIEW_SPEC);
    expect(normalizeViewSpec('nope')).toEqual(DEFAULT_VIEW_SPEC);
    expect(normalizeViewSpec(42)).toEqual(DEFAULT_VIEW_SPEC);
  });

  it('fills missing sections but keeps what is present', () => {
    const spec = normalizeViewSpec({ color: { palette: 'magma' } });

    expect(spec.color.palette).toBe('magma');
    expect(spec.color.range.mode).toBe('auto');
    expect(spec.structure.numbering).toBe('auth');
    expect(spec.representation.base).toBe('putty');
    expect(spec.scene.camera).toBeNull();
  });

  it('pins the version this build understands', () => {
    expect(normalizeViewSpec({ version: 99 }).version).toBe(VIEW_SPEC_VERSION);
  });

  it('falls back to safe values for bad enums and numbers', () => {
    const spec = normalizeViewSpec({
      structure: { numbering: 'nope', offset: 'x', chains: [] },
      color: { scale: 'square', range: { mode: 'weird', min: 'a' } },
      representation: { base: 'blob', sphere_scale: 'big' },
      scene: { background: 'pink' },
    });

    expect(spec.structure.numbering).toBe('auth');
    expect(spec.structure.offset).toBe(0);
    expect(spec.structure.chains).toEqual(['A']);
    expect(spec.color.scale).toBe('linear');
    expect(spec.color.range.mode).toBe('auto');
    expect(spec.color.range.min).toBeNull();
    expect(spec.representation.base).toBe('putty');
    expect(spec.representation.sphere_scale).toBe(1);
    expect(spec.scene.background).toBe('theme');
  });

  it('keeps the minimum thickness within 0 and 1', () => {
    const minWidth = (value: unknown) =>
      normalizeViewSpec({ representation: { min_width: value } }).representation.min_width;

    expect(minWidth(0.35)).toBe(0.35);
    expect(minWidth(7)).toBe(1);
    expect(minWidth(-1)).toBe(0);
    expect(minWidth('thick')).toBe(0);
    expect(minWidth(undefined)).toBe(0);
  });

  it('keeps a valid camera and repairs a malformed one', () => {
    const good = normalizeViewSpec({
      scene: { camera: { position: [1, 2, 3], target: [0, 0, 0], up: [0, 1, 0], fov: 30 } },
    });
    expect(good.scene.camera).toEqual({
      position: [1, 2, 3],
      target: [0, 0, 0],
      up: [0, 1, 0],
      fov: 30,
      radius: null,
    });

    const bad = normalizeViewSpec({
      scene: { camera: { position: [1, 2], target: 'x', fov: 'wide' } },
    });
    expect(bad.scene.camera?.position).toEqual([0, 0, 0]);
    expect(bad.scene.camera?.fov).toBe(45);
  });
});

describe('settingsFromViewSpec', () => {
  it('flattens every field the components read', () => {
    const spec: ViewSpec = {
      ...DEFAULT_VIEW_SPEC,
      structure: {
        file: 'structures/a.cif',
        numbering: 'label',
        chains: ['B'],
        offset: 4,
        map_all_chains: true,
        model: 0,
      },
      metric: { analysis_uuid: 'an', step: 'STEP1', name: 'dw_ab', transform: 'abs' },
      color: {
        ...DEFAULT_VIEW_SPEC.color,
        palette: 'plasma',
        reverse: true,
        range: { mode: 'manual', min: -2, max: 2 },
      },
    };

    const settings = settingsFromViewSpec(spec, CEST);

    expect(settings.structure_file).toBe('structures/a.cif');
    expect(settings.analysis_uuid).toBe('an');
    expect(settings.metric_key).toBe('dw_ab');
    expect(settings.chain).toBe('B');
    expect(settings.numbering).toBe('label');
    expect(settings.offset).toBe(4);
    expect(settings.all_chains).toBe(true);
    expect(settings.palette).toBe('plasma');
    expect(settings.reverse).toBe(true);
    expect(settings.range_mode).toBe('manual');
    expect(settings.manual_min).toBe(-2);
    expect(settings.manual_max).toBe(2);
    // An explicit abs choice wins over the metric.
    expect(settings.transform).toBe('abs');
  });

  it('derives the transform from the metric when the spec says auto', () => {
    expect(settingsFromViewSpec(DEFAULT_VIEW_SPEC, CEST).transform).toBe('signed');
    expect(settingsFromViewSpec(DEFAULT_VIEW_SPEC, CPMG).transform).toBe('abs');
    expect(settingsFromViewSpec(DEFAULT_VIEW_SPEC, null).transform).toBe('abs');
  });
});

describe('viewSpecFromSettings', () => {
  it('round-trips the legacy flat settings', () => {
    const legacy = {
      ...DEFAULT_VIEWER_SETTINGS,
      structure_file: 'structures/x.pdb',
      analysis_uuid: 'an-2',
      step: 'STEP2',
      metric_key: 'kex_ab',
      chain: 'C',
      numbering: 'auth' as const,
      offset: -3,
      all_chains: true,
      palette: 'cividis',
      reverse: true,
      range_mode: 'manual' as const,
      manual_min: 0,
      manual_max: 10,
      scale: 'log' as const,
      no_data_style: 'hidden' as const,
      transform: 'signed' as const,
    };

    const spec = viewSpecFromSettings(legacy);
    const back = settingsFromViewSpec(spec, CEST);

    expect(back.structure_file).toBe('structures/x.pdb');
    expect(back.analysis_uuid).toBe('an-2');
    expect(back.step).toBe('STEP2');
    expect(back.metric_key).toBe('kex_ab');
    expect(back.chain).toBe('C');
    expect(back.offset).toBe(-3);
    expect(back.all_chains).toBe(true);
    expect(back.palette).toBe('cividis');
    expect(back.reverse).toBe(true);
    expect(back.range_mode).toBe('manual');
    expect(back.manual_min).toBe(0);
    expect(back.manual_max).toBe(10);
    expect(back.scale).toBe('log');
    expect(back.no_data_style).toBe('hidden');
    expect(back.transform).toBe('signed');
  });
});

describe('setSection and cloneViewSpec', () => {
  it('patches one section and leaves the rest untouched', () => {
    const patched = setSection(DEFAULT_VIEW_SPEC, 'color', { palette: 'magma' });

    expect(patched.color.palette).toBe('magma');
    expect(patched.color.reverse).toBe(false);
    expect(patched.structure).toEqual(DEFAULT_VIEW_SPEC.structure);
  });

  it('clones deeply so saved views cannot alias the live spec', () => {
    const original = setSection(DEFAULT_VIEW_SPEC, 'structure', { offset: 7 });
    const copy = cloneViewSpec(original);
    copy.structure.offset = 99;

    expect(original.structure.offset).toBe(7);
    expect(copy.structure.offset).toBe(99);
  });
});

describe('structureBasename', () => {
  it('reduces a project-relative path to the filename the API expects', () => {
    // Regression: deletion sent "structures/x.cif" to an endpoint that only
    // accepts a bare filename, so every delete was rejected.
    expect(structureBasename('structures/9JMT.cif')).toBe('9JMT.cif');
    expect(structureBasename('9JMT.cif')).toBe('9JMT.cif');
    expect(structureBasename('nested/dir/x.pdb')).toBe('x.pdb');
  });
});

describe('reconcileStructureFile', () => {
  const files = [{ path: 'structures/9JMT.cif' }, { path: 'structures/old.cif' }];

  it('keeps a selection that still exists', () => {
    // Regression: a deleted file stayed in the saved view, so every request
    // 404'd and the viewer came up blank with no way to recover.
    expect(reconcileStructureFile(files, 'structures/old.cif')).toEqual({
      file: 'structures/old.cif',
      changed: false,
    });
  });

  it('falls back to the first file when the selection is gone', () => {
    expect(reconcileStructureFile(files, 'structures/deleted.cif')).toEqual({
      file: 'structures/9JMT.cif',
      changed: true,
    });
  });

  it('clears the selection when the project has no files', () => {
    expect(reconcileStructureFile([], 'structures/deleted.cif')).toEqual({
      file: null,
      changed: true,
    });
  });

  it('leaves an empty selection alone', () => {
    expect(reconcileStructureFile(files, null)).toEqual({ file: null, changed: false });
  });
});

describe('reconcileStep', () => {
  const steps = [
    { name: 'STEP1', is_primary: false, residue_count: 1 },
    { name: 'STEP2', is_primary: true, residue_count: 1 },
    { name: 'STEP3', is_primary: false, residue_count: 1 },
  ];

  it('keeps a step the analysis has', () => {
    expect(reconcileStep({ steps }, 'STEP1')).toBe('STEP1');
  });

  it('takes the primary step otherwise, and the last one when none is marked', () => {
    expect(reconcileStep({ steps }, null)).toBe('STEP2');
    expect(reconcileStep({ steps }, 'GONE')).toBe('STEP2');
    expect(reconcileStep({ steps: steps.map(s => ({ ...s, is_primary: false })) }, null)).toBe('STEP3');
    expect(reconcileStep({ steps: [] }, 'STEP1')).toBeNull();
  });
});

describe('reconcileMetricName', () => {
  const metrics = [{ key: 'pb', is_default: false }, { key: 'dw_ab', is_default: true }];

  it('keeps a metric the step has, and any name while there is no list', () => {
    expect(reconcileMetricName(metrics, 'pb')).toBe('pb');
    expect(reconcileMetricName([], 'kex')).toBe('kex');
  });

  it('takes the default metric otherwise, and the first one when none is marked', () => {
    expect(reconcileMetricName(metrics, null)).toBe('dw_ab');
    expect(reconcileMetricName(metrics, 'gone')).toBe('dw_ab');
    expect(reconcileMetricName([metrics[0]], null)).toBe('pb');
  });
});

describe('mergeViewSpec', () => {
  let stored = setSection(DEFAULT_VIEW_SPEC, 'structure', { file: 'a.cif', offset: 86, chains: ['B'] });
  stored = setSection(stored, 'metric', { analysis_uuid: 'cest', step: 'STEP1', name: 'kex' });
  stored = setSection(stored, 'color', { palette: 'magma', range: { mode: 'manual', min: 0, max: 5 } });

  it('is the stored view when nothing was chosen', () => {
    expect(mergeViewSpec(stored, DEFAULT_VIEW_SPEC)).toEqual(stored);
  });

  it('puts the chosen fields on top', () => {
    const current = setSection(DEFAULT_VIEW_SPEC, 'color', { reverse: true });
    const merged = mergeViewSpec(stored, setSection(current, 'structure', { file: 'a.cif' }));
    expect(merged).toEqual(setSection(stored, 'color', { reverse: true }));
  });

  it('does not apply the stored offset, chain or step to another structure or analysis', () => {
    let current = setSection(DEFAULT_VIEW_SPEC, 'structure', { file: 'b.cif' });
    current = setSection(current, 'metric', { analysis_uuid: 'cpmg' });
    const merged = mergeViewSpec(stored, current);
    expect(merged.structure).toEqual(current.structure);
    expect(merged.metric).toEqual(current.metric);
    expect(merged.color).toEqual(stored.color);
  });
});
