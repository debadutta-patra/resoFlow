import React from 'react';
import { selectStep, stepKinetics, type ChemexResults } from '../../lib/chemexResults';

interface KineticsCardsProps {
  results: ChemexResults;
  selectedStep: string;
}

/** Exchange kinetics and fit quality of the chosen step. */
export const KineticsCards: React.FC<KineticsCardsProps> = ({ results, selectedStep }) => {
  const kinetics = stepKinetics(results, selectedStep);
  const { statistics } = selectStep(results, selectedStep);
  const chisqr = statistics.chisqr ?? statistics.chi2;
  const redchi = statistics.redchi ?? statistics.chi2_red;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
      {/* Card 1: k_ex (ab) */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-1">
          k_ex (ab)
        </div>
        <div className="text-lg font-extrabold text-slate-900 dark:text-white font-mono">
          {kinetics.kex.formatted}
        </div>
      </div>

      {/* Card 2: p_b */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-1">
          p_b
        </div>
        <div className="text-lg font-extrabold text-slate-900 dark:text-white font-mono">
          {kinetics.pb.formatted}
        </div>
      </div>

      {/* Card 3: k_ab */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-1">
          k_ab (forward)
        </div>
        <div className="text-lg font-extrabold text-slate-900 dark:text-white font-mono">
          {kinetics.kab.formatted}
        </div>
      </div>

      {/* Card 4: k_ba */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-1">
          k_ba (backward)
        </div>
        <div className="text-lg font-extrabold text-slate-900 dark:text-white font-mono">
          {kinetics.kba.formatted}
        </div>
      </div>

      {/* Card 5: τ_B (Excited state lifetime, resoFlow-derived) */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900/60 shadow-xs relative">
        <div className="flex items-center justify-between gap-1 mb-1">
          <div className="text-[10px] font-bold text-indigo-800 dark:text-indigo-500 uppercase tracking-widest">
            τ_B (Lifetime)
          </div>
          <span 
            className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-500 font-bold border border-indigo-200 dark:border-indigo-800 cursor-help"
            title="resoFlow-derived: τ_B = 1/K_BA with error σ(τ_B) = σ(K_BA)/K_BA²"
          >
            derived*
          </span>
        </div>
        <div className="text-lg font-extrabold text-indigo-900 dark:text-indigo-500 font-mono">
          {kinetics.tauB.formatted}
        </div>
      </div>

      {/* Card 6: Reduced χ² */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-1">
          Reduced χ²
        </div>
        <div className="text-lg font-extrabold text-slate-900 dark:text-white font-mono">
          {redchi != null ? redchi.toFixed(2) : '—'}
        </div>
      </div>

      {/* Card 7: Overall χ² */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-1">
          Overall χ²
        </div>
        <div className="text-lg font-extrabold text-slate-900 dark:text-white font-mono flex items-baseline gap-1.5">
          <span>{chisqr != null ? chisqr.toFixed(1) : '—'}</span>
          {statistics.ndata != null && (
            <span className="text-[10px] font-normal text-slate-900 dark:text-slate-200 font-sans">
              (N={statistics.ndata}, p={statistics.nvarys ?? '—'})
            </span>
          )}
        </div>
      </div>

      {/* Card 8: AIC (if available) */}
      {statistics.aic != null && (
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-1">
            AIC (Akaike)
          </div>
          <div className="text-lg font-extrabold text-slate-900 dark:text-white font-mono">
            {statistics.aic.toFixed(1)}
          </div>
        </div>
      )}
    </div>
  );
};
