/**
 * Hover card for a residue in the 3D view.
 *
 * Shows the value with its error, the fit status and the probe, and links to
 * the analysis that produced it. Appears while hovering (hovered residue wins)
 * and stays visible for the selected residue after a click.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import {
  STATUS_COLORS,
  STATUS_LABELS,
  type MappedResidue,
} from '../../lib/structureViewer';

interface ResidueHoverCardProps {
  residue: MappedResidue;
  metricLabel: string;
  metricUnit: string;
  /** Link to the analysis, or null when no source is selected. */
  analysisHref: string | null;
  /** True while the pointer is over the residue rather than pinned. */
  hovered: boolean;
}

function formatValue(residue: MappedResidue, unit: string): string {
  if (residue.status !== 'ok' || residue.value === null) return '—';
  const value = residue.value.toFixed(3);
  const error = residue.error !== null ? ` ± ${residue.error.toFixed(3)}` : '';
  return `${value}${error}${unit ? ` ${unit}` : ''}`;
}

export const ResidueHoverCard: React.FC<ResidueHoverCardProps> = ({
  residue,
  metricLabel,
  metricUnit,
  analysisHref,
  hovered,
}) => {
  const statusColour =
    residue.status === 'ok' ? '#059669' : STATUS_COLORS[residue.status];

  return (
    <div
      className={[
        'pointer-events-auto rounded-lg border bg-white/95 dark:bg-slate-900/95 px-3 py-2 text-xs',
        'border-slate-200 dark:border-slate-700 w-56',
        // A pinned card (after a click) sits a little flatter than a hover.
        hovered ? 'shadow-lg' : 'shadow-sm',
      ].join(' ')}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono font-semibold text-slate-900 dark:text-white">
          {residue.nmr_key}
        </span>
        <span className="text-slate-500 dark:text-slate-400">
          {residue.struct_res_name}
          {residue.struct_ins_code ? ` ${residue.struct_ins_code}` : ''} · chain {residue.chain}{' '}
          {residue.struct_res_num}
        </span>
      </div>

      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span className="text-slate-600 dark:text-slate-300">{metricLabel}</span>
        <span className="font-mono text-slate-900 dark:text-white">
          {formatValue(residue, metricUnit)}
        </span>
      </div>

      <div className="mt-1 flex items-center gap-2">
        <span
          className="inline-flex items-center gap-1 text-[11px] font-medium"
          style={{ color: statusColour }}
        >
          <span
            aria-hidden="true"
            className="inline-block w-2 h-2 rounded-full"
            style={{ backgroundColor: statusColour }}
          />
          {STATUS_LABELS[residue.status]}
        </span>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          probe {residue.probe}
        </span>
      </div>

      {analysisHref && (
        <Link
          to={analysisHref}
          className="mt-1 inline-block text-[11px] text-indigo-700 dark:text-indigo-400 hover:underline"
        >
          Open analysis →
        </Link>
      )}
    </div>
  );
};

export default ResidueHoverCard;
