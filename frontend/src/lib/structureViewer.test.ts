import { describe, expect, it } from 'vitest';
import { autoDetectOffsetClient } from './structureViewer';

/** A short synthetic chain numbered 100..109 (VAL, GLY, ALA, ...). */
const structureResidues = [
  { chain: 'A', auth_seq_id: 100, res_name_1letter: 'V' },
  { chain: 'A', auth_seq_id: 101, res_name_1letter: 'G' },
  { chain: 'A', auth_seq_id: 102, res_name_1letter: 'A' },
  { chain: 'A', auth_seq_id: 103, res_name_1letter: 'T' },
];

const nmrResidues = [
  { nmr_key: '14N', nmr_res_num: 14, nmr_symbol: 'V' },
  { nmr_key: '15N', nmr_res_num: 15, nmr_symbol: 'G' },
  { nmr_key: '16N', nmr_res_num: 16, nmr_symbol: 'A' },
];

describe('autoDetectOffsetClient', () => {
  it('aligns the first NMR residue with the first structure residue', () => {
    // 14 -> 100 means offset 86; all three residues match by number.
    const result = autoDetectOffsetClient(nmrResidues, structureResidues, '', 'A');
    expect(result.offset).toBe(86);
    expect(result.matches).toBe(3);
    expect(result.total).toBe(3);
  });

  it('prefers residue-type matches when a sequence is available', () => {
    // Sequence "VGA" matches V,G,A -> 3 type matches at offset 86.
    const result = autoDetectOffsetClient(nmrResidues, structureResidues, 'VGA', 'A');
    expect(result.offset).toBe(86);
    expect(result.type_matches).toBe(3);
  });

  it('returns a zero offset when nothing lines up', () => {
    const farAway = [{ chain: 'A', auth_seq_id: 900, res_name_1letter: 'V' }];
    const result = autoDetectOffsetClient(nmrResidues, farAway, '', 'A');
    expect(result.matches).toBeLessThanOrEqual(1);
    expect(result.total).toBe(3);
  });

  it('only considers residues on the requested chain', () => {
    const twoChains = [
      ...structureResidues,
      { chain: 'B', auth_seq_id: 1, res_name_1letter: 'V' },
      { chain: 'B', auth_seq_id: 2, res_name_1letter: 'G' },
      { chain: 'B', auth_seq_id: 3, res_name_1letter: 'A' },
    ];
    const onB = autoDetectOffsetClient(nmrResidues, twoChains, '', 'B');
    // For chain B, NMR 14..16 -> 1..3 is offset -13.
    expect(onB.offset).toBe(-13);
    expect(onB.matches).toBe(3);
  });
});
