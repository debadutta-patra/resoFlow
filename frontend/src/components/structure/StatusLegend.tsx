/**
 * Residue-state legend.
 *
 * Every view that shows residues can show one of four states; this component
 * keeps the wording and colours identical in the chart, the table and (later)
 * the 3D overlay.
 */

import React from 'react';
import { STATUS_COLORS, STATUS_LABELS, type ResidueStatus } from '../../lib/structureViewer';

const STATES: ResidueStatus[] = ['failed', 'no_data', 'missing'];

interface StatusLegendProps {
  className?: string;
  /** States to show; defaults to all non-ok states. */
  only?: ResidueStatus[];
}

export const StatusLegend: React.FC<StatusLegendProps> = ({ className, only }) => {
  const states = only ?? STATES;

  return (
    <div className={['flex flex-wrap items-center gap-3 text-xs text-slate-900 dark:text-slate-200', className].filter(Boolean).join(' ')}>
      {states.map(state => (
        <span key={state} className="inline-flex items-center gap-1">
          <span
            aria-hidden="true"
            className="inline-block w-3 h-3 rounded-sm"
            style={{ backgroundColor: STATUS_COLORS[state as Exclude<ResidueStatus, 'ok'>] }}
          />
          {STATUS_LABELS[state]}
        </span>
      ))}
    </div>
  );
};

export default StatusLegend;
