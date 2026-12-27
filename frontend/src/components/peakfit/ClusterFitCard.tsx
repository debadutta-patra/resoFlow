import React from 'react';
import type { SpectrumViewer } from '../../hooks/useSpectrumViewer';
import { formatFixed, formatIntensity } from '../../lib/peakFitResults';
import { ProfileHeading } from '../analysis/ProfileHeading';
import { StatCard } from '../analysis/StatCard';
import ClusterFigure from './ClusterFigure';

/** The trial fit of a single cluster, below the loaded peaks. */
const ClusterFitCard: React.FC<{ viewer: SpectrumViewer }> = ({ viewer }) => {
  const { clusterFit: fit, clusterSurface: surface, closeClusterFit } = viewer;
  if (!fit || !surface) return null;
  const stats = fit.fit_stats;
  const annotations: any[] = fit.peak_annotations ?? [];
  const lineshape = annotations[0]?.lineshape || fit.lineshape || 'PV';
  return (
    <section aria-label="Fit of one cluster" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
      <div className="p-4 pb-2">
        <ProfileHeading
          title={`Cluster ${fit.cluster_id} · plane ${fit.plane_idx ?? 0}`}
          caption={[
            lineshape,
            stats && `χ² ${formatIntensity(stats.chisqr)} · reduced χ² ${formatFixed(stats.redchi, 2)} · AIC ${stats.aic?.toFixed(2) ?? '—'}`,
          ].filter(Boolean).join(' · ')}
        >
          <button type="button" onClick={closeClusterFit} className="font-sans text-xs text-slate-900 dark:text-slate-200 hover:underline">✕ Close</button>
        </ProfileHeading>
      </div>
      {fit.fit_params?.filter((row: any) => row.problem).map((row: any) => (
        <p key={row.assignment} role="alert" className="px-4 py-2 text-xs font-medium text-amber-800 dark:text-amber-400">
          The fit lost {row.assignment}. {row.problem}
        </p>
      ))}
      <ClusterFigure surface={surface} wide />
      {annotations.length > 0 && (
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800">
          <h5 className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-2">Height and volume of each peak</h5>
          <div className="flex flex-wrap gap-2 tabular-nums">
            {annotations.map((peak, i) => (
              <StatCard key={i} label={peak.label} detail={`volume ${formatIntensity(peak.volume)}`}>{formatIntensity(peak.height)}</StatCard>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export default ClusterFitCard;
