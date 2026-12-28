/**
 * What the 3D structure view selects: the model, and atoms as Mol* expressions.
 *
 * `core.set.has` takes the set first and the value second. The builder is not typed, so
 * Mol* reports a wrong order only when the query runs: `structureQueries.test.ts` runs them.
 */

import type { PluginContext } from 'molstar/lib/mol-plugin/context.js';
import type { Expression } from 'molstar/lib/mol-script/language/expression.js';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder.js';
import type { MappedResidue } from './structureViewer';


const isPolymer = () => MS.core.rel.eq([MS.ammp('entityType'), 'polymer']);

/**
 * Matches the given residues by author chain and author number, which every file has and
 * the mapping always reports, whichever numbering the user maps in.
 */
function residueTest(residues: MappedResidue[]): Expression {
  const byChain = new Map<string, Set<number>>();
  for (const residue of residues) {
    const numbers = byChain.get(residue.chain) ?? new Set<number>();
    numbers.add(residue.struct_auth_res_num ?? residue.struct_res_num);
    byChain.set(residue.chain, numbers);
  }
  return MS.core.logic.or(
    [...byChain].map(([chain, numbers]) =>
      MS.core.logic.and([
        MS.core.rel.eq([MS.ammp('auth_asym_id'), chain]),
        MS.core.set.has([MS.set(...numbers), MS.ammp('auth_seq_id')]),
      ])
    )
  );
}

/** The polymer: what the viewer draws. */
export function polymerQuery(): Expression {
  return MS.struct.generator.atomGroups({ 'atom-test': isPolymer() });
}

/** Side chains of the polymer, with the CA that joins each to the backbone. Glycine has none. */
export function sidechainQuery(): Expression {
  return MS.struct.generator.atomGroups({
    'atom-test': MS.core.logic.and([
      isPolymer(),
      MS.core.rel.neq([MS.ammp('label_comp_id'), 'GLY']),
      MS.core.logic.not([MS.core.set.has([MS.set('N', 'C', 'O'), MS.ammp('label_atom_id')])]),
    ]),
  });
}

/** All atoms of the given residues. */
export function residuesQuery(residues: MappedResidue[]): Expression {
  return MS.struct.generator.atomGroups({ 'residue-test': residueTest(residues) });
}

/** The probe atom (backbone N) of the given residues. */
export function probeQuery(residues: MappedResidue[]): Expression {
  return MS.struct.generator.atomGroups({
    'residue-test': residueTest(residues),
    'atom-test': MS.core.rel.eq([MS.ammp('label_atom_id'), 'N']),
  });
}

/**
 * Switch to another model of a multi-model file (0-based, file order).
 *
 * The preset loads one model, so the others are not in the structure and no query can
 * find them; the loaded one has to be replaced.
 */
export async function showModel(plugin: PluginContext, modelIndex: number): Promise<void> {
  const cell = plugin.managers.structure.hierarchy.current?.models[0]?.cell;
  if (!cell || (cell.transform.params?.modelIndex ?? 0) === modelIndex) return;
  await plugin.state.data.build().to(cell).update({ modelIndex }).commit();
}
