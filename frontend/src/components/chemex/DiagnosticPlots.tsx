import React from 'react';
import { type ResidueResult, residueR2, residueValue } from '../../lib/chemexResults';
import { STATE_A_COLOR, STATE_B_COLOR } from '../../lib/fieldColors';
import { sortSpinKeys } from '../../lib/parameterConfig';
import Plot, { PLOT_COLORS } from '../Plot';
import { SectionTitle } from '../analysis/SectionTitle';
import { sectionCls } from './styles';

interface DiagnosticPlotsProps {
  labelOf: (residue: string) => string;
  residues: Record<string, ResidueResult>;
  /** False where only the size of Δω is known. */
  signedShift: boolean;
}

const XAXIS = { title: 'Residue', tickangle: -45 };
const MARGIN = { l: 55, r: 25, t: 15, b: 70 };

const Panel: React.FC<{ title: string; accent: string; data: any[]; layout: any }> = ({ title, accent, data, layout }) => (
  <div className={`${sectionCls} min-w-0`}>
    <SectionTitle accent={accent}>{title}</SectionTitle>
    <Plot
      data={data}
      layout={{ xaxis: XAXIS, margin: MARGIN, height: 320, ...layout }}
      style={{ width: '100%' }}
      config={{ responsive: true, displayModeBar: false }}
    />
  </div>
);

const level = (y: number) => ({ type: 'line', x0: 0, x1: 1, xref: 'paper', y0: y, y1: y, line: { color: '#94a3b8', width: 1.2, dash: 'dash' } });

/** Fit quality, R₂ and shift differences over the sequence. */
export const DiagnosticPlots: React.FC<DiagnosticPlotsProps> = ({ labelOf, residues, signedShift }) => {
  const keys = sortSpinKeys(Object.keys(residues));
  const labels = keys.map(labelOf);
  const points = (values: Array<{ value?: number; stderr?: number }>, name: string, color: string, marker: object = {}) => ({
    x: labels,
    y: values.map(v => v.value ?? null),
    error_y: { type: 'data', array: values.map(v => v.stderr ?? 0), visible: true, color },
    type: 'scatter',
    mode: 'markers',
    marker: { size: 9, color, opacity: 0.85, line: { width: 1, color: '#fff' }, ...marker },
    name,
  });
  const shifts = keys.map(k => residueValue(residues[k], 'dw_ab'));
  /** A size has no use for the axis below zero, where the error bars of undetermined shifts would take it. */
  const largest = Math.max(0, ...shifts.map(s => Math.abs(s.value ?? 0)));
  const dwName = signedShift ? 'Δω' : '|Δω|';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <Panel
        title="Reduced χ² vs Residue"
        accent="bg-blue-500"
        data={[points(keys.map(k => ({ value: residueValue(residues[k], 'chi2_red').value })), 'Reduced χ²', PLOT_COLORS.primary)]}
        layout={{ yaxis: { title: 'Reduced χ²', rangemode: 'tozero' }, shapes: [level(1)] }}
      />
      <Panel
        title="R₂ (s⁻¹) vs Residue"
        accent="bg-emerald-500"
        data={[
          points(keys.map(k => residueR2(residues[k], 'a')), 'R2A (Ground)', STATE_A_COLOR),
          points(keys.map(k => residueR2(residues[k], 'b')), 'R2B (Excited)', STATE_B_COLOR, { symbol: 'diamond-open', line: { width: 1.5, color: STATE_B_COLOR } }),
        ]}
        layout={{ yaxis: { title: 'R₂ (s⁻¹)', rangemode: 'tozero' }, legend: { orientation: 'h', y: -0.35, x: 0.5, xanchor: 'center' } }}
      />
      <Panel
        title={`${dwName} (ppm) vs Residue`}
        accent="bg-purple-500"
        data={[points(signedShift ? shifts : shifts.map(s => ({ ...s, value: s.value == null ? undefined : Math.abs(s.value) })), dwName, '#9333ea')]}
        layout={{ yaxis: { title: `${dwName} (ppm)`, zeroline: false, ...(!signedShift && largest > 0 && { range: [-0.03 * largest, 1.1 * largest] }) }, shapes: [level(0)] }}
      />
    </div>
  );
};
