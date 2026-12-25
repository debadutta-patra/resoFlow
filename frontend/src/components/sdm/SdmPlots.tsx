import React from 'react';
import {
  correlationReference,
  errorEllipse,
  rigidRotorSweep,
  type CorrelationFit,
  type SdmResidue,
} from '../../lib/spectralDensity';
import Plot, { PLOT_COLORS } from '../Plot';
import { NoResiduesNotice } from './SdmParts';

export const ProfilePlots: React.FC<{ residues: SdmResidue[] }> = ({ residues }) => {
  if (residues.length === 0) return <NoResiduesNotice />;
  const x = residues.map((r) => r.res_num ?? 0);
  const panels: Array<[string, number[], number[], string]> = [
    ['J(0)', residues.map((r) => r.j0), residues.map((r) => r.j0_err), PLOT_COLORS.primary],
    ['J(ω_N)', residues.map((r) => r.j_wn), residues.map((r) => r.j_wn_err), PLOT_COLORS.success],
    ['J(0.87ω_H)', residues.map((r) => r.j_h), residues.map((r) => r.j_h_err), PLOT_COLORS.warning],
  ];
  return (
    <div className="space-y-4">
      {panels.map(([label, y, err, color]) => (
        <div key={label} className="h-[220px]">
          <Plot
            data={[
              {
                x,
                y,
                error_y: { type: 'data', array: err, visible: true, thickness: 1, width: 2 },
                type: 'scatter',
                mode: 'markers+lines',
                marker: { color, size: 6 },
                line: { color, width: 1 },
                name: label,
              },
            ]}
            layout={{
              margin: { l: 70, r: 20, b: 40, t: 24 },
              xaxis: { title: { text: 'Residue number' } },
              yaxis: { title: { text: `${label} (ns rad⁻¹)` } },
              showlegend: false,
            }}
          />
        </div>
      ))}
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
}> = ({ residues, omegaN, fit, tauCNs }) => {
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

  // Covariance rows/columns are ordered [J(0), J(wN), J_h]; the plot puts
  // J(wN) on x and J(0) on y, so the block is picked out accordingly.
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
            text: residues.map((r) => r.assignment),
            hovertemplate: '%{text}<br>J(0)=%{x:.3f}<br>J(ωN)=%{y:.4f}<extra></extra>',
            name: 'Residues',
          },
        ]}
        layout={{
          margin: { l: 70, r: 20, b: 50, t: 24 },
          annotations: tauCNs != null ? [{
            xref: 'paper', yref: 'paper', x: 0.02, y: 0.98,
            text: `<b>τm = ${tauCNs.toFixed(2)} ns</b>`,
            showarrow: false, font: { size: 12 }, align: 'left',
          }] : [],
          xaxis: { title: { text: 'J(0) (ns rad⁻¹)' }, rangemode: 'tozero' },
          yaxis: { title: { text: 'J(ω_N) (ns rad⁻¹)' }, rangemode: 'tozero' },
          legend: { orientation: 'h', y: -0.2 },
        }}
      />
    </div>
  );
};
