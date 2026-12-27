import { Workflow } from 'lucide-react';
import { type Step, StepIcon } from '../components/analysis/StepBar';
import { type ChemexProgress, chemexSteps, type ChemexStepId } from '../lib/analysisSteps';
import { useAnalysisIcons } from './useAnalysisIcons';

/** The step bar of a ChemEx page. `reviewLabels` names the steps in which residues are looked through. */
export function useChemexSteps<ReviewId extends string>(
  progress: ChemexProgress<ReviewId>,
  reviewLabels: Record<ReviewId, string>,
  onOpen: (id: ChemexStepId<ReviewId>) => void,
): Step<ChemexStepId<ReviewId>>[] {
  const { nmrSpectraIcon, atomSpinIcon, fitParametersIcon, terminalLogsIcon, peakFittingIcon } = useAnalysisIcons();
  const states = chemexSteps(progress);
  const step = (id: ChemexStepId<ReviewId>, label: string, icon: React.ReactNode, disabled = false) => ({
    ...states[id], id, label, icon, disabled, onClick: () => onOpen(id),
  });
  const { status } = progress.run;
  const hasOutcome = !!progress.results || ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'CANCELLED'].includes(status);
  return [
    step('experiments', 'Experiments', <StepIcon src={nmrSpectraIcon} />),
    ...(Object.keys(reviewLabels) as ReviewId[]).map(id => step(id, reviewLabels[id], <StepIcon src={atomSpinIcon} />)),
    step('parameters', 'Parameters', <StepIcon src={fitParametersIcon} />),
    step('methods', 'Methods', <Workflow className="w-7 h-7 min-w-[28px] shrink-0 text-blue-700 dark:text-indigo-500" />),
    step('logs', 'Logs', <StepIcon src={terminalLogsIcon} />),
    step('results', 'Results', <StepIcon src={peakFittingIcon} />, !hasOutcome),
  ];
}
