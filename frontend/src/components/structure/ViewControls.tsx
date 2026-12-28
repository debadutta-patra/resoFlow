/**
 * View controls: how the model is drawn and how the scene is rendered.
 *
 * Everything here is part of the ViewSpec, so it is saved with the project and
 * reproduced by the exporters.
 */

import React from 'react';
import type { ViewSpec } from '../../lib/viewSpec';
import type { BaseRepresentation, DataMode, BackgroundMode } from '../../lib/viewSpec';

interface ViewControlsProps {
  viewSpec: ViewSpec;
  onRepresentationChange: (patch: Partial<ViewSpec['representation']>) => void;
  onSceneChange: (patch: Partial<ViewSpec['scene']>) => void;
  /** Store the camera currently shown in the viewer. */
  onRememberCamera: () => void;
  /** Re-frame the scene and forget the stored camera. */
  onResetCamera: () => void;
  onHighlightChange: (patch: Partial<ViewSpec['highlight']>) => void;
}

const BASES: Array<{ value: BaseRepresentation; label: string }> = [
  { value: 'putty', label: 'Putty (width = value)' },
  { value: 'cartoon', label: 'Cartoon' },
  { value: 'ribbon', label: 'Ribbon (slim cartoon)' },
  { value: 'surface', label: 'Surface' },
];

const DATA_MODES: Array<{ value: DataMode; label: string }> = [
  { value: 'width_and_color', label: 'Colour and width' },
  { value: 'color_only', label: 'Colour only' },
];

const BACKGROUNDS: Array<{ value: BackgroundMode; label: string }> = [
  { value: 'theme', label: 'Match app theme' },
  { value: 'white', label: 'White' },
  { value: 'black', label: 'Black' },
];

export const ViewControls: React.FC<ViewControlsProps> = ({
  viewSpec,
  onRepresentationChange,
  onSceneChange,
  onRememberCamera,
  onResetCamera,
  onHighlightChange,
}) => {
  const { representation, scene } = viewSpec;
  // Width cannot be encoded on a surface, and a colour-only view must not vary
  // thickness with the metric.
  const widthDisabled = representation.base === 'surface';
  const minWidthDisabled = widthDisabled || representation.data_mode === 'color_only';
  const minWidthPercent = Math.round(representation.min_width * 100);
  const minWidthText = minWidthPercent === 0 ? 'Default' : `${minWidthPercent}%`;

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-4">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Representation</h3>

      {/* Base representation */}
      <div>
        <label
          htmlFor="structure-base"
          className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
        >
          Base
        </label>
        <select
          id="structure-base"
          value={representation.base}
          onChange={e => onRepresentationChange({ base: e.target.value as BaseRepresentation })}
          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
        >
          {BASES.map(option => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {/* How the metric is encoded */}
      <div>
        <label
          htmlFor="structure-data-mode"
          className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
        >
          Encode the metric by
        </label>
        <select
          id="structure-data-mode"
          value={representation.data_mode}
          disabled={widthDisabled}
          onChange={e => onRepresentationChange({ data_mode: e.target.value as DataMode })}
          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
        >
          {DATA_MODES.map(option => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {widthDisabled && (
          <p className="mt-1 text-xs text-slate-900 dark:text-slate-200">
            A surface has no thickness to vary; colour carries the metric.
          </p>
        )}
      </div>

      {/* Minimum thickness */}
      <div>
        <div className="flex items-baseline justify-between mb-1 text-xs font-medium text-slate-900 dark:text-slate-200">
          <label htmlFor="structure-min-width">Minimum thickness</label>
          <span className="font-mono">{minWidthText}</span>
        </div>
        <input
          id="structure-min-width"
          type="range"
          min={0}
          max={100}
          step={5}
          value={minWidthPercent}
          disabled={minWidthDisabled}
          aria-valuetext={minWidthText}
          aria-describedby="structure-min-width-hint"
          onChange={e => onRepresentationChange({ min_width: Number(e.target.value) / 100 })}
          className="w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-slate-200 dark:bg-slate-700 accent-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <p id="structure-min-width-hint" className="mt-1 text-xs text-slate-900 dark:text-slate-200">
          {minWidthDisabled
            ? 'Only used when the metric sets the width.'
            : 'Share of the thickest part. Residues without data get at least this thickness too.'}
        </p>
      </div>

      {/* Probe spheres */}
      <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-200 cursor-pointer">
        <input
          type="checkbox"
          checked={representation.probe_spheres}
          onChange={e => onRepresentationChange({ probe_spheres: e.target.checked })}
          className="w-4 h-4 rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
        />
        Sphere on the probe atom (backbone N)
      </label>

      {/* Sidechains */}
      <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-200 cursor-pointer">
        <input
          type="checkbox"
          checked={representation.show_sidechains}
          onChange={e => onRepresentationChange({ show_sidechains: e.target.checked })}
          className="w-4 h-4 rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
        />
        Show sidechains as sticks
      </label>

      <div className="border-t border-slate-200 dark:border-slate-700 pt-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Highlight</h3>

        <div>
          <label
            htmlFor="structure-threshold"
            className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
          >
            Highlight residues above
          </label>
          <input
            id="structure-threshold"
            type="number"
            value={viewSpec.highlight.threshold ?? ''}
            onChange={e => {
              const raw = e.target.value.trim();
              const parsed = raw === '' ? null : Number(raw);
              onHighlightChange({
                threshold: parsed !== null && Number.isFinite(parsed) ? parsed : null,
              });
            }}
            placeholder="off"
            className="w-32 px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
          />
          <p className="mt-1 text-xs text-slate-900 dark:text-slate-200">
            A signed metric compares |value|, so a threshold catches both directions.
          </p>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={viewSpec.highlight.label_residues}
            onChange={e => onHighlightChange({ label_residues: e.target.checked })}
            className="w-4 h-4 rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
          />
          Label highlighted residues
        </label>
      </div>

      <div className="border-t border-slate-200 dark:border-slate-700 pt-4 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Scene</h3>

        {/* Background */}
        <div>
          <label
            htmlFor="structure-background"
            className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1"
          >
            Background
          </label>
          <select
            id="structure-background"
            value={scene.background}
            onChange={e => onSceneChange({ background: e.target.value as BackgroundMode })}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
          >
            {BACKGROUNDS.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={scene.ortho}
            onChange={e => onSceneChange({ ortho: e.target.checked })}
            className="w-4 h-4 rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
          />
          Orthographic projection
        </label>

        <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={scene.outline}
            onChange={e => onSceneChange({ outline: e.target.checked })}
            className="w-4 h-4 rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
          />
          Outline silhouette
        </label>

        <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={scene.legend}
            onChange={e => onSceneChange({ legend: e.target.checked })}
            className="w-4 h-4 rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
          />
          Colour bar (also in image exports)
        </label>

        {/* Camera */}
        <div className="flex items-center gap-2">
          <button
            onClick={onRememberCamera}
            className="px-3 py-1.5 text-xs font-medium text-indigo-800 dark:text-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50"
          >
            Remember camera
          </button>
          <button
            onClick={onResetCamera}
            disabled={!scene.camera}
            className="px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Forget camera
          </button>
        </div>
        <p className="text-xs text-slate-900 dark:text-slate-200">
          {scene.camera
            ? 'The saved camera is restored when this view is loaded.'
            : 'The camera is re-framed automatically when the structure loads.'}
        </p>
      </div>
    </div>
  );
};

export default ViewControls;
