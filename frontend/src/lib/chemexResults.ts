/**
 * What the results tabs of the ChemEx pages read from a finished run: the chosen step,
 * its kinetics, the order of its residues, and the shifts and residuals of one residue.
 */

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
  provenance?: any;
  outcome?: any;
  warnings?: Array<{ code: string; message: string; path?: string }>;
  fit_mode: string;
  residue_mapping?: Record<string, string>;
}

/** The chosen step (the last one when none is chosen), with the values of the whole fit as fallback. */
export function selectStep(results: ChemexResults, selectedStep: string) {
  const stepData = (selectedStep && results.steps)
    ? results.steps[selectedStep]
    : (results.step_order && results.steps ? results.steps[results.step_order[results.step_order.length - 1]] : null);

  const globals = stepData?.globals || results.global || {};
  const statistics: any = stepData?.statistics || {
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
    hasStatistics: !!(stepData?.has_statistics || stepData?.statistical_analyses),
    globals,
    statistics,
    residues,
  };
}

export type SelectedStep = ReturnType<typeof selectStep>;

/** Exchange kinetics of the chosen step, ready to show. */
export function stepKinetics(results: ChemexResults, selectedStep: string) {
  const { globals } = selectStep(results, selectedStep);

  /** The step's own value, or the value of the whole fit for runs without steps. */
  const globalParam = (key: string) => {
    const own = globals[key] || globals[key.toUpperCase()] || globals[key.toLowerCase()];
    if (own && typeof own === 'object' && 'value' in own) return { value: own.value, stderr: own.stderr };
    return {
      value: typeof own === 'number' ? own : results.global?.[key],
      stderr: results.global?.[`${key}_err`],
    };
  };

  const kex = globalParam('kex_ab');
  const pb = globalParam('pb');
  const kab = globalParam('kab');
  const kba = globalParam('kba');
  const tauB = globalParam('tau_b');
  return {
    kex: formatUncertainty(kex.value, kex.stderr, { unit: 's⁻¹' }),
    pb: formatUncertainty(pb.value, pb.stderr, { isPercent: true }),
    kab: formatUncertainty(kab.value, kab.stderr, { unit: 's⁻¹' }),
    kba: formatUncertainty(kba.value, kba.stderr, { unit: 's⁻¹' }),
    tauB: formatUncertainty(tauB.value, tauB.stderr, { unit: 'ms', isDerived: true }),
  };
}

export type ResidueSortColumn = 'res' | 'dw' | 'redchi' | 'r2';

export interface ResidueOrder {
  query: string;
  column: ResidueSortColumn;
  direction: 'asc' | 'desc';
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

  keys.sort((a, b) => {
    const objA = residues[a];
    const objB = residues[b];
    if (column === 'dw') {
      const valA = Math.abs(objA?.dw_ab?.value ?? (objA?.parameters as any)?.dw_ab?.value ?? (objA?.parameters as any)?.DW_AB?.value ?? 0);
      const valB = Math.abs(objB?.dw_ab?.value ?? (objB?.parameters as any)?.dw_ab?.value ?? (objB?.parameters as any)?.DW_AB?.value ?? 0);
      return direction === 'asc' ? valA - valB : valB - valA;
    } else if (column === 'redchi') {
      const valA = objA?.chi2_red ?? (objA?.parameters as any)?.chi2_red ?? 0;
      const valB = objB?.chi2_red ?? (objB?.parameters as any)?.chi2_red ?? 0;
      return direction === 'asc' ? valA - valB : valB - valA;
    } else if (column === 'r2') {
      const valA = objA?.r2_a?.value ?? (objA?.parameters as any)?.r2_a?.value ?? 0;
      const valB = objB?.r2_a?.value ?? (objB?.parameters as any)?.r2_a?.value ?? 0;
      return direction === 'asc' ? valA - valB : valB - valA;
    } else {
      const numA = parseInt(a.replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b.replace(/\D/g, ''), 10) || 0;
      return direction === 'asc' ? numA - numB : numB - numA;
    }
  });
  return keys;
}

type PickedShifts = { cs_a?: number | null } | null | undefined;

/** Shifts of the states of one residue. Without a fitted CS_A, the pick and then the starting value stand in. */
export function residueShifts(residue: ResidueResult | undefined, pick: PickedShifts, startCsA: number | null | undefined) {
  const params = residue?.parameters || {};
  const valueOf = (upper: any, lower: any) => (typeof upper === 'object' ? upper?.value : upper) ?? lower;

  const csA = residue?.cs_a?.value ?? valueOf(params.CS_A, params.cs_a) ?? pick?.cs_a ?? startCsA ?? null;
  const dw = residue?.dw_ab?.value ?? valueOf(params.DW_AB, params.dw_ab);
  let csB = residue?.cs_b?.value ?? valueOf(params.CS_B, params.cs_b);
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
