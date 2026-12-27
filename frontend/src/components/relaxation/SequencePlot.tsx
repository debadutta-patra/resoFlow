import React from 'react';
import { formatEstimate, NOE_LIMIT, type Quantity, rateOf } from '../../lib/relaxationResults';
import { selectionRing } from '../analysis/selectionRing';
import Plot from '../Plot';
import type { PeakResult, RatePlotErrorType } from './types';

interface SequencePlotProps {
  /** The residues that are not left out. */
  peaks: PeakResult[];
  quantity: Quantity;
  selected: PeakResult | undefined;
  onSelect: (assignment: string) => void;
  color: string;
  errorType: RatePlotErrorType;
  height: number;
}

/** Rate or ratio against residue number; a click picks the residue. */
export const SequencePlot: React.FC<SequencePlotProps> = ({ peaks, quantity, selected, onSelect, color, errorType, height }) => {
  const shown = peaks.filter(p => p.res_num != null);
  const rates = shown.map(p => rateOf(p, errorType));
  const ring = shown.find(p => p.assignment === selected?.assignment);
  return (
    <div className="w-full" style={{ height }}>
      <Plot
        className="w-full h-full"
        data={[
          {
            x: shown.map(p => p.res_num),
            y: shown.map(p => p.rate),
            customdata: shown.map(p => p.assignment),
            error_y: {
              type: 'data',
              symmetric: false,
              array: rates.map(r => (r.bounds ? Math.max(0, r.bounds.high - r.value!) : 0)),
              arrayminus: rates.map(r => (r.bounds ? Math.max(0, r.value! - r.bounds.low) : 0)),
              visible: errorType !== 'none',
              color,
              thickness: 1.5,
              width: 3,
            },
            type: 'scatter',
            mode: 'markers',
            text: rates.map((r, i) => `<b>${shown[i].assignment}</b><br>${quantity.name}: ${formatEstimate(r, quantity.unit)}`),
            hoverinfo: 'text',
            marker: { color, size: 8, line: { color: '#ffffff', width: 1.2 } },
          },
          ...(ring ? [selectionRing(ring.res_num!, ring.rate)] : []),
        ]}
        layout={{
          xaxis: { title: 'Residue number' },
          yaxis: { title: quantity.unit ? `${quantity.name} (${quantity.unit})` : `${quantity.name} ratio` },
          margin: { l: 60, r: 20, t: 12, b: 42 },
          showlegend: false,
          hovermode: 'closest',
          ...(quantity.isRatio && {
            shapes: [{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: NOE_LIMIT, y1: NOE_LIMIT, line: { color: 'rgba(148, 163, 184, 0.9)', width: 1.2, dash: 'dash' } }],
          }),
        }}
        config={{ responsive: true, displayModeBar: 'hover', displaylogo: false, showTips: false }}
        onClick={(event: any) => {
          const assignment = event?.points?.find((p: any) => p.customdata)?.customdata;
          if (assignment) onSelect(assignment);
        }}
      />
    </div>
  );
};
