import React, { useState } from 'react';
import { Activity, AlertCircle, ChevronDown, ChevronUp, Loader2, Play, Save, Search } from 'lucide-react';
import type { LoadedPeak, SpectrumViewer } from '../../hooks/useSpectrumViewer';
import { btnPrimary, inputCls, labelCls, sectionCls } from '../chemex/styles';

const boxCls = `${sectionCls} !p-4 space-y-3`;
const headingCls = 'text-sm font-bold text-slate-900 dark:text-slate-200';
const hintCls = 'text-[10px] text-slate-900 dark:text-slate-200 italic leading-relaxed';
const checkCls = 'flex items-center gap-1.5 text-xs cursor-pointer text-slate-900 dark:text-slate-200';
const buttonCls = 'w-full text-xs font-semibold py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed';
const greyCls = `${buttonCls} bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-900 dark:text-slate-200`;
const linkCls = 'text-[11px] font-medium normal-case tracking-normal text-blue-700 dark:text-indigo-400 hover:underline';

const Field = ({ label, unit, children }: { label: string; unit?: string; children: React.ReactNode }) => (
  <label className="block">
    <span className={labelCls}>{label}{unit && <span className="normal-case"> ({unit})</span>}</span>
    {children}
  </label>
);

interface ChoiceProps {
  label: string;
  value: string;
  options: Array<[value: string, label: string]>;
  onChange: (value: string) => void;
}

const Choice = ({ label, value, options, onChange }: ChoiceProps) => (
  <Field label={label}>
    <select value={value} onChange={event => onChange(event.target.value)} className={inputCls}>
      {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
  </Field>
);

interface RadiusProps {
  viewer: SpectrumViewer;
  axis: 'X' | 'Y';
  min: number;
  max: number;
  step: number;
  digits: number;
}

/** Size of the fitting window: of the selected peaks, or of the peaks loaded next. */
const Radius = ({ viewer, axis, min, max, step, digits }: RadiusProps) => {
  const { peaks, setPeaks, selected, config, updateConfig } = viewer;
  const [ofPeak, ofConfig] = axis === 'X' ? (['X_RADIUS_PPM', 'x_radius_ppm'] as const) : (['Y_RADIUS_PPM', 'y_radius_ppm'] as const);
  const value = peaks[selected[0]]?.[ofPeak] || config[ofConfig];
  const change = (next: number) => {
    if (selected.length === 0) updateConfig({ [ofConfig]: next });
    else setPeaks(previous => previous.map((peak, i): LoadedPeak => (selected.includes(i) ? { ...peak, [ofPeak]: next } : peak)));
  };
  return (
    <label className="block">
      <span className={`${labelCls} flex items-baseline justify-between`}>
        {axis} Radius
        <span className="font-mono normal-case tracking-normal">
          {value.toFixed(digits)} ppm
          {selected.length > 1 && ` (${selected.length} selected)`}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={event => change(parseFloat(event.target.value))}
        className="w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-slate-200 dark:bg-slate-700 accent-blue-600"
      />
    </label>
  );
};

interface ViewerControlsProps {
  viewer: SpectrumViewer;
  /** The peaks are also saved in a file of resoFlow's own. */
  hasPeakTable: boolean;
  isFitted: boolean;
  isFitting: boolean;
  onFitAll: () => void;
}

/** Settings of the contours and of the fit, left of the spectrum, with the buttons that use them below. */
const ViewerControls: React.FC<ViewerControlsProps> = ({ viewer, hasPeakTable, isFitted, isFitting, onFitAll }) => {
  const { data, contours, setContours, config, updateConfig, peaks, setPeaks, selected } = viewer;
  const [showAdvanced, setShowAdvanced] = useState(false);
  const sigma = data?.auto_base_level_sigma ?? 8;
  const hasShift = [viewer.xShift, viewer.yShift].some(text => (parseFloat(text) || 0) !== 0);
  const first = peaks[selected[0]];

  const applyToAll = () => {
    const x = first?.X_RADIUS_PPM || config.x_radius_ppm;
    const y = first?.Y_RADIUS_PPM || config.y_radius_ppm;
    setPeaks(previous => previous.map(peak => ({ ...peak, X_RADIUS_PPM: x, Y_RADIUS_PPM: y })));
    updateConfig({ x_radius_ppm: x, y_radius_ppm: y });
  };
  const toggleFixed = (name: string) =>
    updateConfig({ to_fix: config.to_fix.includes(name) ? config.to_fix.filter(other => other !== name) : [...config.to_fix, name] });

  return (
    <div className="lg:w-[290px] shrink-0 flex flex-col gap-3 lg:max-h-[calc(100vh-11rem)]">
      <div className="space-y-3 lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
        <div className={boxCls}>
          <h4 className={headingCls}>Plot Controls</h4>
          <div>
            <div className="flex justify-between items-baseline">
              <label htmlFor="base-level" className={labelCls}>Base Level Threshold</label>
              {!!data?.estimated_noise && (
                <button type="button" onClick={() => setContours(previous => ({ ...previous, baseLevel: data.estimated_noise * sigma }))} className={linkCls}>
                  Auto ({sigma}σ)
                </button>
              )}
            </div>
            <input id="base-level" type="number" value={contours.baseLevel} onChange={event => setContours(previous => ({ ...previous, baseLevel: Number(event.target.value) }))} className={inputCls} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Multiplier">
              <input type="number" step="0.01" value={contours.multiplier} onChange={event => setContours(previous => ({ ...previous, multiplier: Number(event.target.value) }))} className={inputCls} />
            </Field>
            <Field label="Contours">
              <input type="number" value={contours.count} onChange={event => setContours(previous => ({ ...previous, count: Number(event.target.value) }))} className={inputCls} />
            </Field>
          </div>
          <button type="button" onClick={() => void viewer.draw()} disabled={viewer.isDrawing} className={greyCls}>
            {viewer.isDrawing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {viewer.isDrawing ? 'Updating...' : 'Update Plot'}
          </button>
        </div>

        <div className={boxCls}>
          <h4 className={headingCls}>Peak Fitting</h4>
          <Radius viewer={viewer} axis="X" min={0.005} max={0.2} step={0.001} digits={3} />
          <Radius viewer={viewer} axis="Y" min={0.05} max={2} step={0.01} digits={2} />
          {peaks.length > 0 && <button type="button" onClick={applyToAll} className={greyCls}>Apply to All Peaks</button>}
          <div>
            <label className={`${checkCls} font-bold`}>
              <input
                type="checkbox"
                checked={config.use_persistent_peaktable}
                onChange={event => updateConfig({ use_persistent_peaktable: event.target.checked })}
                className="w-4 h-4 accent-blue-600 rounded"
              />
              Use persistent peaktable (JSON)
            </label>
            <p className={`${hintCls} mt-1`}>
              If enabled, the app will load/save peaks from the JSON sidecar file instead of the source peaklist.
              {hasPeakTable && <span className="block mt-1 not-italic font-bold text-emerald-800 dark:text-emerald-500">✓ Persistent file detected</span>}
            </p>
          </div>
          <Choice
            label="Peaklist Format"
            value={config.peaklist_format}
            onChange={value => updateConfig({ peaklist_format: value })}
            options={[['pipe', 'NMRPipe'], ['sparky', 'Sparky'], ['a2', 'Analysis v2'], ['a3', 'Analysis v3'], ['csv', 'CSV']]}
          />
          <Choice
            label="Lineshape"
            value={config.lineshape}
            onChange={value => updateConfig({ lineshape: value })}
            options={[['PV', 'Pseudo-Voigt'], ['G', 'Gaussian'], ['L', 'Lorentzian'], ['V', 'Voigt'], ['PV_PV', 'PV × PV']]}
          />
          <Choice
            label="Algorithm"
            value={config.fit_method}
            onChange={value => updateConfig({ fit_method: value })}
            options={[['leastsq', 'L-M'], ['least_squares', 'Trust'], ['powell', 'Powell']]}
          />
          <fieldset>
            <legend className={labelCls}>Clustering</legend>
            <div className="flex gap-3">
              {([['auto', 'Auto'], ['mask', 'Mask']] as const).map(([value, name]) => (
                <label key={value} className={checkCls}>
                  <input type="radio" name="clustering" checked={config.clustering_method === value} onChange={() => updateConfig({ clustering_method: value })} className="accent-blue-600" />
                  {name}
                </label>
              ))}
            </div>
            {config.clustering_method === 'auto' && (
              <select aria-label="Structuring element" value={config.struc_el} onChange={event => updateConfig({ struc_el: event.target.value })} className={`${inputCls} mt-2`}>
                <option value="disk">Disk</option>
                <option value="square">Square</option>
                <option value="rectangle">Rectangle</option>
              </select>
            )}
          </fieldset>
        </div>

        <div className={boxCls}>
          <div className="flex items-baseline justify-between">
            <h4 className={headingCls}>Referencing Offsets</h4>
            {hasShift && (
              <button type="button" onClick={() => { viewer.setXShift('0'); viewer.setYShift('0'); }} className={linkCls}>Reset</button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="X offset" unit="ppm">
              <input type="text" inputMode="decimal" value={viewer.xShift} onChange={event => viewer.setXShift(event.target.value)} placeholder="0" className={inputCls} />
            </Field>
            <Field label="Y offset" unit="ppm">
              <input type="text" inputMode="decimal" value={viewer.yShift} onChange={event => viewer.setYShift(event.target.value)} placeholder="0" className={inputCls} />
            </Field>
          </div>
          <p className={hintCls}>
            Added to the peaklist's chemical shifts when the file is read; negative values shift the other way. The spectrum's own axis is not changed. Offsets are saved with the spectrum (one application per load).
          </p>
          <button type="button" onClick={viewer.applyShifts} className={greyCls}>Apply offsets &amp; reload peaks</button>
        </div>

        <div className={boxCls}>
          <button type="button" onClick={() => setShowAdvanced(open => !open)} aria-expanded={showAdvanced} className={`${headingCls} flex items-center justify-between w-full`}>
            Advanced {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {showAdvanced && (
            <>
              <Field label="Noise Level">
                <input type="number" step="any" value={config.noise ?? ''} onChange={event => updateConfig({ noise: event.target.value ? parseFloat(event.target.value) : null })} className={inputCls} placeholder="Auto" />
              </Field>
              <Field label="Max Cluster Size">
                <input type="number" value={config.max_cluster_size ?? ''} onChange={event => updateConfig({ max_cluster_size: event.target.value ? parseInt(event.target.value) : null })} className={inputCls} placeholder="No limit" />
              </Field>
              <fieldset>
                <legend className={labelCls}>Fix Params</legend>
                <div className="flex flex-wrap gap-2">
                  {['fraction', 'sigma', 'center'].map(name => (
                    <label key={name} className={checkCls}>
                      <input type="checkbox" checked={config.to_fix.includes(name)} onChange={() => toggleFixed(name)} className="accent-blue-600 rounded" />
                      {name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field label="Processors (Celery Workers)">
                <input type="number" min="1" max="32" value={config.processors} onChange={event => updateConfig({ processors: parseInt(event.target.value) })} className={inputCls} />
              </Field>
            </>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex gap-2">
          <button type="button" onClick={() => void viewer.loadPeaks()} className={greyCls}>
            <Search className="w-3.5 h-3.5" /> Load Peaks
          </button>
          {peaks.length > 0 && (
            <button type="button" onClick={viewer.recluster} disabled={isFitting} className={greyCls}>
              <Play className="w-3.5 h-3.5" /> Re-cluster
            </button>
          )}
        </div>
        {peaks.length > 0 && (
          <button
            type="button"
            onClick={viewer.savePeaks}
            disabled={viewer.isSavingPeaks}
            className={`${buttonCls} bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 text-indigo-800 dark:text-indigo-500 border border-indigo-200 dark:border-indigo-800`}
          >
            {viewer.isSavingPeaks ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Peaks to JSON Sidecar
          </button>
        )}
        {first?.CLUSTID != null && (
          <button
            type="button"
            onClick={() => void viewer.fitCluster(first.CLUSTID!)}
            disabled={viewer.isFittingCluster}
            className={`${buttonCls} bg-violet-600 hover:bg-violet-700 text-white`}
          >
            {viewer.isFittingCluster ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
            {viewer.isFittingCluster ? 'Fitting...' : `Fit Cluster ${first.CLUSTID} (${selected.length} selected)`}
          </button>
        )}
        <button
          type="button"
          onClick={onFitAll}
          disabled={isFitting || peaks.length === 0}
          title={peaks.length === 0 ? 'Load the peaks first' : 'Fit every cluster in every plane'}
          className={`${btnPrimary} w-full flex items-center justify-center gap-1.5 disabled:cursor-not-allowed`}
        >
          {isFitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
          {isFitting ? 'Fitting All...' : isFitted ? 'Rerun Fitting' : 'Fit All Clusters'}
        </button>
        {viewer.error && (
          <div role="alert" className="p-2 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg text-red-700 dark:text-red-500 text-xs flex items-start gap-1">
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {viewer.error}
          </div>
        )}
      </div>
    </div>
  );
};

export default ViewerControls;
