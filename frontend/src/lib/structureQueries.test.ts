import { afterEach, describe, expect, it } from 'vitest';
import { PluginContext } from 'molstar/lib/mol-plugin/context.js';
import { DefaultPluginSpec } from 'molstar/lib/mol-plugin/spec.js';
import {
  StructureElement,
  StructureProperties,
  type Structure,
} from 'molstar/lib/mol-model/structure.js';
import type { Expression } from 'molstar/lib/mol-script/language/expression.js';
import {
  polymerQuery,
  probeQuery,
  residuesQuery,
  showModel,
  sidechainQuery,
} from './structureQueries';
import type { MappedResidue } from './structureViewer';
import { HELIX_ATOMS_PER_RESIDUE, helixCif, helixPdb } from '../testing/helixStructure';

let plugin: PluginContext;
afterEach(() => plugin.dispose());

/** Loads a file as the viewer does, without drawing it. */
async function load(text: string, format: 'pdb' | 'mmcif') {
  plugin = new PluginContext(DefaultPluginSpec());
  await plugin.init();
  const data = await plugin.builders.data.rawData({ data: text });
  const trajectory = await plugin.builders.structure.parseTrajectory(data, format);
  await plugin.builders.structure.hierarchy.applyPreset(trajectory, 'default', {
    representationPreset: 'empty',
  });
}

/** The atoms an expression selects, through the same call as the viewer. */
async function select(expression: Expression) {
  const { cell } = plugin.managers.structure.hierarchy.current.structures[0];
  const component = await plugin.builders.structure.tryCreateComponentFromExpression(
    cell, expression, 'test', { label: 'test' }
  );
  const structure: Structure | undefined = component?.cell?.obj?.data;
  const atoms: { chain: string; auth: number; name: string; y: number }[] = [];
  for (const unit of structure?.units ?? []) {
    for (let i = 0; i < unit.elements.length; i++) {
      const at = StructureElement.Location.create(structure, unit, unit.elements[i]);
      atoms.push({
        chain: StructureProperties.chain.auth_asym_id(at),
        auth: StructureProperties.residue.auth_seq_id(at),
        name: StructureProperties.atom.label_atom_id(at),
        y: StructureProperties.atom.y(at),
      });
    }
  }
  return atoms;
}

function residue(chain: string, auth: number, label: number): MappedResidue {
  return {
    nmr_key: `A${label}N`, nmr_res_num: label, nmr_symbol: 'A', chain,
    // Mapped in label numbering, where the two numbers of a residue differ.
    struct_res_num: label, struct_auth_res_num: auth, struct_label_res_num: label,
    struct_ins_code: '', struct_res_name: 'ALA', nmr_res_name: 'A',
    value: 1, error: null, has_data: true, status: 'ok', type_match: true,
    scope: 'per_residue', probe: 'N',
  };
}

const WATER =
  'HETATM  900  O   HOH A 900      30.000  30.000  30.000  1.00  0.00           O  ';

describe('structure queries', () => {
  it('draws the polymer without the water', async () => {
    const pdb = helixPdb({ residues: 6 }).replace('ENDMDL', `${WATER}\nENDMDL`);
    await load(pdb, 'pdb');
    const loaded = plugin.managers.structure.hierarchy.current.structures[0].cell.obj?.data;
    expect(loaded?.elementCount).toBe(6 * HELIX_ATOMS_PER_RESIDUE + 1);

    const atoms = await select(polymerQuery());
    expect(atoms).toHaveLength(6 * HELIX_ATOMS_PER_RESIDUE);
    expect(atoms.some(a => a.auth === 900)).toBe(false);
  });

  it('selects the side chains and the CA they hang on, but no glycine', async () => {
    await load(helixPdb({ residues: 3 }).replaceAll('ALA A   2', 'GLY A   2'), 'pdb');
    const atoms = await select(sidechainQuery());
    expect(atoms.map(a => `${a.auth}${a.name}`)).toEqual(['1CA', '1CB', '3CA', '3CB']);
  });

  it.each([
    ['pdb', helixPdb],
    ['mmcif', helixCif],
  ] as const)('finds residues by chain and author number (%s)', async (format, build) => {
    // Label numbers 1-12 are author numbers 5-16, so 6 and 8 exist in both.
    await load(build({ chains: ['A', 'B'], firstAuth: 5 }), format);
    const wanted = [residue('A', 10, 6), residue('A', 12, 8), residue('B', 11, 7)];

    const probes = await select(probeQuery(wanted));
    expect(probes.map(a => `${a.chain}${a.auth}${a.name}`)).toEqual(['A10N', 'A12N', 'B11N']);

    const all = await select(residuesQuery(wanted));
    expect(all).toHaveLength(3 * HELIX_ATOMS_PER_RESIDUE);
    expect(new Set(all.map(a => `${a.chain}${a.auth}`))).toEqual(new Set(['A10', 'A12', 'B11']));
  });

  it.each([
    ['pdb', helixPdb],
    ['mmcif', helixCif],
  ] as const)('shows the chosen model of an ensemble (%s)', async (format, build) => {
    await load(build({ models: 3 }), format);
    const meanY = async () => {
      const atoms = await select(polymerQuery());
      expect(atoms).toHaveLength(12 * HELIX_ATOMS_PER_RESIDUE);
      return atoms.reduce((sum, a) => sum + a.y, 0) / atoms.length;
    };
    const first = await meanY();
    await showModel(plugin, 2);
    expect((await meanY()) - first).toBeCloseTo(40, 1);
    await showModel(plugin, 0);
    expect((await meanY()) - first).toBeCloseTo(0, 1);
  });
});
