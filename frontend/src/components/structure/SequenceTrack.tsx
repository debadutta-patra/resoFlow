/**
 * Sequence track coloured by the metric.
 *
 * A compact strip under the 3D view: one cell per residue position, coloured
 * with the same resolver as the structure and the bar chart, so coverage and
 * outliers read at a glance. Hovering or clicking a cell drives the shared
 * selection state.
 */

import React, { useMemo } from 'react';
import {
  resolveColorSpec,
  statusColor,
  statusColorsFromSettings,
  type MappedResidue,
  type ViewerSettings,
} from '../../lib/structureViewer';
import { buildSequenceTrack, trackRange, type TrackCell } from '../../lib/sequenceTrack';

interface SequenceTrackProps {
  residues: MappedResidue[];
  settings: ViewerSettings;
  chain: string;
  /** Chain range from the structure file, so gaps are visible. */
  chainAuthRange?: number[];
  highlightedResidue?: MappedResidue | null;
  selectedResidue?: MappedResidue | null;
  onHover?: (residue: MappedResidue | null) => void;
  onClick?: (residue: MappedResidue | null) => void;
}

const UNASSIGNED_COLOR = '#e2e8f0';
const CELL_WIDTH = 4;

function cellColor(
  cell: TrackCell,
  colorFor: (value: number) => string,
  statusColors: Record<'failed' | 'no_data' | 'missing', string>
): string {
  if (cell.state === 'unassigned') return UNASSIGNED_COLOR;
  if (cell.state === 'ok' && cell.residue?.value !== null && cell.residue?.value !== undefined) {
    return colorFor(cell.residue.value);
  }
  return statusColor(cell.state as Exclude<TrackCell['state'], 'unassigned'>, statusColors);
}

export const SequenceTrack: React.FC<SequenceTrackProps> = ({
  residues,
  settings,
  chain,
  chainAuthRange,
  highlightedResidue,
  selectedResidue,
  onHover,
  onClick,
}) => {
  const range = useMemo(
    () => trackRange(residues, chain, chainAuthRange),
    [residues, chain, chainAuthRange]
  );
  const cells = useMemo(
    () => buildSequenceTrack(residues, chain, range),
    [residues, chain, range]
  );
  const colorSpec = useMemo(() => resolveColorSpec(residues, settings), [residues, settings]);
  const statusColors = useMemo(() => statusColorsFromSettings(settings), [settings]);

  if (cells.length === 0) return null;

  const highlightKey = highlightedResidue
    ? `${highlightedResidue.chain}|${highlightedResidue.struct_res_num}`
    : null;
  const selectedKey = selectedResidue
    ? `${selectedResidue.chain}|${selectedResidue.struct_res_num}`
    : null;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span className="font-medium">Sequence · chain {chain}</span>
        <span className="font-mono">
          {cells[0].position} – {cells[cells.length - 1].position} ({cells.length})
        </span>
      </div>

      <div
        className="flex h-5 w-full overflow-x-auto rounded-sm border border-slate-200 dark:border-slate-700"
        role="group"
        aria-label="Sequence track coloured by the metric"
        onMouseLeave={() => onHover?.(null)}
      >
        {cells.map(cell => {
          const key = cell.residue ? `${cell.residue.chain}|${cell.position}` : null;
          const isSelected = selectedKey !== null && selectedKey === key;
          const isHighlighted = highlightKey !== null && highlightKey === key;
          return (
            <button
              key={cell.position}
              type="button"
              title={
                cell.residue
                  ? `${cell.residue.nmr_key} · ${cell.residue.struct_res_name} ${cell.position}`
                  : `${cell.position} · not assigned`
              }
              aria-label={
                cell.residue
                  ? `residue ${cell.position} ${cell.residue.nmr_key}`
                  : `residue ${cell.position} not assigned`
              }
              data-state={cell.state}
              data-selected={isSelected ? 'true' : 'false'}
              onMouseEnter={() => onHover?.(cell.residue)}
              onClick={() => onClick?.(cell.residue)}
              className={[
                'h-full flex-none transition-colors',
                isSelected ? 'outline outline-2 outline-red-500 -outline-offset-2' : '',
                !isSelected && isHighlighted ? 'outline outline-1 outline-indigo-500' : '',
              ].join(' ')}
              style={{
                width: CELL_WIDTH,
                backgroundColor: cellColor(cell, colorSpec.colorFor, statusColors),
                cursor: cell.residue ? 'pointer' : 'default',
              }}
            />
          );
        })}
      </div>
    </div>
  );
};

export default SequenceTrack;
