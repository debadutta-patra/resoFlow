import React from 'react';
import { Sparkles } from 'lucide-react';
import { type ResidueResult, residueShifts } from '../../lib/chemexResults';
import { isCpmgExperiment } from '../../lib/exchangeResults';
import type { NucleusInfo } from '../../lib/experimentPlugin';
import type { ParameterConfig } from '../../lib/parameterConfig';
import type { CestPick } from '../cest/types';
import { CestCurves } from './CestCurves';
import { DispersionCurves } from './DispersionCurves';

interface ExchangeProfileViewProps {
  picks: Record<string, CestPick>;
  selectedResidue: string;
  fieldColors: Record<string, string>;
  nucleusInfo: NucleusInfo;
  parameterConfig: ParameterConfig;
  labelOf: (residue: string) => string;
  residues: Record<string, ResidueResult>;
  resKeys: string[];
}

/** Fitted CEST and CPMG curves of one residue. */
export const ExchangeProfileView: React.FC<ExchangeProfileViewProps> = ({
  picks, selectedResidue, fieldColors, nucleusInfo, parameterConfig, labelOf, residues,
  resKeys,
}) => {
  const resToUse = selectedResidue || (resKeys.length > 0 ? resKeys[0] : '');
  const residue = residues[resToUse];
  const { csA, csB, dw } = residueShifts(residue, picks[resToUse], parameterConfig.residues?.[resToUse]?.cs_a?.value);
  const exps = residue?.experiments || [];
  const cestExps = exps.filter(e => !isCpmgExperiment(e));
  const cpmgExps = exps.filter(e => isCpmgExperiment(e));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div>
          <h4 className="text-lg font-bold text-slate-900 dark:text-white leading-none mb-1 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-500" />
            <span>{labelOf(resToUse) || 'Select a Residue'}</span>
          </h4>
          <p className="text-[10px] font-medium text-slate-900 dark:text-slate-200 italic">
            Combined Exchange Curves: CEST Profile (reversed ppm axis) and CPMG Relaxation Dispersion (forward Hz axis)
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono flex-wrap">
          {csA != null && (
            <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-500 border border-blue-200 dark:border-blue-800 font-semibold flex items-center gap-1">
              <span className="w-2 h-0.5 bg-blue-600 inline-block" />
              CS_A: {typeof csA === 'number' ? csA.toFixed(2) : csA} ppm
            </span>
          )}
          {csB != null && (
            <span className="px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-500 border border-red-200 dark:border-red-800 font-semibold flex items-center gap-1">
              <span className="w-2 h-0.5 border-t-2 border-dashed border-red-600 inline-block" />
              CS_B: {typeof csB === 'number' ? csB.toFixed(2) : csB} ppm
            </span>
          )}
          {dw != null && (
            <span className="px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-semibold">
              Δω: {dw > 0 ? `+${dw.toFixed(2)}` : dw.toFixed(2)} ppm
            </span>
          )}
        </div>
      </div>

      {/* If CEST experiments exist */}
      {cestExps.length > 0 && (
        <CestCurves
          fieldColors={fieldColors}
          nucleusInfo={nucleusInfo}
          csA={csA}
          csB={csB}
          cestExps={cestExps}
        />
      )}

      {/* If CPMG experiments exist */}
      {cpmgExps.length > 0 && (
        <DispersionCurves fieldColors={fieldColors} cpmgExps={cpmgExps} />
      )}

      {cestExps.length === 0 && cpmgExps.length === 0 && (
        <p className="text-xs text-slate-900 dark:text-slate-200 italic p-4 text-center">Fitted plot points are loading or unavailable for this residue.</p>
      )}
    </div>
  );
};
