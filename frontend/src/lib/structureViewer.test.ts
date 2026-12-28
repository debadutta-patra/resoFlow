import { describe, expect, it } from 'vitest';
import {
  formatRangeBound,
  buildBarSeries,
  isPolymerComponentData,
  normalizeMagnitude,
  normalizeValue,
  PALETTE_OPTIONS,
  resolveColorRange,
  resolveColorSpec,
  resolveMagnitudeRange,
  tubeWidth,
  resolvePalette,
  resolveTransform,
  residuesAboveThreshold,
  statusColor,
  STATUS_LABELS,
  typeMismatches,
  type MappedResidue,
  type ViewerSettings,
} from './structureViewer';
import { DEFAULT_VIEWER_SETTINGS } from './structureViewer';


function residue(overrides: Partial<MappedResidue>): MappedResidue {
  return {
    nmr_key: '14N',
    nmr_res_num: 14,
    nmr_symbol: 'G',
    chain: 'A',
    struct_res_num: 17,
    struct_ins_code: '',
    struct_res_name: 'GLY',
    nmr_res_name: 'G',
    value: null,
    error: null,
    has_data: false,
    status: 'no_data',
    type_match: true,
    scope: 'per_residue',
    probe: 'N',
    struct_auth_res_num: 17,
    struct_label_res_num: null,
    ...overrides,
  };
}

function withValues(values: number[]): MappedResidue[] {
  return values.map((value, i) =>
    residue({
      nmr_key: `${14 + i}N`,
      struct_res_num: 17 + i,
      value,
      has_data: true,
      status: 'ok',
    })
  );
}

function settings(overrides: Partial<ViewerSettings> = {}): ViewerSettings {
  return { ...DEFAULT_VIEWER_SETTINGS, ...overrides };
}

describe('resolveColorRange', () => {
  it('keeps negative Δω and centres a signed scale on zero', () => {
    // Regression: the old readout reported "Min: 4.23" because values were
    // folded to |value| before the range was computed.
    const residues = withValues([4.23, -4.232, 1.5]);
    const range = resolveColorRange(residues, {
      scale: 'linear',
      transform: 'signed',
      range_mode: 'auto',
      manual_min: null,
      manual_max: null,
    });

    expect(range.min).toBeCloseTo(-4.232, 6);
    expect(range.max).toBeCloseTo(4.232, 6);
    expect(range.diverging).toBe(true);
    expect(range.useAbs).toBe(false);
  });

  it('folds to magnitudes for the abs transform', () => {
    const residues = withValues([4.23, -4.232, 1.5]);
    const range = resolveColorRange(residues, {
      scale: 'linear',
      transform: 'abs',
      range_mode: 'auto',
      manual_min: null,
      manual_max: null,
    });

    expect(range.min).toBeCloseTo(1.5, 6);
    expect(range.max).toBeCloseTo(4.232, 6);
    expect(range.diverging).toBe(false);
    expect(range.useAbs).toBe(true);
  });

  it('stretches manual bounds symmetrically for a signed metric', () => {
    const range = resolveColorRange(withValues([1, 2]), {
      scale: 'linear',
      transform: 'signed',
      range_mode: 'manual',
      manual_min: 0,
      manual_max: 3,
    });

    expect(range.min).toBe(-3);
    expect(range.max).toBe(3);
    expect(range.diverging).toBe(true);
  });

  it('honours a manual maximum on its own', () => {
    // Typing only a maximum used to fall back to auto without saying so.
    const range = resolveColorRange(withValues([1, 2, 3]), {
      scale: 'linear',
      transform: 'abs',
      range_mode: 'manual',
      manual_min: null,
      manual_max: 10,
    });

    expect(range.min).toBe(1);
    expect(range.max).toBe(10);
  });

  it('stretches a single-sided manual bound symmetrically when signed', () => {
    const range = resolveColorRange(withValues([1, 2, 3]), {
      scale: 'linear',
      transform: 'signed',
      range_mode: 'manual',
      manual_min: null,
      manual_max: 5,
    });

    expect(range.min).toBe(-5);
    expect(range.max).toBe(5);
  });

  it('uses the log of the magnitude and never diverges on a log scale', () => {
    const range = resolveColorRange(withValues([10, 100]), {
      scale: 'log',
      transform: 'signed',
      range_mode: 'auto',
      manual_min: null,
      manual_max: null,
    });

    expect(range.min).toBeCloseTo(1, 6);
    expect(range.max).toBeCloseTo(2, 6);
    expect(range.diverging).toBe(false);
    expect(range.useAbs).toBe(true);
  });

  it('takes the logarithm of the manual bounds only', () => {
    const range = (manual_min: number | null, manual_max: number | null) => {
      const { min, max } = resolveColorRange(withValues([1, 10, 100]), {
        scale: 'log',
        transform: 'abs',
        range_mode: 'manual',
        manual_min,
        manual_max,
      });
      return [min, max];
    };

    // The automatic bound already is a logarithm.
    expect(range(null, 1000)).toEqual([0, 3]);
    expect(range(0.1, null)).toEqual([-1, 2]);
    expect(range(0.1, 1000)).toEqual([-1, 3]);
    // Zero has no logarithm.
    expect(range(0, 1000)).toEqual([0, 3]);
  });

  it('writes the ends of a range in the unit of the metric', () => {
    expect(formatRangeBound(-4.232, false)).toBe('-4.23');
    expect(formatRangeBound(2, true)).toBe('100');
    expect(formatRangeBound(Math.log10(0.0035), true)).toBe('0.0035');
  });

  it('falls back to a unit range when nothing has data', () => {
    const signed = resolveColorRange([residue({})], {
      scale: 'linear',
      transform: 'signed',
      range_mode: 'auto',
      manual_min: null,
      manual_max: null,
    });
    expect(signed).toEqual({ min: -1, max: 1, diverging: true, useAbs: false, log: false });

    const abs = resolveColorRange([], {
      scale: 'linear',
      transform: 'abs',
      range_mode: 'auto',
      manual_min: null,
      manual_max: null,
    });
    expect(abs).toEqual({ min: 0, max: 1, diverging: false, useAbs: true, log: false });
  });
});

describe('resolveTransform', () => {
  const cest = { signed: true, sign_defined: true };
  const cpmg = { signed: true, sign_defined: false };
  const rate = { signed: false, sign_defined: false };

  it('starts CEST Δω as signed and CPMG Δω as |abs|', () => {
    expect(resolveTransform(settings(), cest)).toBe('signed');
    expect(resolveTransform(settings(), cpmg)).toBe('abs');
    expect(resolveTransform(settings(), rate)).toBe('abs');
    expect(resolveTransform(settings(), null)).toBe('abs');
  });

  it('honours an explicit choice over the metric default', () => {
    expect(resolveTransform(settings({ transform: 'abs' }), cest)).toBe('abs');
    expect(resolveTransform(settings({ transform: 'signed' }), cpmg)).toBe('signed');
  });
});

describe('resolvePalette', () => {
  it('always honours the chosen palette, sequential or not', () => {
    // Regression: any sequential palette used to be silently replaced by
    // blue-white-red on a signed metric, so five of seven palettes did nothing.
    expect(resolvePalette('viridis')).toEqual({ name: 'viridis', diverging: false });
    expect(resolvePalette('plasma')).toEqual({ name: 'plasma', diverging: false });
    expect(resolvePalette('blue_white_red')).toEqual({
      name: 'blue_white_red',
      diverging: true,
    });
  });

  it('reports whether a palette has a neutral midpoint', () => {
    expect(resolvePalette('red_white_blue').diverging).toBe(true);
    expect(resolvePalette('cividis').diverging).toBe(false);
  });

  it('falls back to viridis for an unknown palette name', () => {
    expect(resolvePalette('nope').name).toBe('viridis');
  });
});

describe('resolveColorSpec', () => {
  it('puts zero at the midpoint of a diverging scale', () => {
    const spec = resolveColorSpec(
      withValues([4.23, -4.232]),
      settings({ transform: 'signed', palette: 'blue_white_red' })
    );

    expect(spec.diverging).toBe(true);
    expect(spec.colorFor(0)).toBe('#ffffff');
    // Opposite signs get opposite ends of the ramp — a negative Δω must never
    // look like a positive one.
    expect(spec.colorFor(-4.232)).toBe('#374eb8');
    expect(spec.colorFor(4.232)).toBe('#df3b3b');
  });

  it('uses the sequential ramp for the same values under |abs|', () => {
    const spec = resolveColorSpec(withValues([4.23, -4.232]), settings({ transform: 'abs' }));

    expect(spec.diverging).toBe(false);
    expect(spec.palette).toBe('viridis');
    // -4.232 and 4.232 have the same magnitude, so they must share a colour.
    expect(spec.colorFor(-4.232)).toBe(spec.colorFor(4.232));
  });

  it('keeps the chosen sequential palette on a signed range', () => {
    const spec = resolveColorSpec(
      withValues([4.23, -4.232]),
      settings({ transform: 'signed', palette: 'plasma' })
    );

    // A signed range stays symmetric, but the palette is the user's choice.
    expect(spec.range.diverging).toBe(true);
    expect(spec.range.min).toBeCloseTo(-4.232, 6);
    expect(spec.palette).toBe('plasma');
    expect(spec.diverging).toBe(false);
    // Opposite signs still land on opposite ends of the ramp.
    expect(spec.colorFor(-4.232)).not.toBe(spec.colorFor(4.232));
  });
});

describe('buildBarSeries', () => {
  it('keeps the sign of Δω instead of plotting the maximum magnitude', () => {
    const bars = buildBarSeries(withValues([4.23, -4.232, 1.5]));

    expect(bars.map(b => b.value)).toEqual([4.23, -4.232, 1.5]);
    // The headline regression: the old chart reported 4.232 for every bar.
    expect(bars.some(b => (b.value ?? 0) < 0)).toBe(true);
  });

  it('does not merge residues that share a number on different chains', () => {
    const residues = [
      residue({ chain: 'A', struct_res_num: 17, value: 1.0, has_data: true }),
      residue({ chain: 'B', struct_res_num: 17, value: -2.0, has_data: true }),
    ];
    const bars = buildBarSeries(residues);

    expect(bars).toHaveLength(2);
    expect(bars.map(b => b.label)).toEqual(['A 17', 'B 17']);
    expect(bars.map(b => b.value)).toEqual([1.0, -2.0]);
  });

  it('picks the largest-magnitude probe but keeps its sign and its error', () => {
    const residues = [
      residue({ nmr_key: '14N', struct_res_num: 17, value: 1.0, error: 0.05, has_data: true, status: 'ok' }),
      residue({ nmr_key: '14HN', struct_res_num: 17, value: -3.5, error: 0.2, has_data: true, status: 'ok' }),
    ];
    const bars = buildBarSeries(residues);

    expect(bars).toHaveLength(1);
    expect(bars[0].value).toBe(-3.5);
    expect(bars[0].residue.nmr_key).toBe('14HN');
    // The bar's error must belong to the same probe as its value.
    expect(bars[0].residue.error).toBe(0.2);
  });

  it('emits a bar with no value for a residue without data', () => {
    const bars = buildBarSeries([residue({ struct_res_num: 17 })]);
    expect(bars[0].value).toBeNull();
  });
});

describe('residue status helpers', () => {
  it('gives every non-ok state its own colour', () => {
    expect(statusColor('failed')).not.toBe(statusColor('no_data'));
    expect(statusColor('missing')).not.toBe(statusColor('no_data'));
    expect(statusColor('failed')).not.toBe(statusColor('missing'));
  });

  it('labels the four states for the legend and the table', () => {
    expect(STATUS_LABELS.ok).toBe('Fitted');
    expect(STATUS_LABELS.failed).toBe('Fit failed');
    expect(STATUS_LABELS.no_data).toBe('No data');
    expect(STATUS_LABELS.missing).toBe('Missing from structure');
  });

  it('never colours a non-ok residue from the metric palette', () => {
    const bars = buildBarSeries([
      residue({ struct_res_num: 17, status: 'failed' }),
      residue({ struct_res_num: 18, status: 'missing', struct_res_name: 'UNK' }),
    ]);
    // buildBarSeries keeps the status, and the chart colours by it.
    expect(bars.map(b => b.residue.status)).toEqual(['failed', 'missing']);
    for (const bar of bars) {
      expect(statusColor(bar.residue.status)).toBeTruthy();
    }
  });
});

describe('isPolymerComponentData', () => {
  it('accepts components that carry polymer residues', () => {
    expect(isPolymerComponentData({ polymerResidueCount: 120 })).toBe(true);
  });

  it('rejects lone ions and waters, which would render as phantom spheres', () => {
    expect(isPolymerComponentData({ polymerResidueCount: 0 })).toBe(false);
    expect(isPolymerComponentData(undefined)).toBe(false);
    expect(isPolymerComponentData({})).toBe(false);
  });
});

describe('typeMismatches', () => {
  it('flags mapped residues whose chemistry differs after the offset', () => {
    const residues = [
      residue({ nmr_key: '1N', status: 'ok', type_match: true }),
      residue({ nmr_key: '2N', status: 'ok', type_match: false, nmr_res_name: 'G', struct_res_name: 'SER' }),
      // A residue missing from the structure has nothing to compare against.
      residue({ nmr_key: '3N', status: 'missing', type_match: false }),
      // Without a project sequence there is no expected type.
      residue({ nmr_key: '4N', status: 'ok', type_match: false, nmr_res_name: null }),
    ];

    const mismatched = typeMismatches(residues);
    expect(mismatched.map(r => r.nmr_key)).toEqual(['2N']);
  });
});

describe('palette options and direction', () => {
  it('offers both sequential and diverging palettes', () => {
    const diverging = PALETTE_OPTIONS.filter(p => p.diverging);
    expect(diverging.map(p => p.value)).toEqual(['blue_white_red', 'red_white_blue']);
    expect(PALETTE_OPTIONS.length).toBeGreaterThan(diverging.length);
  });

  it('reverses a sequential scale end to end', () => {
    const residues = withValues([1, 2, 3, 4]);
    const forward = resolveColorSpec(residues, settings({ transform: 'abs' }));
    const backward = resolveColorSpec(residues, settings({ transform: 'abs', reverse: true }));

    expect(backward.colorFor(1)).toBe(forward.colorFor(4));
    expect(backward.colorFor(4)).toBe(forward.colorFor(1));
  });

  it('swaps the diverging ends without moving the midpoint', () => {
    const residues = withValues([4.2, -4.2]);
    const forward = resolveColorSpec(residues, settings({ transform: 'signed' }));
    const backward = resolveColorSpec(residues, settings({ transform: 'signed', reverse: true }));

    expect(backward.colorFor(-4.2)).toBe(forward.colorFor(4.2));
    expect(backward.colorFor(0)).toBe(forward.colorFor(0));
  });
});

describe('magnitude helpers', () => {
  it('computes the width range from absolute values', () => {
    expect(resolveMagnitudeRange(withValues([4.2, -4.2, 1.1]))).toEqual({
      min: 1.1,
      max: 4.2,
    });
  });

  it('normalises magnitudes, clamping to [0, 1]', () => {
    const range = { min: 0, max: 4 };
    expect(normalizeMagnitude(-2, 'linear', range)).toBeCloseTo(0.5, 6);
    expect(normalizeMagnitude(9, 'linear', range)).toBe(1);
  });
});

describe('normalizeValue', () => {
  it('clamps signed values into the resolved range', () => {
    const range = { min: -4, max: 4, diverging: true, useAbs: false, log: false };
    expect(normalizeValue(-4, range)).toBe(0);
    expect(normalizeValue(4, range)).toBe(1);
    expect(normalizeValue(0, range)).toBeCloseTo(0.5, 6);
    expect(normalizeValue(-9, range)).toBe(0);
  });

  it('places values by the log of their magnitude on a log scale', () => {
    // The range is in log10 units, so the value has to be too: comparing the
    // raw value drew everything above the first decade in the last colour.
    const spec = resolveColorSpec(
      withValues([1, -10, 100]),
      settings({ scale: 'log', transform: 'signed' })
    );
    expect(spec.normalized(1)).toBeCloseTo(0, 6);
    expect(spec.normalized(-10)).toBeCloseTo(0.5, 6);
    expect(spec.normalized(100)).toBeCloseTo(1, 6);
    expect(spec.normalized(0)).toBe(0);
  });
});

describe('residuesAboveThreshold', () => {
  const residues = [
    ...withValues([6.52, -4.23, 1.5]),
    residue({ nmr_key: '30N', struct_res_num: 30, status: 'failed' }),
  ];

  it('compares a signed metric on magnitude, both directions', () => {
    const above = residuesAboveThreshold(residues, 4, true).map(r => r.nmr_key);
    // 6.52 and -4.23 pass; 1.5 does not.
    expect(above).toEqual(['14N', '15N']);
  });

  it('compares an unsigned metric directly', () => {
    const above = residuesAboveThreshold(residues, 4, false).map(r => r.nmr_key);
    expect(above).toEqual(['14N']);
  });

  it('highlights nothing without a threshold, and never a residue without a value', () => {
    expect(residuesAboveThreshold(residues, null, true)).toEqual([]);
    expect(residuesAboveThreshold(residues, -1, true).some(r => r.status !== 'ok')).toBe(false);
  });
});

describe('tubeWidth', () => {
  const widest = tubeWidth(1, 0, 'thin_grey');

  it('draws residues without data as a thin trace by default', () => {
    expect(tubeWidth(null, 0, 'thin_grey')).toBeLessThan(tubeWidth(0, 0, 'thin_grey') / 5);
  });

  it('draws nothing thinner than the minimum, with or without data', () => {
    expect(tubeWidth(null, 0.5, 'thin_grey')).toBeCloseTo(widest / 2);
    expect(tubeWidth(0, 0.5, 'thin_grey')).toBeCloseTo(widest / 2);
  });

  it('still separates low from high values and keeps the thickest part', () => {
    expect(tubeWidth(0.2, 0.5, 'thin_grey')).toBeGreaterThan(tubeWidth(0.1, 0.5, 'thin_grey'));
    expect(tubeWidth(1, 0.5, 'thin_grey')).toBeCloseTo(widest);
  });

  it('does not make data thinner for a small minimum', () => {
    expect(tubeWidth(0, 0.05, 'thin_grey')).toBe(tubeWidth(0, 0, 'thin_grey'));
  });

  it('keeps hidden residues hidden', () => {
    expect(tubeWidth(null, 0.5, 'hidden')).toBe(tubeWidth(null, 0, 'hidden'));
  });
});
