import type { RelaxationAnalysis, RelaxationResults } from '../components/relaxation/types';
import { saveBlob } from './download';
import { isResidueExcluded } from './residueExclusion';

/** Download the rates of the residues that are not excluded as CSV. */
export function exportRatesCsv(
  analysis: RelaxationAnalysis,
  results: RelaxationResults,
  excludedResidues: string[],
) {
  const uncMethod = results.uncertainty_statistics?.methods?.mcmc
    ? 'mcmc'
    : results.uncertainty_statistics?.methods?.monte_carlo
    ? 'monte_carlo'
    : results.uncertainty_statistics?.methods?.bootstrap
    ? 'bootstrap'
    : 'covariance';

  const errLabel = uncMethod === 'mcmc'
    ? 'Rate Error (Posterior Median ± HPD)'
    : uncMethod === 'monte_carlo'
    ? 'Rate Error (Resampled SD - MC)'
    : uncMethod === 'bootstrap'
    ? 'Rate Error (Resampled SD - BS)'
    : 'Rate Error (LSQ ± Covariance)';

  const ampErrLabel = uncMethod === 'covariance'
    ? 'Amp Err (LSQ ± Covariance)'
    : 'Amp Err (Resampled SD)';

  const headers = [
    'Res #',
    'Res Name',
    'Assignment',
    analysis.analysis_type === 'hetNOE' ? 'Ratio' : 'Rate (s-1)',
    errLabel,
    'Amplitude',
    ampErrLabel,
    'ChiSqr',
    'Red ChiSqr',
    'Interval 68 Lower',
    'Interval 68 Upper',
    'Interval 95 Lower',
    'Interval 95 Upper',
    'Noise Model',
    'Uncertainty Method'
  ];

  const rows = results.peak_results
    .filter((p: any) => !isResidueExcluded(p.assignment, excludedResidues) && (p.res_num == null || !isResidueExcluded(p.res_num, excludedResidues)))
    .map((p: any) => [
    p.res_num || '',
    p.res_name || '',
    p.assignment,
    p.rate.toFixed(4),
    p.rate_err.toFixed(4),
    p.amplitude.toFixed(2),
    p.amplitude_err.toFixed(2),
    p.chisqr.toFixed(4),
    p.redchi.toFixed(4),
    p.interval_68 ? p.interval_68[0].toFixed(4) : (p.rate - p.rate_err).toFixed(4),
    p.interval_68 ? p.interval_68[1].toFixed(4) : (p.rate + p.rate_err).toFixed(4),
    p.interval_95 ? p.interval_95[0].toFixed(4) : (p.rate - 1.95996 * p.rate_err).toFixed(4),
    p.interval_95 ? p.interval_95[1].toFixed(4) : (p.rate + 1.95996 * p.rate_err).toFixed(4),
    results.noise_model || (p.noise_metadata?.source ?? 'lineshape'),
    uncMethod
  ]);

  const csvContent = [headers, ...rows].map(e => e.join(",")).join("\n");
  saveBlob(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), `${analysis.name}_results.csv`);
}
