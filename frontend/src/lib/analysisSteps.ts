/**
 * What the step bar of an analysis page says: how far each step of the analysis is, which one
 * comes next, and why a run cannot be started yet.
 */

import { isRunActive } from './chemexRun';
import { liveRunText, type RunProgress } from './runProgress';

export type StepState = 'done' | 'warn' | 'todo' | 'busy' | 'blocked';

export interface StepStatus {
  note: string;
  state: StepState;
  /** The step to go on with. At most one step of the bar has it. */
  next?: boolean;
  /** The full message behind a short note, shown as a tooltip. */
  hint?: string;
}

export interface ReviewCount {
  reviewed: number;
  total: number;
}

interface RunState {
  status: string;
  isRunning: boolean;
  progress?: RunProgress | null;
}

export interface ChemexProgress<ReviewId extends string = string> {
  /** Number of spectra with data files, and the observed nucleus. */
  experiments: { count: number; nucleus?: string };
  /** The steps in which residues are looked through, in their order on the bar. */
  reviews: Partial<Record<ReviewId, ReviewCount>>;
  parameters: { ready: boolean; staleCount: number };
  method: { stepCount: number; errors: string[] };
  run: RunState;
  results: { redchi?: number; residueCount: number } | null;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const isCompleted = (status: string) => status === 'COMPLETED' || status === 'COMPLETED_WITH_ERRORS';

/** An analysis that is not queued by its page and is still "PENDING" was never run. */
export const statusOfUnqueued = (status: string | undefined) => (!status || status === 'PENDING' ? 'NOT_STARTED' : status);

/**
 * Number of spectra with data files. An analysis saved without the list of files still has the
 * profiles that were made from them.
 */
export function preparedCount(generated: unknown[], ...profileSets: Array<Array<{ experiments?: unknown[] }>>): number {
  const measured = (profiles: Array<{ experiments?: unknown[] }>) => Math.max(0, ...profiles.map(p => p.experiments?.length ?? 0));
  return generated.length || profileSets.reduce((sum, profiles) => sum + measured(profiles), 0);
}

/** Why the run button is disabled, or null when a run can start. */
export function runBlockedReason(p: ChemexProgress): string | null {
  if (isRunActive(p.run.status, p.run.isRunning)) return 'A run is in progress';
  if (p.experiments.count === 0) return 'Cannot run: generate the data files in Experiments first';
  if (!p.parameters.ready) return 'Cannot run: configure the parameters first';
  if (p.method.errors.length > 0) return `Cannot run: ${p.method.errors[0]}`;
  return null;
}

/** State of the run itself, for the Logs step. `runLabel` is the button that starts one. */
export function runStep(run: RunState, hasResults: boolean, blocked: boolean, runLabel: string): StepStatus {
  if (isRunActive(run.status, run.isRunning)) {
    const note = run.status === 'CANCELLING' ? 'Stopping' : run.progress ? liveRunText(run.progress) : run.status === 'PENDING' ? 'Queued' : 'Running';
    return { note, state: 'busy', hint: note };
  }
  if (run.status === 'FAILED') return { note: 'Run failed', state: 'warn' };
  if (run.status === 'CANCELLED') return { note: 'Run cancelled', state: 'todo' };
  if (run.status === 'COMPLETED_WITH_ERRORS') return { note: 'Completed, warnings', state: 'warn' };
  if (run.status === 'COMPLETED' || hasResults) return { note: 'Run completed', state: 'done' };
  return blocked ? { note: 'Not run yet', state: 'blocked' } : { note: `Press ${runLabel}`, state: 'todo' };
}

export type ChemexStepId<ReviewId extends string> = 'experiments' | ReviewId | 'parameters' | 'methods' | 'logs' | 'results';

/** State of every step, and which one comes next. */
export function chemexSteps<ReviewId extends string>(p: ChemexProgress<ReviewId>): Record<ChemexStepId<ReviewId>, StepStatus> {
  const prepared = p.experiments.count > 0;
  const running = isRunActive(p.run.status, p.run.isRunning);
  const waiting: StepStatus = { note: 'Needs experiments', state: 'blocked' };
  const { errors, stepCount } = p.method;
  const { staleCount, ready } = p.parameters;
  const reviewIds = Object.keys(p.reviews) as ReviewId[];
  const countOf = (id: ReviewId): ReviewCount => p.reviews[id] ?? { reviewed: 0, total: 0 };

  const steps: Record<string, StepStatus> = {
    experiments: prepared
      ? { note: [plural(p.experiments.count, 'spectrum', 'spectra'), p.experiments.nucleus].filter(Boolean).join(' · '), state: 'done' }
      : { note: 'Choose spectra', state: 'todo' },
    parameters: !prepared
      ? waiting
      : !ready
        ? { note: 'Not configured', state: 'warn' }
        : staleCount > 0
          ? { note: `Re-sync ${plural(staleCount, 'residue')}`, state: 'warn', hint: 'Starting values were taken from data that has since changed' }
          : { note: 'Up to date', state: 'done' },
    methods: !prepared
      ? waiting
      : errors.length > 0
        ? { note: plural(errors.length, 'error'), state: 'warn', hint: `Cannot run: ${errors[0]}` }
        : { note: plural(stepCount, 'step'), state: 'done' },
    logs: runStep(p.run, p.results !== null, runBlockedReason(p) !== null, 'Run ChemEx'),
    results: p.results
      ? {
          note: [p.results.redchi != null ? `χ²ᵣ ${p.results.redchi.toFixed(2)}` : '', plural(p.results.residueCount, 'residue')].filter(Boolean).join(' · '),
          state: 'done',
        }
      : { note: 'No results yet', state: 'blocked' },
  };
  for (const id of reviewIds) {
    const { reviewed, total } = countOf(id);
    steps[id] = !prepared
      ? waiting
      : total === 0
        ? { note: 'No data', state: 'blocked' }
        : { note: `${reviewed} / ${total} reviewed`, state: reviewed < total ? 'todo' : 'done' };
  }

  // A review left unfinished no longer stands in the way once there is a fit.
  const fitted = isCompleted(p.run.status) || p.results !== null;
  const unfinished = fitted ? undefined : reviewIds.find(id => steps[id].state === 'todo');
  const next = running
    ? undefined
    : !prepared
      ? 'experiments'
      : unfinished
        ?? (!ready ? 'parameters'
          : errors.length > 0 ? 'methods'
          : staleCount > 0 ? 'parameters'
          : p.run.status === 'FAILED' || !fitted ? 'logs'
          : undefined);
  if (next) steps[next] = { ...steps[next], next: true };
  return steps as Record<ChemexStepId<ReviewId>, StepStatus>;
}
