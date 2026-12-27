/** What the step bar of a spectral density mapping says, and why a mapping cannot be started yet. */

import { plural, type StepStatus } from './analysisSteps';

export interface SdmProgress {
  /** The chosen sources by role, in the order of the form. */
  sources: Array<{ role: string; chosen: boolean }>;
  /** Field the sources share, once all are chosen. */
  b0: number | null;
  /** Why the sources do not go together. */
  fieldMessage: string | null;
  constantIssues: string[];
  isRunning: boolean;
  status: string;
  results: { residueCount: number; tauNs?: number | null } | null;
}

export type SdmStepId = 'setup' | 'results';

/** What the setup still lacks, short for the step bar and in full for the tooltips. */
function openIssue({ sources, fieldMessage, constantIssues }: SdmProgress): StepStatus | null {
  const missing = sources.filter(s => !s.chosen).map(s => s.role);
  if (missing.length > 0) return { note: `Choose ${missing.join(', ')}`, state: 'todo', hint: `choose the source of ${missing.join(', ')} in Setup first` };
  if (fieldMessage) return { note: 'Fields differ', state: 'warn', hint: fieldMessage };
  if (constantIssues.length > 0) return { note: 'Check constants', state: 'warn', hint: constantIssues[0] };
  return null;
}

/** Why the run button is disabled, or null when a mapping can start. */
export function sdmRunBlocked(p: SdmProgress): string | null {
  if (p.isRunning) return 'The mapping is running';
  const issue = openIssue(p);
  return issue ? `Cannot run: ${issue.hint}` : null;
}

export function sdmSteps(p: SdmProgress): Record<SdmStepId, StepStatus> {
  const issue = openIssue(p);
  const roles = p.sources.map(s => s.role).join(', ');
  const setup: StepStatus = issue
    ? { ...issue, next: !p.isRunning && !p.results }
    : { note: [roles, p.b0 != null && `${p.b0.toFixed(2)} MHz`].filter(Boolean).join(' · '), state: 'done' };
  const results = (): StepStatus => {
    if (p.isRunning) return { note: 'Running', state: 'busy' };
    if (p.results) {
      const { tauNs, residueCount } = p.results;
      return { note: [tauNs != null && `τm ${tauNs.toFixed(2)} ns`, plural(residueCount, 'residue')].filter(Boolean).join(' · '), state: 'done' };
    }
    if (issue) return { note: 'No results yet', state: 'blocked' };
    return p.status === 'FAILED' ? { note: 'Mapping failed', state: 'warn', next: true } : { note: 'Press Run Mapping', state: 'todo', next: true };
  };
  return { setup, results: results() };
}
