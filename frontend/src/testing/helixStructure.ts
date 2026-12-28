/** Small made-up helices as structure files, for tests that need Mol* to read one. */

interface HelixOptions {
  chains?: string[];
  models?: number;
  residues?: number;
  /** Author number of the first residue. Label numbers always start at 1. */
  firstAuth?: number;
}

/** Radius, angle and height of each atom of an alpha helix. */
const ATOMS: [name: string, radius: number, angle: number, z: number][] = [
  ['N', 1.55, -27.7, -0.87],
  ['CA', 2.29, 0, 0],
  ['C', 1.66, 26.5, 1.09],
  ['O', 2.03, 21.6, 2.28],
  ['CB', 3.29, -17, -0.9],
];

export const HELIX_ATOMS_PER_RESIDUE = ATOMS.length;

function helixAtoms({ chains = ['A'], models = 1, residues = 12, firstAuth = 1 }: HelixOptions) {
  const atoms = [];
  for (let model = 0; model < models; model++) {
    for (const [c, chain] of chains.entries()) {
      for (let r = 0; r < residues; r++) {
        for (const [name, radius, angle, z] of ATOMS) {
          const phi = ((angle + 100 * r) * Math.PI) / 180;
          atoms.push({
            model,
            chain,
            name,
            auth: firstAuth + r,
            label: r + 1,
            // Each model is moved along y, so that a test can tell which one it got.
            x: radius * Math.cos(phi) + 15 * c,
            y: radius * Math.sin(phi) + 20 * model,
            z: z + 1.5 * r,
          });
        }
      }
    }
  }
  return atoms;
}

export function helixPdb(options: HelixOptions = {}): string {
  const lines: string[] = [];
  let model = -1;
  let serial = 0;
  for (const atom of helixAtoms(options)) {
    if (atom.model !== model) {
      if (model >= 0) lines.push('ENDMDL');
      model = atom.model;
      serial = 0;
      lines.push(`MODEL     ${String(model + 1).padStart(4)}`);
    }
    const xyz = [atom.x, atom.y, atom.z].map(v => v.toFixed(3).padStart(8)).join('');
    lines.push(
      `ATOM  ${String(++serial).padStart(5)}  ${atom.name.padEnd(3)} ALA ${atom.chain}` +
        `${String(atom.auth).padStart(4)}    ${xyz}  1.00  0.00           ${atom.name[0]}  `
    );
  }
  return [...lines, 'ENDMDL', 'END', ''].join('\n');
}

export function helixCif(options: HelixOptions = {}): string {
  const columns = [
    'group_PDB', 'id', 'type_symbol', 'label_atom_id', 'label_alt_id', 'label_comp_id',
    'label_asym_id', 'label_entity_id', 'label_seq_id', 'Cartn_x', 'Cartn_y', 'Cartn_z',
    'auth_seq_id', 'auth_comp_id', 'auth_asym_id', 'auth_atom_id', 'pdbx_PDB_model_num',
  ];
  const rows = helixAtoms(options).map((a, i) =>
    [
      'ATOM', i + 1, a.name[0], a.name, '.', 'ALA', a.chain, 1, a.label,
      a.x.toFixed(3), a.y.toFixed(3), a.z.toFixed(3), a.auth, 'ALA', a.chain, a.name, a.model + 1,
    ].join(' ')
  );
  return [
    'data_helix',
    'loop_', '_entity.id', '_entity.type', '1 polymer',
    'loop_', '_entity_poly.entity_id', '_entity_poly.type', "1 'polypeptide(L)'",
    'loop_', ...columns.map(c => `_atom_site.${c}`), ...rows, '',
  ].join('\n');
}
