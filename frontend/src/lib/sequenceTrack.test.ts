import { describe, expect, it } from 'vitest';
import { buildSequenceTrack, trackRange } from './sequenceTrack';
import type { MappedResidue } from './structureViewer';

function residue(overrides: Partial<MappedResidue>): MappedResidue {
  return {
    nmr_key: '14N',
    nmr_res_num: 14,
    nmr_symbol: 'C',
    chain: 'A',
    struct_res_num: 14,
    struct_ins_code: '',
    struct_res_name: 'CYS',
    nmr_res_name: 'C',
    value: 6.523,
    error: 0.041,
    has_data: true,
    status: 'ok',
    type_match: true,
    scope: 'per_residue',
    probe: 'N',
    struct_auth_res_num: 14,
    struct_label_res_num: null,
    ...overrides,
  };
}

const RESIDUES: MappedResidue[] = [
  residue({ struct_res_num: 14, nmr_key: '14N' }),
  residue({ struct_res_num: 15, nmr_key: '15N', status: 'failed', value: null, has_data: false }),
  residue({ struct_res_num: 17, nmr_key: '17N', status: 'no_data', value: null, has_data: false }),
  residue({
    struct_res_num: 99,
    nmr_key: '99N',
    status: 'missing',
    value: null,
    has_data: false,
    struct_res_name: 'UNK',
  }),
];

describe('trackRange', () => {
  it("prefers the chain's own range so gaps are visible", () => {
    expect(trackRange(RESIDUES, 'A', [14, 20])).toEqual({ min: 14, max: 20 });
  });

  it('falls back to the mapped span, ignoring missing residues', () => {
    // 99 is missing from the structure and must not stretch the track.
    expect(trackRange(RESIDUES, 'A')).toEqual({ min: 14, max: 17 });
  });

  it('returns null when nothing maps to the chain', () => {
    expect(trackRange(RESIDUES, 'B')).toBeNull();
  });
});

describe('buildSequenceTrack', () => {
  it('emits one cell per position, including unassigned ones', () => {
    const cells = buildSequenceTrack(RESIDUES, 'A', { min: 14, max: 18 });

    expect(cells.map(c => c.position)).toEqual([14, 15, 16, 17, 18]);
    // 16 has no residue at all: the structure has it, the assignment does not.
    expect(cells[2]).toMatchObject({ state: 'unassigned', residue: null });
  });

  it('carries the residue status through', () => {
    const cells = buildSequenceTrack(RESIDUES, 'A', { min: 14, max: 18 });
    const byPosition = new Map(cells.map(c => [c.position, c]));

    expect(byPosition.get(14)?.state).toBe('ok');
    expect(byPosition.get(15)?.state).toBe('failed');
    expect(byPosition.get(17)?.state).toBe('no_data');
  });

  it('never places a missing residue on the track', () => {
    const cells = buildSequenceTrack(RESIDUES, 'A', { min: 14, max: 100 });
    expect(cells.some(c => c.residue?.status === 'missing')).toBe(false);
    expect(cells[cells.length - 1].state).toBe('unassigned');
  });

  it('keeps the first probe for a position with several', () => {
    const twoProbes = [
      residue({ struct_res_num: 14, nmr_key: '14N' }),
      residue({ struct_res_num: 14, nmr_key: '14HN', value: -1 }),
    ];
    const cells = buildSequenceTrack(twoProbes, 'A', { min: 14, max: 14 });
    expect(cells).toHaveLength(1);
    expect(cells[0].residue?.nmr_key).toBe('14N');
  });

  it('returns nothing without a range', () => {
    expect(buildSequenceTrack(RESIDUES, 'A', null)).toEqual([]);
  });
});
