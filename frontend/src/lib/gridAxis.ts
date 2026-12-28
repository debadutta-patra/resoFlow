/**
 * Names of GRID axes. One axis of a method can become several in the run, one for each
 * residue and set of experimental conditions: "KEX_AB, T->25.0C" and "KEX_AB, T->35.0C".
 */

import type { SearchAxis } from './methodConfig';
import { SpinSystemKey } from './spinSystem';

export interface AxisName {
  param: string;
  /** Spin system, e.g. "14N"; '' for a global parameter. */
  residue: string;
  /** Conditions as ChemEx writes them, e.g. "T->25.0C, [P]->1.000E-03M". */
  conditions: string;
}

/** Full name of an axis of the run overview; the key of its profile, minimum and surfaces. */
export function axisFullName(axis: { param: string; qualifier?: string }): string {
  return axis.qualifier ? `${axis.param}, ${axis.qualifier}` : axis.param;
}

/** "[DW_AB, NUC->14N, T->25.0C]" → DW_AB, 14N and "T->25.0C". */
export function parseAxisName(name: string): AxisName {
  const [param, ...qualifiers] = name.trim().replace(/^\[(.*)\]$/, '$1').split(',').map(s => s.trim());
  const isNuc = (q: string) => /^NUC\s*->/i.test(q);
  return {
    param: param.toUpperCase(),
    residue: (qualifiers.find(isNuc) ?? '').replace(/^NUC\s*->\s*/i, ''),
    conditions: qualifiers.filter(q => q.includes('->') && !isNuc(q)).join(', '),
  };
}

/**
 * The names under which values of these axes go into the parameters file. Conditions are kept
 * only for a parameter that has several sets of them: the bare name applies to all.
 */
export function startingValueNames(names: AxisName[]): AxisName[] {
  const sets = new Map<string, Set<string>>();
  for (const n of names) sets.set(n.param, (sets.get(n.param) ?? new Set()).add(n.conditions));
  return names.map(n => (sets.get(n.param)!.size > 1 ? n : { ...n, conditions: '' }));
}

/** Coordinates of a grid minimum by parameter and residue, with the conditions to write (`startingValueNames`). */
export function startingCoordinates<T>(coords: Record<string, T>): Array<{ name: string; conditions: string; value: T }> {
  const entries = Object.entries(coords);
  const kept = startingValueNames(entries.map(([name]) => parseAxisName(name)));
  return entries.map(([name, value], i) => {
    const { conditions } = parseAxisName(name);
    const bare = name.trim().replace(/^\[(.*)\]$/, '$1');
    const withoutConditions = conditions ? bare.split(',').filter(q => !conditions.split(', ').includes(q.trim())).join(',') : bare;
    return { name: withoutConditions.trim(), conditions: kept[i].conditions, value };
  });
}

/** Decimals ChemEx writes; it also rounds T and B0 before it compares them. */
const CONDITION_FORMATS: Record<string, ((v: number) => string) | undefined> = {
  T: v => v.toFixed(1),
  B0: v => v.toFixed(1),
  '[P]': v => v.toExponential(3),
  '[L]': v => v.toExponential(3),
  D2O: v => v.toFixed(4),
};

function qualifierMap(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of text.toUpperCase().split(',')) {
    const [key, value] = part.split('->').map(s => s.trim());
    if (value === undefined) continue;
    const number = parseFloat(value);
    const format = CONDITION_FORMATS[key];
    out.set(key, format && Number.isFinite(number) ? format(number) : value);
  }
  return out;
}

/** Whether NUC->selector picks the spin system ("14" and "14N" both pick "G14N-HN"). */
function sameSpins(selector: string, name: string): boolean {
  const want = SpinSystemKey.parse(selector);
  const have = SpinSystemKey.parse(name);
  if (want.resNum && !want.matches(have)) return false;
  return /^[A-Z]*\d+$/.test(selector) || want.spins.every(s => have.spins.includes(s));
}

function selects(axis: SearchAxis, ran: { param: string; qualifier?: string }): boolean {
  if (axis.param.toUpperCase() !== ran.param.toUpperCase()) return false;
  const have = qualifierMap(ran.qualifier ?? '');
  return [...qualifierMap(axis.qualifier ?? '')].every(([key, value]) => {
    const other = have.get(key);
    return other !== undefined && (key === 'NUC' ? sameSpins(value, other) : value === other);
  });
}

/** The method axis that applies to an axis of the run: the last one that matches, as in ChemEx. */
export function methodAxisOf(axes: SearchAxis[], ran: { param: string; qualifier?: string }): SearchAxis | undefined {
  return axes.filter(a => selects(a, ran)).at(-1);
}
