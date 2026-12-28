import React from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { fieldRates, residueAt, type ResidueResult, residueR2, residueValue } from '../../lib/chemexResults';
import { atConditions, type ConditionSet } from '../../lib/conditions';
import type { CpmgDiagnosticsResult, DiagnosticWarning } from '../../lib/cpmgDiagnostics';
import { fieldColorAt, staticFieldOf } from '../../lib/fieldColors';
import { sortSpinKeys } from '../../lib/parameterConfig';
import { formatUncertainty } from '../../lib/uncertaintyFormatter';
import { DispersionPlot } from '../chemex/DispersionPlot';
import { DwChip, ProfileHeading, SeriesChip } from '../analysis/ProfileHeading';
import { SectionTitle } from '../analysis/SectionTitle';
import { ResultsLayout, type ResultsTabProps } from '../chemex/ResultsLayout';
import { sectionCls } from '../chemex/styles';
import Plot, { PLOT_COLORS } from '../Plot';

interface CpmgResultsTabProps extends ResultsTabProps {
  residueMapping: Record<string, string>;
  diagnostics?: CpmgDiagnosticsResult;
}

const SEVERITY: Record<DiagnosticWarning['severity'], { Icon: typeof Info; box: string; icon: string }> = {
  error: {
    Icon: AlertCircle,
    box: 'bg-red-50 border-red-200 text-red-800 dark:bg-red-950/40 dark:border-red-900 dark:text-red-500',
    icon: 'text-red-600 dark:text-red-500',
  },
  warning: {
    Icon: AlertTriangle,
    box: 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-900/40 dark:border-amber-900 dark:text-amber-400',
    icon: 'text-amber-800 dark:text-amber-700',
  },
  info: {
    Icon: Info,
    box: 'bg-blue-50 border-blue-200 text-blue-800 dark:bg-blue-950/40 dark:border-blue-900 dark:text-blue-500',
    icon: 'text-blue-700 dark:text-blue-500',
  },
};

/** What the data can and cannot tell about the exchange. */
const Diagnostics = ({ warnings }: { warnings: DiagnosticWarning[] }) => (
  <div className="space-y-2">
    {warnings.map(w => {
      const { Icon, box, icon } = SEVERITY[w.severity];
      return (
        <div key={w.code} className={`p-3.5 rounded-xl border flex items-start gap-3 text-xs ${box}`}>
          <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${icon}`} />
          <div>
            <span className="font-bold block">{w.title}</span>
            <p className="text-slate-900 dark:text-slate-200 mt-0.5">{w.message}</p>
          </div>
        </div>
      );
    })}
  </div>
);

interface KineticCorrelationProps {
  residues: Record<string, ResidueResult>;
  globals: Record<string, any>;
  conditions: ConditionSet[];
  labelOf: (residue: string) => string;
}

/** k_ex against p_b: one point for a global fit, one per residue when they were fitted on their own. */
const KineticCorrelation: React.FC<KineticCorrelationProps> = ({ residues, globals, conditions, labelOf }) => {
  const isDark = useTheme().theme === 'dark';
  const keys = sortSpinKeys(Object.keys(residues));
  const kinetic = (key: string, name: 'pb' | 'kex_ab', set: ConditionSet) =>
    residueValue(residueAt(residues[key], set), name).value ?? residueValue({ parameters: atConditions(globals, set) }, name).value;
  return (
    <div className={sectionCls}>
      <SectionTitle accent="bg-indigo-500">Kinetic Correlation (k_ex vs p_b)</SectionTitle>
      <Plot
        data={conditions.map((set, i) => ({
          x: keys.map(k => {
            const pb = kinetic(k, 'pb', set);
            return pb == null ? null : pb * 100;
          }),
          y: keys.map(k => kinetic(k, 'kex_ab', set) ?? null),
          text: keys.map(labelOf),
          type: 'scatter',
          mode: 'markers+text',
          marker: { size: 11, color: i === 0 ? PLOT_COLORS.primary : fieldColorAt(i), opacity: 0.65, line: { width: 1, color: 'white' } },
          textposition: 'top center',
          textfont: { size: 9, color: isDark ? '#94a3b8' : '#64748b' },
          name: set.label || 'Residues',
        }))}
        layout={{
          xaxis: { title: 'Excited Population p_b (%)' },
          yaxis: { title: 'Exchange Rate k_ex (s⁻¹)', type: 'linear' },
          margin: { l: 70, r: 30, t: 30, b: 60 },
          height: 420,
          hovermode: 'closest',
        }}
        style={{ width: '100%' }}
        config={{ responsive: true, displayModeBar: false }}
      />
    </div>
  );
};

/** Results of a CPMG fit: the shared layout around the dispersion of the chosen residue. */
export const CpmgResultsTab: React.FC<CpmgResultsTabProps> = ({ residueMapping, diagnostics, ...tab }) => {
  const { analysis, projectUuid, results, fieldColors } = tab;
  const labelOf = (residue: string) => results.residue_mapping?.[residue] || residueMapping[residue] || residue;

  /** R₂ without exchange at every field, or the one value there is. */
  const rateChips = (residue: ResidueResult | undefined) => {
    const rates = fieldRates(residue);
    if (rates.length === 0) {
      const { value, stderr } = residueR2(residue);
      return value != null && <SeriesChip color={fieldColorAt(0)}>R₂,₀: {formatUncertainty(value, stderr, { unit: 's⁻¹' }).formatted}</SeriesChip>;
    }
    return rates.map(({ field, value, stderr }, i) => {
      const label = Object.keys(fieldColors).find(l => staticFieldOf(l) === field);
      return (
        <SeriesChip key={field} color={label ? fieldColors[label] : fieldColorAt(i)}>
          R₂,₀ {field} MHz: {formatUncertainty(value, stderr, { unit: 's⁻¹' }).formatted}
        </SeriesChip>
      );
    });
  };

  const valueChips = (residue: ResidueResult | undefined) => {
    const dw = residueValue(residue, 'dw_ab');
    return (
      <>
        {rateChips(residue)}
        {dw.value != null && <DwChip>|Δω|: {formatUncertainty(Math.abs(dw.value), dw.stderr, { unit: 'ppm' }).formatted}</DwChip>}
      </>
    );
  };

  return (
    <ResultsLayout
      {...tab}
      labelOf={labelOf}
      colorsTitle="B₀ Fields & Colors"
      reportPath={`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/cpmg/report`}
      reportFileName={`cpmg_${analysis.analysis_uuid}_report.pdf`}
      hasShifts={false}
      isCpmg={() => true}
      notices={!!diagnostics?.warnings.length && <Diagnostics warnings={diagnostics.warnings} />}
      renderProfile={(key, residue, conditions) => {
        return (
          <div className="space-y-2">
            <ProfileHeading title={labelOf(key)} caption="CPMG dispersion (R₂,eff vs ν_CPMG) at every field, with measured points and fitted curves">
              {conditions.length === 1 ? valueChips(residueAt(residue, conditions[0])) : (
                <div className="space-y-1">
                  {conditions.map(set => (
                    <div key={set.label} className="flex items-center gap-2 flex-wrap">
                      <span className="font-sans font-semibold text-slate-900 dark:text-slate-200">{set.label}</span>
                      {valueChips(residueAt(residue, set))}
                    </div>
                  ))}
                </div>
              )}
            </ProfileHeading>
            <DispersionPlot experiments={residue?.experiments ?? []} fieldColors={fieldColors} />
          </div>
        );
      }}
      extraPlots={(residues, globals, conditions) => <KineticCorrelation residues={residues} globals={globals} conditions={conditions} labelOf={labelOf} />}
    />
  );
};
