/**
 * Sequence track: one cell per residue position in the selected chain.
 *
 * The track spans the chain's real numbering range, so it shows what the
 * analysis covers *and* what it does not: a position that exists in the
 * structure but is absent from the NMR assignment is `unassigned`, not blank.
 */

import type { MappedResidue, ResidueStatus } from './structureViewer';

export type TrackState = ResidueStatus | 'unassigned';

export interface TrackCell {
  position: number;
  state: TrackState;
  /** The mapped residue at this position, if the assignment covers it. */
  residue: MappedResidue | null;
}

export interface TrackRange {
  min: number;
  max: number;
}

/**
 * Numbering range to draw.
 *
 * Prefers the chain's own range from the structure file (so gaps are visible),
 * falling back to the span of the mapped residues when that is unknown.
 */
export function trackRange(
  residues: MappedResidue[],
  chain: string,
  chainAuthRange?: number[]
): TrackRange | null {
  if (chainAuthRange && chainAuthRange.length === 2) {
    return { min: chainAuthRange[0], max: chainAuthRange[1] };
  }
  const numbers = residues
    .filter(r => r.chain === chain && r.status !== 'missing')
    .map(r => r.struct_res_num);
  if (numbers.length === 0) return null;
  return { min: Math.min(...numbers), max: Math.max(...numbers) };
}

/**
 * Build the cells. A residue with several probes contributes one cell at its
 * position; the first probe wins, which matches the table's row order.
 */
export function buildSequenceTrack(
  residues: MappedResidue[],
  chain: string,
  range: TrackRange | null
): TrackCell[] {
  if (!range) return [];

  const byPosition = new Map<number, MappedResidue>();
  for (const residue of residues) {
    if (residue.chain !== chain || residue.status === 'missing') continue;
    if (!byPosition.has(residue.struct_res_num)) {
      byPosition.set(residue.struct_res_num, residue);
    }
  }

  const cells: TrackCell[] = [];
  for (let position = range.min; position <= range.max; position++) {
    const residue = byPosition.get(position) ?? null;
    cells.push({
      position,
      state: residue ? residue.status : 'unassigned',
      residue,
    });
  }
  return cells;
}
