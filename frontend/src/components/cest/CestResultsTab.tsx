import React from 'react';
import { residueAt, residueShifts } from '../../lib/chemexResults';
import type { NucleusInfo } from '../../lib/experimentPlugin';
import type { ParameterConfig } from '../../lib/parameterConfig';
import { CestProfilePlot } from '../chemex/CestProfilePlot';
import { ProfileHeading, ShiftChips } from '../analysis/ProfileHeading';
import { ResultsLayout, type ResultsTabProps } from '../chemex/ResultsLayout';
import type { CestPick } from './types';

interface CestResultsTabProps extends ResultsTabProps {
  picks: Record<string, CestPick>;
  parameterConfig: ParameterConfig;
  nucleusInfo: NucleusInfo;
}

/** Results of a CEST fit: the shared layout around the CEST profile of the chosen residue. */
export const CestResultsTab: React.FC<CestResultsTabProps> = ({ picks, parameterConfig, nucleusInfo, ...tab }) => {
  const { analysis, projectUuid, results, fieldColors } = tab;
  const labelOf = (residue: string) => results.residue_mapping?.[residue] || residue;

  return (
    <ResultsLayout
      {...tab}
      labelOf={labelOf}
      colorsTitle="B₁ Fields & Colors"
      reportPath={`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cest/report`}
      reportFileName={`cest_${analysis.analysis_uuid}_report.pdf`}
      hasShifts
      isCpmg={() => false}
      renderProfile={(key, residue, conditions) => {
        const shifts = conditions.map(set => ({
          conditions: set.label,
          ...residueShifts(residueAt(residue, set), picks[key], parameterConfig.residues?.[key]?.cs_a?.value),
        }));
        return (
          <div className="space-y-2">
            <ProfileHeading title={labelOf(key)} caption="Ground state CS_A (solid blue), excited state CS_B (dashed red), and normalized I/I₀ profiles">
              <ShiftChips shifts={shifts} />
            </ProfileHeading>
            <CestProfilePlot experiments={residue?.experiments ?? []} fieldColors={fieldColors} shifts={shifts} unitLabel={nucleusInfo.unitLabel} />
          </div>
        );
      }}
    />
  );
};
