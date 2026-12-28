/**
 * What the results tabs of the ChemEx pages read from a finished run: the chosen step,
 * its kinetics, the order of its residues, and the shifts and residuals of one residue.
 */

import { atConditions, conditionSets, type ConditionSet } from './conditions';
import { deduplicateSpinKeys } from './spinSystem';
import { formatUncertainty } from './uncertaintyFormatter';

/* eslint-disable @typescript-eslint/no-explicit-any -- results come from the engine's files as they are */

export interface ResidueResult {
  residue?: string;
  raw_key?: string;
  display_name?: string;
  is_unrecognized?: boolean;
  chi2?: number;
  chi2_red?: number;
  ndata?: number;
  nvarys?: number;
  dof_convention?: string;
  r2_a?: any;
  r2_b?: any;
  r1_a?: any;
  cs_a?: any;
  cs_b?: any;
  dw_ab?: any;
  parameters?: Record<string, any>;
  experiments?: Array<{
    b1_label: string;
    exp_points?: { x: number[]; y: number[]; y_err?: number[] };
    calc_points?: { x: number[]; y: number[] };
    masked_points?: { x: number[]; y: number[] };
    fit_curve?: { x: number[]; y: number[]; y_err?: number[] };
  }>;
  fit_curve?: { x: number[]; y: number[]; y_err?: number[] };
  exp_points?: { x: number[]; y: number[]; y_err?: number[] };
}

export interface StepResult {
  name: string;
  status: 'complete' | 'partial' | 'missing';
  parameters?: any;
  data?: Record<string, any>;
  statistics?: {
    ndata?: number;
    nvarys?: number;
    chisqr?: number;
    chi2?: number;
    redchi?: number;
    chi2_red?: number;
    pvalue?: number;
    ks_pvalue?: number;
    aic?: number;
    bic?: number;
    extra?: Record<string, any>;
  };
  grid?: any;
  statistical_analyses?: any;
  plots?: string[];
  residues?: Record<string, ResidueResult>;
  globals?: Record<string, any>;
  kab?: any;
  kba?: any;
  pa?: any;
  tau_b?: any;
  has_statistics?: boolean;
  has_grid?: boolean;
}

/** What ChemEx recorded about the run in `run_info/run.toml`. */
export interface RunProvenanceRecord {
  created_at_utc?: string | null;
  chemex_version?: string | null;
  arguments?: string[];
  /** Seed of each random step, by step and method, such as `STEP1 MC`. */
  root_seeds?: Record<string, string>;
}

export interface ChemexResults {
  global: {
    pb?: number;
    pb_err?: number;
    kex_ab?: number;
    kex_ab_err?: number;
    chi2?: number;
    chi2_red?: number;
    chisqr?: number;
    redchi?: number;
    ndata?: number;
    nvarys?: number;
    [key: string]: any;
  };
  /** Values of the whole fit in runs that write them outside `global`. */
  globals?: Record<string, any>;
  statistics?: Record<string, any>;
  uncertainty_statistics?: any;
  residues: Record<string, ResidueResult>;
  steps?: Record<string, StepResult>;
  step_order?: string[];
  is_multi_step?: boolean;
  primary_step?: string;
  state?: string;
  is_provisional?: boolean;
  can_continue_fit?: boolean;
  continue_explanation?: string;
  restart_file_path?: string;
  provenance?: RunProvenanceRecord | null;
  outcome?: any;
  warnings?: Array<{ code: string; message: string; path?: string }>;
  fit_mode: string;
  residue_mapping?: Record<string, string>;
}

/** Fit quality of the last step and the number of fitted residues; null while there is no fit. */
export function resultsSummary(results: ChemexResults | null): { redchi?: number; residueCount: number } | null {
  if (!results) return null;
  const { residues, statistics } = selectStep(results, '');
  const residueCount = Object.keys(residues).length;
  return residueCount ? { redchi: statistics.redchi ?? statistics.chi2_red ?? undefined, residueCount } : null;
}

/** The chosen step (the last one when none is chosen), with the values of the whole fit as fallback. */
export function selectStep(results: ChemexResults, selectedStep: string) {
  const stepData = (selectedStep && results.steps)
    ? results.steps[selectedStep]
    : (results.step_order && results.steps ? results.steps[results.step_order[results.step_order.length - 1]] : null);

  const globals = stepData?.globals || results.globals || results.global || {};
  const statistics: any = stepData?.statistics || results.statistics || {
    chisqr: results.global?.chi2 ?? results.global?.chisqr,
    redchi: results.global?.chi2_red ?? results.global?.redchi,
    ndata: results.global?.ndata,
    nvarys: results.global?.nvarys,
    aic: results.global?.aic,
  };
  const residues = stepData?.residues || results.residues || {};
  return {
    stepData,
    isMissing: stepData?.status === 'missing',
    isPartial: stepData?.status === 'partial',
    /** Monte Carlo, bootstrap or MCMC results belong to the step. */
    hasStatistics: !!(stepData?.has_statistics || stepData?.statistical_analyses || results.uncertainty_statistics),
    globals,
    statistics,
    residues,
  };
}

export type SelectedStep = ReturnType<typeof selectStep>;

export interface FittedValue {
  value?: number;
  stderr?: number;
}

/** A parameter, whether the engine's files give it as a number or with its error. */
function fittedValue(source: any, key: string): FittedValue | undefined {
  for (const name of [key, key.toUpperCase()]) {
    const own = source?.[name];
    if (typeof own === 'number') return { value: own, stderr: source[`${name}_err`] ?? undefined };
    if (typeof own?.value === 'number') return { value: own.value, stderr: own.stderr ?? own.error ?? undefined };
  }
  return undefined;
}

/** A fitted value of one residue with its error. */
export function residueValue(residue: ResidueResult | undefined, key: string): FittedValue {
  return fittedValue(residue, key) ?? fittedValue(residue?.parameters, key) ?? {};
}

/** The sets of conditions (temperatures, concentrations) of a step; one without a label for most fits. */
export function stepConditions({ globals, residues }: Pick<SelectedStep, 'globals' | 'residues'>): ConditionSet[] {
  return conditionSets([globals, ...Object.values(residues).map(r => r.parameters)]);
}

/** A residue with its values at one set of conditions, by their names without conditions. */
export function residueAt(residue: ResidueResult | undefined, set: ConditionSet): ResidueResult | undefined {
  return residue?.parameters ? { ...residue, parameters: atConditions(residue.parameters, set) } : residue;
}

export function residuesAt(residues: Record<string, ResidueResult>, set: ConditionSet): Record<string, ResidueResult> {
  return Object.fromEntries(Object.entries(residues).map(([key, residue]) => [key, residueAt(residue, set)!]));
}

/**
 * Exchange kinetics of the chosen step, ready to show, for each set of conditions.
 * Residues fitted on their own have their own kinetics.
 */
export function stepKinetics(results: ChemexResults, selectedStep: string, residue?: string) {
  const step = selectStep(results, selectedStep);
  const own = residue ? step.residues[residue] : undefined;
  return stepConditions(step).map(set => ({
    conditions: set.label,
    ...kineticsOf(atConditions(step.globals, set), atConditions(results.global, set), residueAt(own, set)),
  }));
}

function kineticsOf(globals: Record<string, any>, fallback: Record<string, any>, own: ResidueResult | undefined) {
  const valueOf = (key: string) => fittedValue(globals, key) ?? fittedValue(fallback, key) ?? residueValue(own, key);

  const kex = valueOf('kex_ab');
  const pb = valueOf('pb');
  const kab = valueOf('kab');
  const kba = valueOf('kba');
  const tauB = valueOf('tau_b');
  return {
    kex: formatUncertainty(kex.value, kex.stderr, { unit: 's⁻¹' }),
    pb: formatUncertainty(pb.value, pb.stderr, { isPercent: true }),
    kab: formatUncertainty(kab.value, kab.stderr, { unit: 's⁻¹' }),
    kba: formatUncertainty(kba.value, kba.stderr, { unit: 's⁻¹' }),
    tauB: formatUncertainty(tauB.value, tauB.stderr, { unit: 'ms', isDerived: true }),
  };
}

/** R₂ of state A or B; one value stands for all fields, see `fieldRates`. */
export function residueR2(residue: ResidueResult | undefined, state: 'a' | 'b' = 'a'): FittedValue {
  for (const key of [`r2_${state}`, `r2a_${state}`, ...(state === 'a' ? ['r2'] : [])]) {
    const found = residueValue(residue, key);
    if (found.value != null) return found;
  }
  const perField = residue?.[`r2_${state}`];
  return (perField && typeof perField === 'object' && fittedValue({ first: Object.values(perField)[0] }, 'first')) || {};
}

export interface FieldRate extends FittedValue {
  /** Static field in whole MHz. */
  field: number;
}

/** R₂ of state A at every static field, for fits in which each field has its own. */
export function fieldRates(residue: ResidueResult | undefined): FieldRate[] {
  const parameters = residue?.parameters ?? {};
  const rates = new Map<number, FieldRate>();
  for (const key of Object.keys(parameters)) {
    const mhz = key.match(/^r2_a\s*,\s*b0->([\d.]+)\s*mhz$/i)?.[1];
    const found = mhz && fittedValue(parameters, key);
    if (found) rates.set(Math.round(Number(mhz)), { field: Math.round(Number(mhz)), ...found });
  }
  return Array.from(rates.values()).sort((a, b) => a.field - b.field);
}

/** The static fields with an R₂ of their own in any of the residues. */
export function rateFields(residues: Record<string, ResidueResult>): number[] {
  return Array.from(new Set(Object.values(residues).flatMap(r => fieldRates(r).map(rate => rate.field)))).sort((a, b) => a - b);
}

export type ResidueSortColumn = 'res' | 'conditions' | 'csA' | 'csB' | 'dw' | 'redchi' | 'r2' | `r2:${number}`;

export interface ResidueOrder {
  query: string;
  column: ResidueSortColumn;
  direction: 'asc' | 'desc';
}

function sortValue(residue: ResidueResult | undefined, column: ResidueSortColumn): number {
  if (column === 'dw') return Math.abs(residueValue(residue, 'dw_ab').value ?? 0);
  if (column === 'redchi') return residueValue(residue, 'chi2_red').value ?? 0;
  if (column === 'r2') return residueR2(residue).value ?? 0;
  if (column === 'csA') return residueShifts(residue, null, null).csA ?? 0;
  if (column === 'csB') return residueShifts(residue, null, null).csB ?? 0;
  return fieldRates(residue).find(r => `r2:${r.field}` === column)?.value ?? 0;
}

/** Residues of a step that match the search, in the order of the table. */
export function orderedResidues(
  residues: Record<string, ResidueResult>,
  { query, column, direction }: ResidueOrder,
  labelOf: (residue: string) => string,
): string[] {
  let keys = deduplicateSpinKeys(Object.keys(residues));
  if (query.trim()) {
    const q = query.toLowerCase().trim();
    keys = keys.filter(k => labelOf(k).toLowerCase().includes(q) || k.toLowerCase().includes(q));
  }
  const valueOf = (key: string) =>
    column === 'res' ? parseInt(key.replace(/\D/g, ''), 10) || 0 : sortValue(residues[key], column);
  const sign = direction === 'asc' ? 1 : -1;
  return keys.sort((a, b) => sign * (valueOf(a) - valueOf(b)));
}

type PickedShifts = { cs_a?: number | null } | null | undefined;

/** Shifts of the states of one residue. Without a fitted CS_A, the pick and then the starting value stand in. */
export function residueShifts(residue: ResidueResult | undefined, pick: PickedShifts, startCsA: number | null | undefined) {
  const params = residue?.parameters || {};
  const csA = residueValue(residue, 'cs_a').value ?? pick?.cs_a ?? startCsA ?? null;
  const dw = residueValue(residue, 'dw_ab').value;
  let csB = residueValue(residue, 'cs_b').value;
  if (csB == null && csA != null && dw != null) csB = csA + dw;

  const dwAC = params.dw_ac?.value ?? params.DW_AC?.value;
  let csC = params.cs_c?.value ?? params.CS_C?.value;
  if (csC == null && csA != null && dwAC != null) csC = csA + dwAC;

  return { csA, csB, csC, dw };
}

export interface Trace {
  x?: number[];
  y?: number[];
  y_err?: number[];
}

/** Normalised residual of every measured point against the nearest point of the fitted curve. */
export function nearestResiduals(measured: Trace, fitted: Trace): Array<{ x: number; residual: number }> {
  const fitX = fitted.x || [];
  const fitY = fitted.y || [];
  const out: Array<{ x: number; residual: number }> = [];
  if (!fitX.length) return out;

  (measured.x || []).forEach((x, i) => {
    let closest = 0;
    let minDiff = Math.abs(fitX[0] - x);
    for (let j = 1; j < fitX.length; j++) {
      const diff = Math.abs(fitX[j] - x);
      if (diff < minDiff) {
        minDiff = diff;
        closest = j;
      }
    }
    const y = measured.y?.[i];
    const yFit = fitY[closest];
    if (y == null || yFit == null) return;
    const err = measured.y_err && measured.y_err[i] > 0 ? measured.y_err[i] : 1.0;
    out.push({ x, residual: (y - yFit) / err });
  });
  return out;
}

/** One range of a CEST offset axis for a profile and its residuals; ppm grow to the left. */
export function offsetRange(traces: Trace[]): [number, number] | undefined {
  const xs = traces.flatMap(t => t.x ?? []).filter(Number.isFinite);
  if (xs.length === 0) return undefined;
  const [min, max] = [Math.min(...xs), Math.max(...xs)];
  const pad = (max - min || 1) * 0.02;
  return [max + pad, min - pad];
}

/** A symmetric residual axis that keeps ±3.5 σ in view and loses no outlier. */
export function residualRange(residuals: Array<{ residual: number }>): [number, number] {
  const limit = Math.max(3.5, ...residuals.map(r => Math.abs(r.residual) * 1.1).filter(Number.isFinite));
  return [-limit, limit];
}
