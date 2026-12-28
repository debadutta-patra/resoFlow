import { type Step, StepIcon } from '../components/analysis/StepBar';
import {
  CestProfileIcon,
  CpmgDispersionIcon,
  FitResultsIcon,
  type IconComponent,
  MethodsPipelineIcon,
  NmrSpectraIcon,
  ParametersIcon,
  SpinInfoIcon,
  TerminalLogsIcon,
} from '../components/icons';
import { type ChemexProgress, chemexSteps, type ChemexStepId } from '../lib/analysisSteps';

const REVIEW_ICONS: Record<string, IconComponent> = {
  pick_cest: CestProfileIcon,
  dispersion: CpmgDispersionIcon,
};

/** The step bar of a ChemEx page. `reviewLabels` names the steps in which residues are looked through. */
export function useChemexSteps<ReviewId extends string>(
  progress: ChemexProgress<ReviewId>,
  reviewLabels: Record<ReviewId, string>,
  onOpen: (id: ChemexStepId<ReviewId>) => void,
): Step<ChemexStepId<ReviewId>>[] {
  const states = chemexSteps(progress);
  const step = (id: ChemexStepId<ReviewId>, label: string, icon: IconComponent, disabled = false) => ({
    ...states[id], id, label, icon: <StepIcon icon={icon} />, disabled, onClick: () => onOpen(id),
  });
  const { status } = progress.run;
  const hasOutcome = !!progress.results || ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'CANCELLED'].includes(status);
  return [
    step('experiments', 'Experiments', NmrSpectraIcon),
    ...(Object.keys(reviewLabels) as ReviewId[]).map(id => step(id, reviewLabels[id], REVIEW_ICONS[id] ?? SpinInfoIcon)),
    step('parameters', 'Parameters', ParametersIcon),
    step('methods', 'Methods', MethodsPipelineIcon),
    step('logs', 'Logs', TerminalLogsIcon),
    step('results', 'Results', FitResultsIcon, !hasOutcome),
  ];
}
