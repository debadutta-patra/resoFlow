import React from 'react';
import { Settings, Users } from 'lucide-react';
import type { RelaxationAnalysis } from './types';

interface RelaxationParamsTabProps {
  currentAnalysis: RelaxationAnalysis;
  workers: number;
  setWorkers: React.Dispatch<React.SetStateAction<number>>;
  noiseModel: string;
  setNoiseModel: React.Dispatch<React.SetStateAction<string>>;
  uncertaintyMethod: string;
  setUncertaintyMethod: React.Dispatch<React.SetStateAction<string>>;
  nSamples: number;
  setNSamples: React.Dispatch<React.SetStateAction<number>>;
  seed?: number;
  setSeed: React.Dispatch<React.SetStateAction<number | undefined>>;
  handleUpdateUseHeight: (useHeight: boolean) => Promise<void>;
}

/** Workers, intensity measure, noise model and uncertainty method of the fit. */
export const RelaxationParamsTab: React.FC<RelaxationParamsTabProps> = ({
  currentAnalysis, workers, setWorkers, noiseModel, setNoiseModel, uncertaintyMethod,
  setUncertaintyMethod, nSamples, setNSamples, seed, setSeed, handleUpdateUseHeight,
}) => {
  return (
    <div className="space-y-12 max-w-2xl animate-in slide-in-from-bottom-2 duration-500">
        <section>
             <div className="flex items-center space-x-2 mb-8">
                <Settings className="w-5 h-5 text-indigo-800 dark:text-indigo-700" />
                <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">Processing Configuration</h4>
            </div>
            <div className="bg-slate-50 dark:bg-slate-900/50 rounded-3xl p-8 border border-slate-100 dark:border-slate-800">
                <div className="space-y-8">
                    <div>
                        <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center">
                                <Users className="w-4 h-4 mr-3 text-indigo-800 dark:text-indigo-700" />
                                <span className="text-sm font-bold text-slate-900 dark:text-white">Celery Workers</span>
                            </div>
                            <span className="bg-indigo-600 text-white text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-widest">{workers} Active</span>
                        </div>
                        <input
                            type="range" min="1" max="8" step="1"
                            value={workers}
                            onChange={(e) => setWorkers(parseInt(e.target.value))}
                            className="w-full h-3 bg-slate-200 dark:bg-slate-800 rounded-xl appearance-none cursor-pointer accent-indigo-600"
                        />
                        <p className="text-xs text-slate-900 dark:text-slate-200 mt-4 leading-relaxed italic">
                            Configure the degree of parallelism. Analysis jobs are distributed across the Celery worker pool for efficient fitting of multiple peaks.
                        </p>
                    </div>

                    <div className="pt-6 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center space-x-3 p-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
                            <input
                                type="checkbox"
                                id="useHeightManager"
                                checked={currentAnalysis.use_height}
                                onChange={(e) => handleUpdateUseHeight(e.target.checked)}
                                className="w-5 h-5 text-indigo-800 dark:text-indigo-500 border-slate-300 dark:border-slate-600 rounded focus:ring-indigo-500 bg-white dark:bg-slate-900 cursor-pointer"
                            />
                            <label htmlFor="useHeightManager" className="text-sm font-bold text-slate-900 dark:text-slate-200 cursor-pointer select-none">
                                Use Peak Height instead of Amplitude
                            </label>
                        </div>
                        <p className="text-xs text-slate-900 dark:text-slate-200 mt-4 leading-relaxed italic">
                            Choose whether to use the peak height or the integrated peak amplitude for the relaxation fitting. Peak height can sometimes be more robust for overlapping peaks.
                        </p>
                    </div>

                    <div className="pt-6 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <div>
                            <label htmlFor="noiseModelSelect" className="block text-sm font-bold text-slate-900 dark:text-white mb-2">
                                Experimental Noise Model
                            </label>
                            <select
                                id="noiseModelSelect"
                                value={noiseModel}
                                onChange={(e) => setNoiseModel(e.target.value)}
                                className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                            >
                                <option value="lineshape">Lineshape Covariance (from peak fitting, with fallback)</option>
                                <option value="duplicate">Duplicate Delay Pooled Variance</option>
                                <option value="rmsd">Spectral Baseline RMSD</option>
                                <option value="residual_scaled">Residual Variance Scaling (χ²_red = 1)</option>
                            </select>
                            <p className="text-xs text-slate-900 dark:text-slate-200 mt-2 leading-relaxed italic">
                                Determines how per-point intensity uncertainties are derived for weighted non-linear regression.
                            </p>
                        </div>

                        <div>
                            <label htmlFor="uncertaintyMethodSelect" className="block text-sm font-bold text-slate-900 dark:text-white mb-2">
                                Uncertainty Estimation Technique
                            </label>
                            <select
                                id="uncertaintyMethodSelect"
                                value={uncertaintyMethod}
                                onChange={(e) => setUncertaintyMethod(e.target.value)}
                                className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                            >
                                <option value="covariance">Asymptotic Covariance Matrix (Fisher Information)</option>
                                <option value="monte_carlo">Parametric Monte Carlo (Synthetic Residuals)</option>
                                <option value="bootstrap">Residual Bootstrap</option>
                                <option value="bootstrap_case">Case Resampling Bootstrap</option>
                                <option value="mcmc">Markov Chain Monte Carlo (emcee)</option>
                            </select>
                            <p className="text-xs text-slate-900 dark:text-slate-200 mt-2 leading-relaxed italic">
                                Statistical methodology used to compute standard errors, confidence intervals, and parameter distributions.
                            </p>
                        </div>

                        {uncertaintyMethod !== 'covariance' && (
                            <div className="grid grid-cols-2 gap-4 pt-2">
                                <div>
                                    <label htmlFor="nSamplesInput" className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-1">
                                        {uncertaintyMethod === 'mcmc' ? 'MCMC Steps' : 'Resampling Samples'}
                                    </label>
                                    <input
                                        type="number"
                                        id="nSamplesInput"
                                        min="50"
                                        max="5000"
                                        step="50"
                                        value={nSamples}
                                        onChange={(e) => setNSamples(parseInt(e.target.value) || 500)}
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="seedInput" className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-1">
                                        RNG Seed (Optional)
                                    </label>
                                    <input
                                        type="number"
                                        id="seedInput"
                                        placeholder="e.g. 42"
                                        value={seed ?? ''}
                                        onChange={(e) => setSeed(e.target.value === '' ? undefined : parseInt(e.target.value))}
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </section>
    </div>
  );
};
