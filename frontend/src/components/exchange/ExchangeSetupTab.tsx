import React from 'react';
import { Activity, Beaker, Loader2, Sliders } from 'lucide-react';
import type { ExchangeSetup } from '../../hooks/useExchangeSetup';
import { KINETIC_MODELS } from '../../lib/methodConfig';
import { NestedConfigGroup } from '../cest/NestedConfigGroup';
import { ProfileFilterControls } from '../cest/ProfileFilterControls';
import { btnPrimary, inputCls, sectionCls } from '../chemex/styles';
import type { ExchangeSpectrum } from './types';

interface ExchangeSetupTabProps {
  setup: ExchangeSetup;
  model: string;
  setModel: React.Dispatch<React.SetStateAction<string>>;
  isGenerating: boolean;
  generatedExperiments: any[];
  setPreviewFilePath: React.Dispatch<React.SetStateAction<string | null>>;
  setPreviewContent: React.Dispatch<React.SetStateAction<string>>;
  cestSpectra: ExchangeSpectrum[];
  cpmgSpectra: ExchangeSpectrum[];
  handleGenerate: () => Promise<void>;
}

/** Kinetic model, CEST and CPMG spectra with their modules, and the generated experiment files. */
export const ExchangeSetupTab: React.FC<ExchangeSetupTabProps> = ({
  setup, model, setModel, isGenerating, generatedExperiments, setPreviewFilePath,
  setPreviewContent, cestSpectra, cpmgSpectra, handleGenerate,
}) => {
  const {
    useHeight, setUseHeight, cestModuleName, setCestModuleName, cpmgModuleName,
    setCpmgModuleName, b1Distribution, setB1Distribution, filterOffsets, setFilterOffsets,
    filterOffsetsBySpectrum, setFilterOffsetsBySpectrum, filterPlanes, setFilterPlanes,
    dataError, setDataError, cpmgDataError, setCpmgDataError, cpmgTimeT2, setCpmgTimeT2, cpmgCarrier, setCpmgCarrier,
    selectedSpectrumIds, toggleSpectrumSelection,
  } = setup;
  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Global Experiment Config */}
      <div className={sectionCls}>
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-200 mb-4 flex items-center gap-2">
          <Sliders className="w-4 h-4 text-blue-700" />
          <span>Global Exchange Fit Settings</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-1.5">Kinetic Exchange Model</label>
            <select value={model} onChange={e => setModel(e.target.value)} className={inputCls}>
              {KINETIC_MODELS.map(m => <option key={m} value={m}>{m} State</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-1.5">Intensity Metric</label>
            <select value={useHeight ? 'height' : 'amp'} onChange={e => setUseHeight(e.target.value === 'height')} className={inputCls}>
              <option value="height">Peak Height (Default)</option>
              <option value="amp">Peak Amplitude / Volume</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              onClick={handleGenerate}
              disabled={isGenerating || selectedSpectrumIds.length === 0}
              className={`w-full ${btnPrimary} py-2.5 flex items-center justify-center gap-2`}
            >
              {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Beaker className="w-4 h-4" />}
              <span>{isGenerating ? 'Generating Experiment Files...' : 'Generate Experiment Files'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Dual Experiment Columns: CEST & CPMG */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* CEST Column */}
        <div className="space-y-6">
          <div className={sectionCls}>
            <div className="flex items-center justify-between mb-4">
              <h4 className="text-sm font-bold text-blue-700 dark:text-blue-500 flex items-center gap-2">
                <Activity className="w-4 h-4" />
                <span>CEST Experiments Setup</span>
              </h4>
              <span className="text-xs text-slate-900 dark:text-slate-200 font-semibold">{cestSpectra.length} available</span>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-1.5">CEST ChemEx Module</label>
              <select value={cestModuleName} onChange={e => setCestModuleName(e.target.value)} className={inputCls}>
                <option value="cest_15n">cest_15n (15N standard CEST)</option>
                <option value="cest_13c">cest_13c (13C standard CEST)</option>
                <option value="cest_1h">cest_1h (1H standard CEST)</option>
              </select>
            </div>

            <label className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-2">Select CEST Spectra</label>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {cestSpectra.map(s => (
                <label
                  key={s.id}
                  className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                    selectedSpectrumIds.includes(s.id)
                      ? 'border-blue-400 bg-blue-50/60 dark:bg-blue-900/20'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedSpectrumIds.includes(s.id)}
                    onChange={() => toggleSpectrumSelection(s.id)}
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <div className="flex-1 min-w-0">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-200 block truncate">{s.name}</span>
                    <div className="flex gap-3 text-[10px] text-slate-900 dark:text-slate-200 mt-0.5">
                      {s.b0 != null && <span>B0: {s.b0} MHz</span>}
                      {s.b1 != null && <span>B1: {s.b1} Hz</span>}
                    </div>
                  </div>
                </label>
              ))}
              {cestSpectra.length === 0 && (
                <p className="text-xs text-slate-900 dark:text-slate-200 italic p-3">No CEST spectra in this project.</p>
              )}
            </div>
          </div>

          {/* CEST B1 Distribution & Filter Controls */}
          <NestedConfigGroup
            distribution={b1Distribution}
            onChangeDistribution={d => setB1Distribution(d)}
          />
          <ProfileFilterControls
            selectedSpectra={cestSpectra.filter(s => selectedSpectrumIds.includes(s.id))}
            filterOffsetsBySpectrum={filterOffsetsBySpectrum}
            onChangeFilterOffsetsForSpectrum={(specId, offsets) => setFilterOffsetsBySpectrum(prev => ({ ...prev, [specId]: offsets }))}
            onResetOffsetsForSpectrum={specId => {
              setFilterOffsetsBySpectrum(prev => {
                const next = { ...prev };
                delete next[specId];
                return next;
              });
            }}
            filterOffsets={filterOffsets}
            onChangeFilterOffsets={offsets => setFilterOffsets(offsets)}
            filterPlanes={filterPlanes}
            onChangeFilterPlanes={planes => setFilterPlanes(planes)}
            dataError={dataError}
            onChangeDataError={err => setDataError(err)}
          />
        </div>

        {/* CPMG Column */}
        <div className="space-y-6">
          <div className={sectionCls}>
            <div className="flex items-center justify-between mb-4">
              <h4 className="text-sm font-bold text-emerald-800 dark:text-emerald-500 flex items-center gap-2">
                <Sliders className="w-4 h-4" />
                <span>CPMG Experiments Setup</span>
              </h4>
              <span className="text-xs text-slate-900 dark:text-slate-200 font-semibold">{cpmgSpectra.length} available</span>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-1.5">CPMG ChemEx Module</label>
              <select value={cpmgModuleName} onChange={e => setCpmgModuleName(e.target.value)} className={inputCls}>
                <option value="cpmg_15n_ip">cpmg_15n_ip (15N In-Phase CPMG)</option>
                <option value="cpmg_15n_ap">cpmg_15n_ap (15N Anti-Phase CPMG)</option>
                <option value="cpmg_13c_ap">cpmg_13c_ap (13C Anti-Phase CPMG)</option>
                <option value="cpmg_1h_ip">cpmg_1h_ip (1H In-Phase CPMG)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-1.5">
              <div>
                <label className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-1">T-Relax (s)</label>
                <input
                  type="number"
                  step="0.005"
                  value={cpmgTimeT2}
                  onChange={e => setCpmgTimeT2(parseFloat(e.target.value) || 0.04)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-1">Carrier (ppm)</label>
                <input
                  type="number"
                  step="0.5"
                  value={cpmgCarrier}
                  onChange={e => setCpmgCarrier(parseFloat(e.target.value) || 117.0)}
                  className={inputCls}
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-900 dark:text-slate-200 mb-4">
              Used for spectra that have no value of their own. The values of a spectrum are shown below its name.
            </p>

            <label htmlFor="exchange-cpmg-error" className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-1">Uncertainty Error Mode</label>
            <select
              id="exchange-cpmg-error"
              value={cpmgDataError}
              onChange={e => setCpmgDataError(e.target.value as 'duplicates' | 'file')}
              className={`${inputCls} mb-4`}
            >
              <option value="duplicates">Duplicates (Repeated νcpmg)</option>
              <option value="file">File (Peak fitting errors)</option>
            </select>

            <label className="block text-xs font-bold text-slate-900 dark:text-slate-200 mb-2">Select CPMG Spectra</label>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {cpmgSpectra.map(s => (
                <label
                  key={s.id}
                  className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                    selectedSpectrumIds.includes(s.id)
                      ? 'border-emerald-400 bg-emerald-50/60 dark:bg-emerald-900/20'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedSpectrumIds.includes(s.id)}
                    onChange={() => toggleSpectrumSelection(s.id)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  <div className="flex-1 min-w-0">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-200 block truncate">{s.name}</span>
                    <div className="flex gap-3 text-[10px] text-slate-900 dark:text-slate-200 mt-0.5">
                      {s.b0 != null && <span>B0: {s.b0} MHz</span>}
                      {s.temperature != null && <span>Temp: {s.temperature} K</span>}
                      {s.t_relax != null && s.t_relax > 0 && <span>T-Relax: {s.t_relax} s</span>}
                      {s.carrier != null && <span>Carrier: {s.carrier} ppm</span>}
                    </div>
                  </div>
                </label>
              ))}
              {cpmgSpectra.length === 0 && (
                <p className="text-xs text-slate-900 dark:text-slate-200 italic p-3">No CPMG spectra in this project.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Generated Experiments List */}
      {generatedExperiments.length > 0 && (
        <div className={sectionCls}>
          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-3">Generated Experiment Files</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {generatedExperiments.map((exp, i) => (
              <div
                key={i}
                onClick={() => {
                  setPreviewFilePath(exp.path);
                  setPreviewContent(exp.toml_content || '');
                }}
                className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-xl text-xs cursor-pointer hover:border-blue-500 hover:shadow-sm transition-all"
              >
                <div className="min-w-0 mr-3">
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-200 truncate block">
                    {exp.filename || exp.path?.split('/').pop()}
                  </span>
                  <span className="text-[10px] text-slate-900 dark:text-slate-200">
                    {exp.type || 'Experiment'} • {exp.residue_count || 0} residues
                  </span>
                </div>
                <span className="text-[10px] font-bold text-blue-700 dark:text-blue-500 shrink-0">
                  View TOML
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
