/** Settings of a relaxation fit, and what the step bar says about them. */

import type { RelaxationSpectrum } from '../components/relaxation/types';
import { isCompleted, plural, runStep, type StepStatus } from './analysisSteps';

export interface RunSettings {
  workers: number;
  noiseModel: string;
  uncertaintyMethod: string;
  nSamples: number;
  seed?: number;
  /** Indices of the planes left out, by spectrum id. */
  excludedPlanes: Record<number, number[]>;
}

/** `short` is the name used where space is tight. */
export const NOISE_MODELS = [
  { value: 'lineshape', short: 'Lineshape', label: 'Lineshape Covariance (from peak fitting, with fallback)' },
  { value: 'duplicate', short: 'Duplicates', label: 'Duplicate Delay Pooled Variance' },
  { value: 'rmsd', short: 'Baseline RMSD', label: 'Spectral Baseline RMSD' },
  { value: 'residual_scaled', short: 'Residual scaled', label: 'Residual Variance Scaling (χ²_red = 1)' },
];

export const UNCERTAINTY_METHODS = [
  { value: 'covariance', short: 'covariance', label: 'Asymptotic Covariance Matrix (Fisher Information)' },
  { value: 'monte_carlo', short: 'Monte Carlo', label: 'Parametric Monte Carlo (Synthetic Residuals)' },
  { value: 'bootstrap', short: 'bootstrap', label: 'Residual Bootstrap' },
  { value: 'bootstrap_case', short: 'case bootstrap', label: 'Case Resampling Bootstrap' },
  { value: 'mcmc', short: 'MCMC', label: 'Markov Chain Monte Carlo (emcee)' },
];

export const shortName = (options: Array<{ value: string; short: string }>, value: string) =>
  options.find(o => o.value === value)?.short ?? value;

/** The saved `analysis.parameters`; one that cannot be read counts as empty. */
export function parseParameters(json: string | null | undefined): Record<string, any> {
  try {
    return JSON.parse(json || '{}') ?? {};
  } catch {
    return {};
  }
}

/** The settings of the last run, or the defaults. */
export function savedSettings(params: Record<string, any>): RunSettings {
  return {
    workers: params.workers || 1,
    noiseModel: params.noise_model || 'lineshape',
    uncertaintyMethod: params.uncertainty_method || 'covariance',
    nSamples: params.n_samples || 500,
    seed: params.seed ?? undefined,
    excludedPlanes: Object.fromEntries(
      Object.entries(params.excluded_planes || {}).map(([id, planes]) => [Number(id), planes as number[]]),
    ),
  };
}

/** The settings under the names that the run request and `analysis.parameters` share. */
export const settingsPayload = (settings: RunSettings) => ({
  workers: settings.workers,
  noise_model: settings.noiseModel,
  uncertainty_method: settings.uncertaintyMethod,
  n_samples: settings.nSamples,
  seed: settings.seed ?? null,
  excluded_planes: settings.excludedPlanes,
});

export interface RelaxationProgress {
  spectra: Array<Pick<RelaxationSpectrum, 'name' | 'b0' | 'is_fitted'>>;
  /** Why the delay list of a spectrum cannot be read. */
  delayError?: string;
  useHeight: boolean;
  uncertaintyMethod: string;
  run: { status: string; isRunning: boolean };
  results: { residueCount: number } | null;
}

export type RelaxationStepId = 'spectra' | 'parameters' | 'logs' | 'results';

/** Why the run button is disabled, or null when a run can start. */
export function relaxationRunBlocked(p: Pick<RelaxationProgress, 'spectra' | 'run'>): string | null {
  if (p.run.isRunning || p.run.status === 'RUNNING') return 'A run is in progress';
  if (p.spectra.length === 0) return 'Cannot run: choose a spectrum in Spectra first';
  return null;
}

function spectraStep({ spectra, delayError }: RelaxationProgress): StepStatus {
  if (spectra.length === 0) return { note: 'Choose spectra', state: 'todo' };
  const unfitted = spectra.filter(s => s.is_fitted === false).map(s => s.name);
  if (unfitted.length > 0) return { note: 'Peaks not fitted', state: 'warn', hint: `Fit the peaks first: ${unfitted.join(', ')}` };
  if (delayError) return { note: 'Check delay list', state: 'warn', hint: delayError };
  const fields = [...new Set(spectra.map(s => s.b0).filter(b0 => b0 != null))].map(b0 => `${b0} MHz`);
  return { note: [plural(spectra.length, 'spectrum', 'spectra'), fields.join(' / ')].filter(Boolean).join(' · '), state: 'done' };
}

/** State of every step, and which one comes next. */
export function relaxationSteps(p: RelaxationProgress): Record<RelaxationStepId, StepStatus> {
  const blocked = relaxationRunBlocked(p) !== null;
  const steps: Record<RelaxationStepId, StepStatus> = {
    spectra: spectraStep(p),
    parameters: {
      note: `Peak ${p.useHeight ? 'height' : 'amplitude'} · ${shortName(UNCERTAINTY_METHODS, p.uncertaintyMethod)}`,
      state: 'done',
    },
    logs: runStep(p.run, p.results !== null, blocked, 'Run Analysis'),
    results: p.results
      ? { note: `${plural(p.results.residueCount, 'residue')} fitted`, state: 'done' }
      : { note: 'No results yet', state: 'blocked' },
  };
  const finished = isCompleted(p.run.status) || p.results !== null;
  const next: RelaxationStepId | null =
    p.run.isRunning || p.run.status === 'RUNNING' || finished ? null : steps.spectra.state === 'done' ? 'logs' : 'spectra';
  if (next) steps[next] = { ...steps[next], next: true };
  return steps;
}
