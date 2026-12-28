import React from 'react';
import { residueAt, residueShifts } from '../../lib/chemexResults';
import { isCpmgExperiment } from '../../lib/exchangeResults';
import type { NucleusInfo } from '../../lib/experimentPlugin';
import type { ParameterConfig } from '../../lib/parameterConfig';
import type { CestPick } from '../cest/types';
import { CestProfilePlot } from '../chemex/CestProfilePlot';
import { DispersionPlot } from '../chemex/DispersionPlot';
import { ProfileHeading, ShiftChips } from '../analysis/ProfileHeading';
import { ResultsLayout, type ResultsTabProps } from '../chemex/ResultsLayout';

interface ExchangeResultsTabProps extends ResultsTabProps {
  picks: Record<string, CestPick>;
  residueMapping: Record<string, string>;
  parameterConfig: ParameterConfig;
  nucleusInfo: NucleusInfo;
}

const PlotTitle = ({ children, count }: { children: string; count: number }) => (
  <h5 className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider">
    {children} <span className="text-[10px] font-normal normal-case">({count} experiment{count === 1 ? '' : 's'})</span>
  </h5>
);

/** Results of a combined fit: the shared layout around the CEST and CPMG curves of the chosen residue. */
export const ExchangeResultsTab: React.FC<ExchangeResultsTabProps> = ({ picks, residueMapping, parameterConfig, nucleusInfo, ...tab }) => {
  const { analysis, projectUuid, results, fieldColors } = tab;
  const labelOf = (residue: string) => results.residue_mapping?.[residue] || residueMapping[residue] || residue;

  return (
    <ResultsLayout
      {...tab}
      labelOf={labelOf}
      colorsTitle="Fields & Colors"
      reportPath={`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/report`}
      reportFileName={`exchange_${analysis.analysis_uuid}_report.pdf`}
      hasShifts
      isCpmg={isCpmgExperiment}
      renderProfile={(key, residue, conditions) => {
        const shifts = conditions.map(set => ({
          conditions: set.label,
          ...residueShifts(residueAt(residue, set), picks[key], parameterConfig.residues?.[key]?.cs_a?.value),
        }));
        const experiments = residue?.experiments ?? [];
        const cest = experiments.filter(e => !isCpmgExperiment(e));
        const cpmg = experiments.filter(isCpmgExperiment);
        const both = cest.length > 0 && cpmg.length > 0;
        return (
          <div className="space-y-2">
            <ProfileHeading title={labelOf(key)} caption={`CEST profile and CPMG dispersion, fitted together with ${conditions.length > 1 ? 'their own kinetics for each condition' : 'one set of kinetics'}`}>
              <ShiftChips shifts={shifts} />
            </ProfileHeading>
            <div className={`grid grid-cols-1 gap-3 ${both ? 'md:grid-cols-2' : ''}`}>
              {cest.length > 0 && (
                <section aria-label="CEST profile" className="min-w-0">
                  <PlotTitle count={cest.length}>CEST</PlotTitle>
                  <CestProfilePlot experiments={cest} fieldColors={fieldColors} shifts={shifts} unitLabel={nucleusInfo.unitLabel} compact={both} />
                </section>
              )}
              {cpmg.length > 0 && (
                <section aria-label="CPMG dispersion" className="min-w-0">
                  <PlotTitle count={cpmg.length}>CPMG</PlotTitle>
                  <DispersionPlot experiments={cpmg} fieldColors={fieldColors} compact={both} />
                </section>
              )}
            </div>
            {experiments.length === 0 && (
              <p className="text-xs text-slate-900 dark:text-slate-200 italic p-4 text-center">Fitted plot points are loading or unavailable for this residue.</p>
            )}
          </div>
        );
      }}
    />
  );
};
