import React from 'react';
import { Beaker, Loader2 } from 'lucide-react';
import type { CpmgSetup } from '../../hooks/useCpmgSetup';
import { btnPrimary, sectionCls } from '../chemex/styles';
import { CpmgModuleSelector } from './CpmgModuleSelector';
import { CpmgSetupForm } from './CpmgSetupForm';
import type { CpmgSpectrum } from './types';

interface CpmgSetupTabProps {
  spectra: CpmgSpectrum[];
  setPreviewFile: React.Dispatch<React.SetStateAction<{ name: string; content: string; } | null>>;
  setup: CpmgSetup;
  model: string;
  setModel: React.Dispatch<React.SetStateAction<string>>;
  isGenerating: boolean;
  generatedExperiments: any[];
  handleGenerate: () => Promise<void>;
}

/** Experiment module, spectra, pulse parameters and the generated experiment files. */
export const CpmgSetupTab: React.FC<CpmgSetupTabProps> = ({
  spectra, setPreviewFile, setup, model, setModel, isGenerating, generatedExperiments,
  handleGenerate,
}) => {
  const {
    selectedSpectrumIds, setSelectedSpectrumIds, selectedParentModule,
    setSelectedParentModule, is0013, setIs0013, isAntiTrosy, setIsAntiTrosy,
    isSmallProtein, setIsSmallProtein, isDoubleQuantum, setIsDoubleQuantum,
    setupValues, setSetupValues, useHeight, setUseHeight, moduleDef,
    selectedSpectraFields, resolvedModuleName,
  } = setup;
  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Module Selector Card */}
      <CpmgModuleSelector
        selectedParentId={selectedParentModule}
        onSelectParent={(parentId) => setSelectedParentModule(parentId)}
        is0013={is0013}
        onToggle0013={(val) => setIs0013(val)}
        isAntiTrosy={isAntiTrosy}
        onToggleAntiTrosy={(val) => setIsAntiTrosy(val)}
        isSmallProtein={isSmallProtein}
        onToggleSmallProtein={(val) => setIsSmallProtein(val)}
        isDoubleQuantum={isDoubleQuantum}
        onToggleDoubleQuantum={(val) => setIsDoubleQuantum(val)}
      />

      {/* Spectra Selector & Parameters */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Select CPMG Spectra */}
        <div className={sectionCls}>
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-200 mb-3">
            Select CPMG Spectra
          </h4>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {spectra.map((s) => {
              const isSel = selectedSpectrumIds.includes(s.id);
              return (
                <label
                  key={s.id}
                  className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                    isSel
                      ? "border-blue-400 bg-blue-50 dark:bg-blue-900/20"
                      : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isSel}
                    onChange={() => {
                      setSelectedSpectrumIds((prev) =>
                        isSel ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                      );
                    }}
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-200 block truncate">
                      {s.name}
                    </span>
                    <div className="flex gap-3 text-[10px] text-slate-900 dark:text-slate-200 mt-0.5">
                      {s.b0 != null && <span>B0: {s.b0} MHz</span>}
                      {s.t_relax != null && <span>time_t2: {s.t_relax} s</span>}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* CPMG Parameters Setup Form */}
        <div className="space-y-4">
          <CpmgSetupForm
            moduleDef={moduleDef}
            values={setupValues}
            onChangeValue={(k, v) => setSetupValues((prev) => ({ ...prev, [k]: v }))}
            selectedSpectraFields={selectedSpectraFields}
            model={model}
            onChangeModel={(m) => setModel(m)}
            useHeight={useHeight}
            onChangeUseHeight={(h) => setUseHeight(h)}
          />

          <button
            onClick={handleGenerate}
            disabled={isGenerating || selectedSpectrumIds.length === 0}
            className={`w-full ${btnPrimary} flex items-center justify-center gap-2 mb-4`}
          >
            {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Beaker className="w-4 h-4" />}
            {isGenerating ? "Generating..." : "Generate Data Files"}
          </button>

          {generatedExperiments.length > 0 && (
            <div className={sectionCls}>
              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-3">
                Generated Experiments
              </h4>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {generatedExperiments.map((exp, i) => (
                  <div
                    key={i}
                    onClick={() =>
                      setPreviewFile({
                        name: exp.filename || `experiment_${i}.toml`,
                        content: exp.toml_content || `# ChemEx experiment TOML\nmodule = "${resolvedModuleName}"\n`,
                      })
                    }
                    className="flex items-center justify-between p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-[10px] cursor-pointer hover:border-blue-500 hover:shadow-sm transition-all group"
                  >
                    <span className="font-mono text-slate-900 dark:text-slate-200 group-hover:text-blue-600 truncate mr-2">
                      {exp.filename || `Experiment ${i + 1}`}
                    </span>
                    <div className="flex gap-2 text-blue-700 dark:text-blue-500 font-bold shrink-0">
                      <span>Profiles: {exp.profiles_count || 0}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
