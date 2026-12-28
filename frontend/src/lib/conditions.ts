/**
 * The conditions in the names of ChemEx parameters ("KEX_AB, T->25.0C, [L]->1.000E-04M").
 * A step with several temperatures or concentrations has the same parameter once per set of
 * them. The static field is no part of a set: it tells the rates of one sample apart.
 * Mirrors `param_canonicalizer.py` of the backend.
 */

/** One set of conditions of a step. */
export interface ConditionSet {
  /** The conditions in which the sets differ, e.g. "25.0 °C"; empty if there is one set only. */
  label: string;
  /** All of its conditions: { T: '25.0' }. */
  values: Record<string, string>;
}

/** How a condition is shown, in the order of a label. */
const CONDITION_TEXT: Record<string, (value: string) => string> = {
  T: v => `${v} °C`,
  '[P]': v => `[P] ${v} M`,
  '[L]': v => `[L] ${v} M`,
  D2O: v => `D₂O ${v}`,
};

const CONDITION = /^(T|\[P\]|\[L\]|D2O)->([-+]?\d+(?:\.\d+)?(?:E[-+]?\d+)?)(?:C|M)?$/;
const FIELD = /^B0->[\d.]+MHZ$/;

interface ParsedName {
  name: string;
  field?: string;
  values: Record<string, string>;
  /** Of the error beside a value ("dw_ab, t->25.0c_err"). */
  isError: boolean;
}

function parseName(key: string): ParsedName {
  const isError = /_err$/i.test(key);
  const [name, ...qualifiers] = key.replace(/_err$/i, '').split(',').map(part => part.trim());
  const parsed: ParsedName = { name, values: {}, isError };
  for (const qualifier of qualifiers.map(q => q.toUpperCase())) {
    const condition = qualifier.match(CONDITION);
    if (condition) parsed.values[condition[1]] = condition[2];
    else if (FIELD.test(qualifier)) parsed.field = qualifier.toLowerCase();
  }
  return parsed;
}

const agrees = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).every(name => b[name] === undefined || b[name] === a[name]);

const isPartOf = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length < Object.keys(b).length && Object.keys(a).every(name => a[name] === b[name]);

const text = (name: string, value: string) => CONDITION_TEXT[name](/E/.test(value) ? String(Number(value)) : value);

/** The sets of conditions among the names of parameters; always at least one. */
export function conditionSets(parameters: Array<Record<string, unknown> | undefined>): ConditionSet[] {
  const names = Object.keys(CONDITION_TEXT);
  const found = new Map<string, Record<string, string>>();
  for (const key of new Set(parameters.flatMap(p => Object.keys(p ?? {})))) {
    const { values } = parseName(key);
    found.set(names.map(n => values[n] ?? '').join('|'), values);
  }
  const all = [...found.values()];
  // A shift can depend on the temperature alone while k_ex also depends on [L]
  const sets = all.filter(values => !all.some(other => isPartOf(values, other)));
  if (sets.length < 2) return [{ label: '', values: sets[0] ?? {} }];

  const varying = names.filter(n => new Set(sets.map(values => values[n])).size > 1);
  const order = (a: Record<string, string>, b: Record<string, string>) =>
    names.map(n => Number(a[n] ?? -Infinity) - Number(b[n] ?? -Infinity)).find(d => d) ?? 0;
  return sets.sort(order).map(values => ({
    label: varying.filter(n => values[n] !== undefined).map(n => text(n, values[n])).join(', '),
    values,
  }));
}

/**
 * The parameters at one set of conditions, named without them: "dw_ab, t->25.0c" becomes
 * "dw_ab", and "r2_a, t->25.0c, b0->600.3mhz" becomes "r2_a, b0->600.3mhz".
 */
export function atConditions<T>(parameters: Record<string, T> | undefined, set: ConditionSet): Record<string, T> {
  const out: Record<string, T> = {};
  const named = Object.entries(parameters ?? {}).map(([key, value]) => ({ key, value, ...parseName(key) }));
  for (const { key, value } of named) if (!key.includes(',')) out[key] = value;
  for (const { value, name, field, values, isError } of named) {
    if (!Object.keys(values).length && !field) continue;
    if (!agrees(values, set.values)) continue;
    const suffix = isError ? '_err' : '';
    if (field) out[`${name}, ${field}${suffix}`] = value;
    // A rate of several fields stands for all of them where only one is shown
    if (!field || set.label) out[`${name}${suffix}`] = value;
  }
  return out;
}
