/** What the step bar of the spectrum page says, from the description of the spectrum to its fitted peaks. */

import { plural, type StepStatus } from './analysisSteps';
import { formOf, infoPayload, invalidNumbers, isCpmg, missingInfo, type SpectrumForm, type SpectrumRecord } from './spectrumInfo';

export type SpectrumStepId = 'general' | 'viewer' | 'logs' | 'fitting';

export interface FittingJob {
  id: number;
  status: string;
  processors: number;
  total_clusters: number;
  completed_clusters: number;
  created_at: string;
  error_message?: string | null;
}

export interface SpectrumProgress {
  spectrum: SpectrumRecord | null;
  form: SpectrumForm;
  /** Peaks shown in the viewer. */
  loadedPeaks: number;
  job: FittingJob | null;
  results: { peaks: number; planes?: number; redchi?: number | null } | null;
}

export const isJobActive = (job: FittingJob | null) => job?.status === 'RUNNING' || job?.status === 'PENDING';

/** Share of the clusters that are done, in percent. */
export function jobPercent(job: FittingJob): number {
  if (job.status === 'COMPLETED') return 100;
  return job.total_clusters > 0 ? (100 * job.completed_clusters) / job.total_clusters : 0;
}

/** Whether the form holds values that were not saved. */
export function hasUnsavedInfo(spectrum: SpectrumRecord, form: SpectrumForm): boolean {
  return JSON.stringify(infoPayload(form)) !== JSON.stringify(infoPayload(formOf(spectrum)));
}

const LISTS = [
  ['vclist_path', 'VC list'],
  ['vdlist_path', 'VD list'],
  ['f3list_path', 'F3 list'],
] as const;

function generalStep(spectrum: SpectrumRecord, form: SpectrumForm): StepStatus {
  if (invalidNumbers(form).length > 0) return { note: 'Not a number', state: 'warn', hint: 'A value is not a number' };
  if (hasUnsavedInfo(spectrum, form)) return { note: 'Not saved', state: 'todo', hint: 'Press Save Information to keep the changes' };
  const type = spectrum.experiment_type;
  const usesList = { vclist_path: type === 'T2' || isCpmg(type), vdlist_path: type === 'T1' || isCpmg(type), f3list_path: type === 'CEST' };
  const lost =
    spectrum.file_path && spectrum.file_path_exists === false ? 'Spectrum'
      : spectrum.peaklist_path && spectrum.peaklist_path_exists === false ? 'Peak list'
        : LISTS.find(([field]) => usesList[field] && spectrum[field] && spectrum[`${field}_exists`] === false)?.[1];
  if (lost) return { note: `${lost} not found`, state: 'warn', hint: `${lost} file not found on disk` };
  if (!type) return { note: 'Choose a type', state: 'todo' };
  const missing = missingInfo(form);
  if (missing) return { note: 'Incomplete', state: 'warn', hint: missing };
  if (type === 'CEST') return { note: `CEST · ${spectrum.b1} Hz`, state: 'done' };
  return { note: spectrum.b0 ? `${type} · ${Math.round(spectrum.b0)} MHz` : type, state: 'done' };
}

function viewerStep({ spectrum, loadedPeaks, results }: SpectrumProgress): StepStatus {
  if (loadedPeaks > 0 && !results) return { note: `${plural(loadedPeaks, 'peak')} to fit`, state: 'todo' };
  if (results) return { note: [results.planes && plural(results.planes, 'plane'), plural(loadedPeaks || results.peaks, 'peak')].filter(Boolean).join(' · '), state: 'done' };
  return spectrum?.peaklist_path || spectrum?.peaktable_json_path
    ? { note: 'Load the peaks', state: 'todo' }
    : { note: 'Needs a peak list', state: 'blocked' };
}

function logsStep(job: FittingJob | null, fitted: boolean): StepStatus {
  switch (job?.status) {
    case 'PENDING':
      return { note: 'Queued', state: 'busy' };
    case 'RUNNING':
      return { note: job.total_clusters > 0 ? `${job.completed_clusters} / ${job.total_clusters} clusters` : 'Running', state: 'busy' };
    case 'FAILED':
      return { note: 'Fit failed', state: 'warn' };
  }
  return fitted || job?.status === 'COMPLETED' ? { note: 'Fit completed', state: 'done' } : { note: 'Not run yet', state: 'blocked' };
}

/** State of every step, and which one comes next. */
export function spectrumSteps(progress: SpectrumProgress): Record<SpectrumStepId, StepStatus> {
  const { spectrum, form, job, results } = progress;
  const fitted = results !== null;
  const steps: Record<SpectrumStepId, StepStatus> = {
    general: spectrum ? generalStep(spectrum, form) : { note: 'Loading', state: 'blocked' },
    viewer: viewerStep(progress),
    logs: logsStep(job, fitted),
    fitting: results
      ? { note: [plural(results.peaks, 'peak'), results.redchi != null ? `χ²ᵣ ${results.redchi.toFixed(2)}` : ''].filter(Boolean).join(' · '), state: 'done' }
      : { note: 'No results yet', state: 'blocked' },
  };
  // A fit no longer needs the files it was made from: a missing one stays a warning.
  const needsInfo = steps.general.state === 'todo' || (steps.general.state === 'warn' && !fitted);
  const next: SpectrumStepId | undefined =
    !spectrum || isJobActive(job) ? undefined
      : needsInfo ? 'general'
        : job?.status === 'FAILED' ? 'logs'
          : fitted ? undefined
            : steps.viewer.state === 'blocked' ? 'general' : 'viewer';
  if (next) steps[next] = { ...steps[next], next: true };
  return steps;
}
