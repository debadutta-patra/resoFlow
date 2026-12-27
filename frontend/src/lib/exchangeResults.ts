/** Reading the experiments of a combined CEST and CPMG fit, which arrive in one list per residue. */

import { nearestResiduals, type ResidueResult, type Trace } from './chemexResults';

/* eslint-disable @typescript-eslint/no-explicit-any -- results come from the engine's files as they are */

export type ExchangeExperiment = NonNullable<ResidueResult['experiments']>[number];

/** Whether an experiment is a CPMG one: by its type, else its name, else the range of its values. */
export function isCpmgExperiment(exp: any): boolean {
  if (exp.experiment_type === 'cpmg') return true;
  if (exp.experiment_type === 'cest') return false;
  const label = (exp.b1_label || exp.exp_name || '').toLowerCase();
  if (label.includes('cpmg')) return true;
  if (label.includes('cest')) return false;
  const xs = exp.exp_points?.x || exp.nu_cpmg || [];
  if (xs.length > 0 && Math.max(...xs) > 40) return true;
  const ys = exp.exp_points?.y || exp.r2eff || [];
  if (ys.length > 0 && Math.max(...ys) > 1.5) return true;
  return false;
}

/** Name of an experiment in legends and in the field colours. */
export function experimentLabel(exp: any, index: number): string {
  return exp.b1_label || (exp.b0 ? `${exp.b0}MHz` : exp.exp_name || `Exp ${index + 1}`);
}

/** Measured dispersion: R₂,eff against ν_CPMG. */
export function cpmgMeasured(exp: any): Required<Trace> {
  return {
    x: exp.exp_points?.x || exp.nu_cpmg || [],
    y: exp.exp_points?.y || exp.r2eff || [],
    y_err: exp.exp_points?.y_err || exp.r2eff_err || [],
  };
}

/** Fitted dispersion curve. */
export function cpmgFitted(exp: any): { x: number[]; y: number[] } {
  return {
    x: exp.fit_curve?.x || exp.fit_curve?.nu_cpmg || exp.calc_points?.x || [],
    y: exp.fit_curve?.y || exp.fit_curve?.r2eff || exp.calc_points?.y || [],
  };
}

/** Normalised residuals of a CPMG experiment, in the order of ν_CPMG. */
export function cpmgResiduals(exp: any): Array<{ x: number; residual: number }> {
  return nearestResiduals(cpmgMeasured(exp), exp.calc_points || exp.fit_curve || {}).sort((a, b) => a.x - b.x);
}
