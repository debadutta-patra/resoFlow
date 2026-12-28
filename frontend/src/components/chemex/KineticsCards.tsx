import React from 'react';
import { type ChemexResults, selectStep, stepKinetics } from '../../lib/chemexResults';
import { StatCard, StatRow } from '../analysis/StatCard';

interface KineticsCardsProps {
  results: ChemexResults;
  selectedStep: string;
  /** Whose kinetics to show when every residue was fitted on its own. */
  selectedResidue?: string;
}

type Kinetics = ReturnType<typeof stepKinetics>[number];

const KineticCards = ({ kinetics }: { kinetics: Kinetics }) => (
  <>
    <StatCard label="k_ex (ab)">{kinetics.kex.formatted}</StatCard>
    <StatCard label="p_b">{kinetics.pb.formatted}</StatCard>
    <StatCard label="k_ab (forward)">{kinetics.kab.formatted}</StatCard>
    <StatCard label="k_ba (backward)">{kinetics.kba.formatted}</StatCard>
    <StatCard label="τ_B (Lifetime)" derived="resoFlow-derived: τ_B = 1/K_BA with error σ(τ_B) = σ(K_BA)/K_BA²">
      {kinetics.tauB.formatted}
    </StatCard>
  </>
);

/** Exchange kinetics and fit quality of the chosen step, with a row for each temperature or concentration. */
export const KineticsCards: React.FC<KineticsCardsProps> = ({ results, selectedStep, selectedResidue }) => {
  const kinetics = stepKinetics(results, selectedStep, selectedResidue);
  const { statistics } = selectStep(results, selectedStep);
  const chisqr = statistics.chisqr ?? statistics.chi2;
  const redchi = statistics.redchi ?? statistics.chi2_red;

  const quality = (
    <>
      <StatCard label="Reduced χ²">{redchi != null ? redchi.toFixed(2) : '—'}</StatCard>
      <StatCard label="Overall χ²" detail={statistics.ndata != null ? `(N=${statistics.ndata}, p=${statistics.nvarys ?? '—'})` : undefined}>
        {chisqr != null ? chisqr.toFixed(1) : '—'}
      </StatCard>
      {statistics.aic != null && <StatCard label="AIC (Akaike)">{statistics.aic.toFixed(1)}</StatCard>}
    </>
  );

  if (kinetics.length === 1) return <StatRow><KineticCards kinetics={kinetics[0]} />{quality}</StatRow>;
  return (
    <div className="space-y-3">
      {kinetics.map(set => (
        <section key={set.conditions} aria-label={`Kinetics at ${set.conditions}`} className="space-y-1.5">
          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-200">{set.conditions}</h4>
          <StatRow><KineticCards kinetics={set} /></StatRow>
        </section>
      ))}
      <section aria-label="Fit quality" className="space-y-1.5">
        <h4 className="text-xs font-bold text-slate-900 dark:text-slate-200">All conditions</h4>
        <StatRow>{quality}</StatRow>
      </section>
    </div>
  );
};
