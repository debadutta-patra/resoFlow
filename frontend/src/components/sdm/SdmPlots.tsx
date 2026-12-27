import React from 'react';
import {
  correlationReference,
  errorEllipse,
  rigidRotorSweep,
  type CorrelationFit,
  type SdmResidue,
} from '../../lib/spectralDensity';
import { fieldColorAt } from '../../lib/fieldColors';
import { selectionRing } from '../analysis/selectionRing';
import Plot, { PLOT_COLORS } from '../Plot';
import { NoResiduesNotice } from './SdmParts';

interface SelectionProps {
  /** Assignment of the chosen residue, marked with a ring. */
  selected?: string;
  onSelect?: (assignment: string) => void;
}

const selectClicked = (onSelect: SelectionProps['onSelect']) => (event: any) => {
  const assignment = event?.points?.find((p: any) => p.customdata)?.customdata;
  if (assignment) onSelect?.(assignment);
};

/** The three densities above each other, on one residue axis. */
export const ProfilePlots: React.FC<{ residues: SdmResidue[] } & SelectionProps> = ({ residues, selected, onSelect }) => {
  const numbered = residues.filter(r => r.res_num != null);
  if (numbered.length === 0) return <NoResiduesNotice />;
  const chosen = numbered.find(r => r.assignment === selected);
  const panels = [
    { title: 'J(0)', value: 'j0', error: 'j0_err', yaxis: 'y', domain: [0.7, 1] },
    { title: 'J(ω<sub>N</sub>)', value: 'j_wn', error: 'j_wn_err', yaxis: 'y2', domain: [0.35, 0.65] },
    { title: 'J(0.87ω<sub>H</sub>)', value: 'j_h', error: 'j_h_err', yaxis: 'y3', domain: [0, 0.3] },
  ] as const;
  return (
    <div className="w-full" style={{ height: '560px' }}>
      <Plot
        className="w-full h-full"
        data={panels.flatMap(({ title, value, error, yaxis }, i) => {
          const color = fieldColorAt(i);
          return [
            {
              x: numbered.map(r => r.res_num),
              y: numbered.map(r => r[value]),
              customdata: numbered.map(r => r.assignment),
              error_y: { type: 'data', array: numbered.map(r => r[error]), visible: true, color, thickness: 1.5, width: 3 },
              yaxis,
              type: 'scatter',
              mode: 'markers',
              marker: { color, size: 7, line: { width: 1.2, color: '#ffffff' } },
              hovertemplate: `<b>%{customdata}</b><br>${title}: %{y:.4g} ± %{error_y.array:.2g} ns rad⁻¹<extra></extra>`,
            },
            ...(chosen ? [selectionRing(chosen.res_num!, chosen[value], { yaxis })] : []),
          ];
        })}
        layout={{
          xaxis: { title: 'Residue number', anchor: 'y3' },
          ...Object.fromEntries(panels.map(({ title, yaxis, domain }) => [yaxis.replace('y', 'yaxis'), { title, domain }])),
          margin: { l: 64, r: 20, t: 12, b: 42 },
          showlegend: false,
          hovermode: 'closest',
        }}
        config={{ responsive: true, displayModeBar: 'hover', displaylogo: false, showTips: false }}
        onClick={selectClicked(onSelect)}
      />
    </div>
  );
};

export const CorrelationPlot: React.FC<{
  residues: SdmResidue[];
  omegaN: number;
  /** The server's least-squares fit; the line tau_m is derived from. */
  fit: CorrelationFit | null;
  /** The server's tau_m. Not recomputed here: two derivations of the same
      quantity in one app will disagree, and the server's is the one the
      report and the CSV carry. */
  tauCNs: number | null;
} & SelectionProps> = ({ residues, omegaN, fit, tauCNs, selected, onSelect }) => {
  // Math.min of an empty list is Infinity, which would poison the axis
  // bounds and the rigid-rotor curve.
  if (residues.length === 0) return <NoResiduesNotice />;
  const j0 = residues.map((r) => r.j0);
  const jwn = residues.map((r) => r.j_wn);
  // J(0) on x, J(wN) on y -- the conventional orientation, in which
  // exchange displaces a residue horizontally along the axis it contaminates.
  const j0Max = Math.max(...j0) * 1.2;
  const sweep = rigidRotorSweep(omegaN, j0Max);

  const reference = correlationReference(fit, j0Max);
  const chosen = residues.find((r) => r.assignment === selected);

  // Covariance is ordered [J(0), J(wN), J_h], which is already the (x, y)
  // order now that J(0) is on the abscissa.
  const ellipses = residues.map((r) => {
    const c = r.covariance ?? [];
    const cJ0 = c?.[0]?.[0] ?? 0;
    const cJwn = c?.[1]?.[1] ?? 0;
    const cCross = c?.[0]?.[1] ?? 0;
    return errorEllipse(r.j0, r.j_wn, cJ0, cJwn, cCross, 1, 40);
  });

  return (
    <div className="h-[440px]">
      <Plot
        data={[
          ...ellipses.map((e) => ({
            x: e.x,
            y: e.y,
            type: 'scatter' as const,
            mode: 'lines' as const,
            line: { color: PLOT_COLORS.primary, width: 1 },
            opacity: 0.35,
            hoverinfo: 'skip' as const,
            showlegend: false,
          })),
          {
            x: sweep.j0,
            y: sweep.jwn,
            type: 'scatter',
            mode: 'lines',
            line: { color: PLOT_COLORS.neutral, width: 2, dash: 'dash' },
            name: 'Rigid rotor (τc sweep)',
          },
          ...(reference.fit
            ? [{
                x: reference.fit.j0,
                y: reference.fit.jwn,
                type: 'scatter' as const,
                mode: 'lines' as const,
                line: { color: PLOT_COLORS.warning, width: 2 },
                name: reference.fit.label,
              }]
            : []),
          {
            x: j0,
            y: jwn,
            type: 'scatter',
            mode: 'markers',
            marker: { color: PLOT_COLORS.primary, size: 7 },
            customdata: residues.map((r) => r.assignment),
            hovertemplate: '%{customdata}<br>J(0)=%{x:.3f}<br>J(ωN)=%{y:.4f}<extra></extra>',
            name: 'Residues',
          },
          ...(chosen ? [selectionRing(chosen.j0, chosen.j_wn)] : []),
        ]}
        layout={{
          margin: { l: 70, r: 20, b: 50, t: 24 },
          annotations: tauCNs != null ? [{
            xref: 'paper', yref: 'paper', x: 0.02, y: 0.98,
            text: `<b>τm = ${tauCNs.toFixed(2)} ns</b>`,
            showarrow: false, font: { size: 12 }, align: 'left',
          }] : [],
          xaxis: { title: 'J(0) (ns rad⁻¹)', rangemode: 'tozero' },
          yaxis: { title: 'J(ω<sub>N</sub>) (ns rad⁻¹)', rangemode: 'tozero' },
          legend: { orientation: 'h', y: -0.2 },
          hovermode: 'closest',
        }}
        config={{ responsive: true, displayModeBar: 'hover', displaylogo: false, showTips: false }}
        onClick={selectClicked(onSelect)}
      />
    </div>
  );
};
