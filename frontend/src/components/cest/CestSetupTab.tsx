import React from 'react';
import { Beaker, Loader2 } from 'lucide-react';
import type { CestSetup } from '../../hooks/useCestSetup';
import { KINETIC_MODELS } from '../../lib/methodConfig';
import { btnPrimary, inputCls, labelCls, sectionCls } from '../chemex/styles';
import { ModuleSelectorCard } from './ModuleSelectorCard';
import { NestedConfigGroup } from './NestedConfigGroup';
import { ProfileFilterControls } from './ProfileFilterControls';
import type { CestAnalysis, CestSpectrum } from './types';

interface CestSetupTabProps {
  allAnalyses: CestAnalysis[];
  cestSpectra: CestSpectrum[];
  model: string;
  setModel: React.Dispatch<React.SetStateAction<string>>;
  generatedExperiments: any[];
  isGenerating: boolean;
  setup: CestSetup;
  handleGenerate: () => Promise<void>;
  handlePreviewFile: (path: string) => Promise<void>;
}

/** Spectra, exchange model, profile filters and the generated experiment files. */
export const CestSetupTab: React.FC<CestSetupTabProps> = ({
  allAnalyses, cestSpectra, model, setModel, generatedExperiments, isGenerating, setup,
  handleGenerate, handlePreviewFile,
}) => {
  const r1Analyses = (allAnalyses || []).filter(a => a.analysis_type === 'R1' && a.status === 'COMPLETED');
  const r2Analyses = (allAnalyses || []).filter(a => a.analysis_type === 'R2' && a.status === 'COMPLETED');
  const {
    selectedSpectrumIds, useHeight, setUseHeight, r1AnalysisUuid, setR1AnalysisUuid,
    r2AnalysisUuid, setR2AnalysisUuid, selectedModule, setSelectedModule,
    moduleExtraValues, setModuleExtraValues, moduleFlags, setModuleFlags,
    b1Distribution, setB1Distribution, filterOffsets, setFilterOffsets,
    filterOffsetsBySpectrum, filterPlanes, setFilterPlanes, dataError, setDataError,
    selectedCestSpectra, toggleSpectrumSelection, handleUpdateFilterOffsetsForSpectrum,
    handleResetFilterOffsetsForSpectrum,
  } = setup;
  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Module Selection Card */}
      <ModuleSelectorCard
        selectedModule={selectedModule}
        onSelectModule={(mod) => setSelectedModule(mod)}
        extraValues={moduleExtraValues}
        onChangeExtraValue={(k, v) => setModuleExtraValues(prev => ({ ...prev, [k]: v }))}
        flags={moduleFlags}
        onToggleFlag={(flag, val) => setModuleFlags(prev => ({ ...prev, [flag]: val }))}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={sectionCls}>
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-200 mb-3">Select CEST Spectra</h4>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {cestSpectra.map(s => (
              <label key={s.id} className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${selectedSpectrumIds.includes(s.id) ? 'border-blue-400 bg-blue-50 dark:bg-blue-900/20' : 'border-slate-200 hover:border-slate-300'}`}>
                <input type="checkbox" checked={selectedSpectrumIds.includes(s.id)} onChange={() => toggleSpectrumSelection(s.id)} className="w-4 h-4 accent-blue-600 rounded" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-200 block truncate">{s.name}</span>
                  <div className="flex gap-3 text-[10px] text-slate-900 dark:text-slate-200 mt-0.5">
                    {s.b1 != null && <span>B1: {s.b1} Hz</span>}
                    {s.b0 != null && <span>B0: {s.b0} MHz</span>}
                  </div>
                </div>
              </label>
            ))}
          </div>
        </div>
        <div className="space-y-4">
          <div className={sectionCls}>
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-200 mb-3">CEST Parameters</h4>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div><label className={labelCls}>Kinetic Model</label>
                <select value={model} onChange={e => setModel(e.target.value)} className={inputCls}>
                  {KINETIC_MODELS.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div><label className={labelCls}>Intensity</label>
                <select value={useHeight ? 'height' : 'amp'} onChange={e => setUseHeight(e.target.value === 'height')} className={inputCls}>
                  <option value="height">Height</option><option value="amp">Amplitude</option>
                </select>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className={labelCls}>Inherit R1 from Analysis</label>
                <select value={r1AnalysisUuid} onChange={e => setR1AnalysisUuid(e.target.value)} className={inputCls}>
                  <option value="">None (Fit R1)</option>
                  {r1Analyses.map(a => <option key={a.analysis_uuid} value={a.analysis_uuid}>{a.name}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Inherit R2 from Analysis</label>
                <select value={r2AnalysisUuid} onChange={e => setR2AnalysisUuid(e.target.value)} className={inputCls}>
                  <option value="">None (Fit R2)</option>
                  {r2Analyses.map(a => <option key={a.analysis_uuid} value={a.analysis_uuid}>{a.name}</option>)}
                </select>
              </div>
            </div>
          </div>
          <button onClick={handleGenerate} disabled={isGenerating || selectedSpectrumIds.length === 0} className={`w-full ${btnPrimary} flex items-center justify-center gap-2 mb-4`}>
            {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Beaker className="w-4 h-4" />}
            {isGenerating ? 'Generating...' : 'Generate Data Files'}
          </button>

          {generatedExperiments.length > 0 && (
            <div className={sectionCls}>
              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-3">Generated Experiments</h4>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {generatedExperiments.map((exp, i) => (
                  <div key={i} onClick={() => handlePreviewFile(exp.path)} className="flex items-center justify-between p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-[10px] cursor-pointer hover:border-blue-500 hover:shadow-sm transition-all group">
                    <span className="font-mono text-slate-900 dark:text-slate-200 group-hover:text-blue-600 truncate mr-2">{exp.path?.split('/').pop() || 'Experiment'}</span>
                    <div className="flex gap-2 text-blue-700 dark:text-blue-500 font-bold shrink-0">
                      <span>B1: {exp.b1} Hz</span>
                      <span>Offsets: {exp.offsets?.length || 0}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Nested B1 Distribution Config & Filter Controls */}
      <div className="grid grid-cols-1 gap-6">
        <NestedConfigGroup
          distribution={b1Distribution}
          onChangeDistribution={(d) => setB1Distribution(d)}
        />
        <ProfileFilterControls
          selectedSpectra={selectedCestSpectra}
          filterOffsetsBySpectrum={filterOffsetsBySpectrum}
          onChangeFilterOffsetsForSpectrum={handleUpdateFilterOffsetsForSpectrum}
          onResetOffsetsForSpectrum={handleResetFilterOffsetsForSpectrum}
          filterOffsets={filterOffsets}
          onChangeFilterOffsets={(offsets) => setFilterOffsets(offsets)}
          filterPlanes={filterPlanes}
          onChangeFilterPlanes={(planes) => setFilterPlanes(planes)}
          dataError={dataError}
          onChangeDataError={(err) => setDataError(err)}
        />
      </div>
    </div>
  );
};
