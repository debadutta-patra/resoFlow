import {
  CestProfileIcon,
  CombinedExchangeIcon,
  CpmgDispersionIcon,
  FitResultsIcon,
  HetNoeIcon,
  type IconComponent,
  R1RelaxationIcon,
  R2RelaxationIcon,
  SpectralDensityIcon,
} from './NmrIcons';

/** Resolve the icon component for an analysis type string. */
export function analysisIconFor(analysisType?: string | null): IconComponent {
  const key = (analysisType || '').trim().toUpperCase();
  if (key === 'R1' || key === 'T1') return R1RelaxationIcon;
  if (key === 'R2' || key === 'T2') return R2RelaxationIcon;
  if (key === 'HETNOE' || key === 'NOE') return HetNoeIcon;
  if (key === 'SDM') return SpectralDensityIcon;
  if (key.includes('CEST')) return CestProfileIcon;
  if (key.includes('CPMG')) return CpmgDispersionIcon;
  if (key === 'EXCHANGE') return CombinedExchangeIcon;
  return FitResultsIcon;
}
