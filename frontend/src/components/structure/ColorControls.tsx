/**
 * Colour controls: palette, direction, and the value range.
 *
 * The gradient preview is drawn with the same resolver the 3D view uses, so
 * what is shown here is exactly what the viewer renders.
 */

import React, { useMemo } from 'react';
import type { MappedResidue, RangeMode, ViewerSettings } from '../../lib/structureViewer';
import {
  PALETTE_OPTIONS,
  getColorForValue,
  formatRangeBound,
  resolveColorSpec,
  resolvePalette,
} from '../../lib/structureViewer';

interface ColorControlsProps {
  settings: ViewerSettings;
  residues: MappedResidue[];
  onPaletteChange: (palette: string) => void;
  onReverseChange: (reverse: boolean) => void;
  onRangeModeChange: (mode: RangeMode) => void;
  onManualRangeChange: (min: number | null, max: number | null) => void;
  onScaleChange: (scale: 'linear' | 'log') => void;
  onNoDataStyleChange: (style: 'thin_grey' | 'hidden') => void;
}

export const ColorControls: React.FC<ColorControlsProps> = ({
  settings,
  residues,
  onPaletteChange,
  onReverseChange,
  onRangeModeChange,
  onManualRangeChange,
  onScaleChange,
  onNoDataStyleChange,
}) => {
  const spec = useMemo(() => resolveColorSpec(residues, settings), [residues, settings]);

  const gradient = useMemo(
    () =>
      'linear-gradient(90deg, ' +
      [0, 0.25, 0.5, 0.75, 1]
        .map(t => getColorForValue(t, spec.palette, spec.diverging))
        .join(', ') +
      ')',
    [spec.palette, spec.diverging]
  );

  // Advisory only: the chosen palette is always what gets drawn.
  const neutralMidpoint = resolvePalette(settings.palette).diverging;
  // A log scale colours by magnitude, so its range has no zero to centre on.
  const centredOnZero = settings.transform === 'signed' && settings.scale !== 'log';

  const manual = settings.range_mode === 'manual';
  const parseNumber = (raw: string): number | null => {
    if (raw.trim() === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  };

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Colour</h3>
        <span className="text-xs text-slate-900 dark:text-slate-200 font-mono">
          {formatRangeBound(spec.range.min, spec.range.log)} … {formatRangeBound(spec.range.max, spec.range.log)}
        </span>
      </div>

      {/* Palette */}
      <div>
        <label
          htmlFor="structure-palette"
          className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
        >
          Palette
        </label>
        <select
          id="structure-palette"
          value={settings.palette}
          onChange={e => onPaletteChange(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
        >
          {PALETTE_OPTIONS.map(option => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {centredOnZero && !neutralMidpoint && (
          <p className="mt-1 text-xs text-slate-900 dark:text-slate-200">
            This palette is sequential, so zero is mid-ramp but has no neutral colour. Pick
            Blue&nbsp;–&nbsp;white&nbsp;–&nbsp;red or Red&nbsp;–&nbsp;white&nbsp;–&nbsp;blue to put
            white at zero.
          </p>
        )}
      </div>

      {/* Preview */}
      <div
        aria-hidden="true"
        className="h-4 w-full rounded border border-slate-200 dark:border-slate-700"
        style={{ background: gradient }}
      />

      {/* Reverse */}
      <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-200 cursor-pointer">
        <input
          type="checkbox"
          checked={settings.reverse}
          onChange={e => onReverseChange(e.target.checked)}
          className="w-4 h-4 rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
        />
        Reverse palette direction
      </label>

      {/* Range */}
      <div>
        <label
          htmlFor="structure-range-mode"
          className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
        >
          Value range
        </label>
        <select
          id="structure-range-mode"
          value={settings.range_mode}
          onChange={e => onRangeModeChange(e.target.value as RangeMode)}
          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
        >
          <option value="auto">Auto (data min/max)</option>
          <option value="symmetric">Symmetric about zero</option>
          <option value="manual">Manual</option>
        </select>

        {manual && (
          <div className="mt-2 flex items-center gap-2">
            <input
              type="number"
              aria-label="Manual minimum"
              value={settings.manual_min ?? ''}
              onChange={e => onManualRangeChange(parseNumber(e.target.value), settings.manual_max)}
              placeholder="min"
              className="w-full px-2 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
            />
            <span className="text-slate-900 dark:text-slate-200">–</span>
            <input
              type="number"
              aria-label="Manual maximum"
              value={settings.manual_max ?? ''}
              onChange={e => onManualRangeChange(settings.manual_min, parseNumber(e.target.value))}
              placeholder="max"
              className="w-full px-2 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
            />
          </div>
        )}
        <p className="mt-1 text-xs text-slate-900 dark:text-slate-200">
          {centredOnZero
            ? 'A signed metric is centred on zero so positive and negative shifts stay comparable.'
            : 'Range covers the plotted magnitudes.'}
        </p>
      </div>

      {/* Scale */}
      <div>
        <label
          htmlFor="structure-scale"
          className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
        >
          Scale
        </label>
        <select
          id="structure-scale"
          value={settings.scale === 'log' ? 'log' : 'linear'}
          onChange={e => onScaleChange(e.target.value as 'linear' | 'log')}
          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
        >
          <option value="linear">Linear</option>
          <option value="log">Logarithmic (magnitude)</option>
        </select>
        {settings.scale === 'log' && (
          <p className="mt-1 text-xs text-slate-900 dark:text-slate-200">
            A log scale plots magnitudes, so a signed metric loses its sign here.
          </p>
        )}
      </div>

      {/* No-data visibility */}
      <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-200 cursor-pointer">
        <input
          type="checkbox"
          checked={settings.no_data_style !== 'hidden'}
          onChange={e => onNoDataStyleChange(e.target.checked ? 'thin_grey' : 'hidden')}
          className="w-4 h-4 rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
        />
        Show residues without data
      </label>
    </div>
  );
};

export default ColorControls;
