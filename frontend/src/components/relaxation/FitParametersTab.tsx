import React from 'react';
import { NOISE_MODELS, type RunSettings, UNCERTAINTY_METHODS } from '../../lib/relaxationSetup';
import { inputCls, labelCls, sectionCls } from '../chemex/styles';

interface FitParametersTabProps {
  settings: RunSettings;
  onChange: (patch: Partial<RunSettings>) => void;
  useHeight: boolean;
  onUseHeight: (useHeight: boolean) => void;
}

const headingCls = 'text-sm font-bold text-slate-900 dark:text-slate-200 mb-3';
const helpCls = 'text-xs text-slate-700 dark:text-slate-300 mt-1.5';

/** Intensity measure, noise model, uncertainty method and parallel workers of the fit. */
export const FitParametersTab: React.FC<FitParametersTabProps> = ({ settings, onChange, useHeight, onUseHeight }) => {
  const { workers, noiseModel, uncertaintyMethod, nSamples, seed } = settings;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      <div className={`${sectionCls} space-y-4`}>
        <h4 className={headingCls}>Intensities</h4>
        <div>
          <label htmlFor="intensityMeasure" className={labelCls}>Intensity</label>
          <select id="intensityMeasure" value={useHeight ? 'height' : 'amp'} onChange={e => onUseHeight(e.target.value === 'height')} className={inputCls}>
            <option value="height">Peak height</option>
            <option value="amp">Peak amplitude (integral)</option>
          </select>
          <p className={helpCls}>Peak height can be more robust where peaks overlap.</p>
        </div>
        <div>
          <label htmlFor="noiseModelSelect" className={labelCls}>Experimental noise model</label>
          <select id="noiseModelSelect" value={noiseModel} onChange={e => onChange({ noiseModel: e.target.value })} className={inputCls}>
            {NOISE_MODELS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <p className={helpCls}>Where the error of every intensity comes from; it weights the points of the fit.</p>
        </div>
      </div>

      <div className={`${sectionCls} space-y-4`}>
        <h4 className={headingCls}>Errors of the results</h4>
        <div>
          <label htmlFor="uncertaintyMethodSelect" className={labelCls}>Uncertainty estimation</label>
          <select id="uncertaintyMethodSelect" value={uncertaintyMethod} onChange={e => onChange({ uncertaintyMethod: e.target.value })} className={inputCls}>
            {UNCERTAINTY_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <p className={helpCls}>How standard errors, confidence intervals and parameter distributions are computed.</p>
        </div>
        {uncertaintyMethod !== 'covariance' && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="nSamplesInput" className={labelCls}>{uncertaintyMethod === 'mcmc' ? 'MCMC steps' : 'Samples'}</label>
              <input
                type="number" id="nSamplesInput" min="50" max="5000" step="50"
                value={nSamples}
                onChange={e => onChange({ nSamples: parseInt(e.target.value) || 500 })}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="seedInput" className={labelCls}>Random seed (optional)</label>
              <input
                type="number" id="seedInput" placeholder="e.g. 42"
                value={seed ?? ''}
                onChange={e => onChange({ seed: e.target.value === '' ? undefined : parseInt(e.target.value) })}
                className={inputCls}
              />
            </div>
          </div>
        )}
        <div>
          <label htmlFor="workersInput" className={`${labelCls} flex items-center justify-between`}>
            <span>Parallel workers</span>
            <span className="font-mono">{workers}</span>
          </label>
          <input
            type="range" id="workersInput" min="1" max="8" step="1"
            value={workers}
            onChange={e => onChange({ workers: parseInt(e.target.value) })}
            className="w-full cursor-pointer accent-blue-600"
          />
          <p className={helpCls}>Number of residues fitted at the same time.</p>
        </div>
      </div>
    </div>
  );
};
