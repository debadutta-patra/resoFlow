import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { SdmSetup } from '../../hooks/useSdmSetup';
import {
  DELTA_SIGMA_PRESETS,
  eligibleSources,
  R_NH_PRESETS,
  R2_PROVENANCE_OPTIONS,
  type R2Provenance,
  type SourceAnalysisOption,
} from '../../lib/spectralDensity';
import { ExperimentalBadge } from './SdmParts';
import { inputCls, labelCls, sectionCls } from '../chemex/styles';

interface SdmSetupPanelProps {
  setup: SdmSetup;
  /** Every analysis in the project. */
  analyses: SourceAnalysisOption[];
  /** The exchange correction, where the server has it, and the flag that enabled it. */
  rexEnabled: boolean;
  rexFlagName: string;
}

const headingCls = 'text-sm font-bold text-slate-900 dark:text-slate-200 mb-3';

/** Sources, constants and error method of a mapping. */
export const SdmSetupPanel: React.FC<SdmSetupPanelProps> = ({
  setup, analyses, rexEnabled, rexFlagName,
}) => {
  const {
    r1Uuid, setR1Uuid, r2Uuid, setR2Uuid, noeUuid, setNoeUuid, constants, setConstants,
    variant, setVariant, errorMethod, setErrorMethod, nReplicates, setNReplicates, rexSource,
    setRexSource, r2Provenance, setR2Provenance, extraFields, setExtraFields, r1Options,
    r2Options, noeOptions, r2Option, fieldCheck, constantIssues,
  } = setup;
  return (
    <div className="space-y-6">
      <div className={sectionCls}>
        <h4 className={headingCls}>Sources</h4>
        <div className="mb-4">
          <label className={labelCls} htmlFor="sdm-r2-provenance">R₂ source type</label>
          <select
            id="sdm-r2-provenance"
            className={inputCls}
            value={r2Provenance}
            onChange={(e) => {
              setR2Provenance(e.target.value as R2Provenance);
              // Other analyses are eligible now: a stale choice must not reach the request.
              setR2Uuid('');
            }}
          >
            {R2_PROVENANCE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <p className="mt-1.5 text-[11px] text-slate-900 dark:text-slate-200">{r2Option.hint}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {([
            ['R1 source', r1Uuid, setR1Uuid, r1Options, 'sdm-r1'],
            [r2Option.sourceType === 'CPMG' ? 'CPMG fit (R₂,₀)' : 'R2 source',
             r2Uuid, setR2Uuid, r2Options, 'sdm-r2'],
            ['hetNOE source', noeUuid, setNoeUuid, noeOptions, 'sdm-noe'],
          ] as const).map(([label, value, setter, options, id]) => (
            <div key={id}>
              <label className={labelCls} htmlFor={id}>{label}</label>
              <select
                id={id}
                className={inputCls}
                value={value}
                onChange={(e) => (setter as (v: string) => void)(e.target.value)}
              >
                <option value="">Select…</option>
                {(options as SourceAnalysisOption[]).map((a) => (
                  <option key={a.analysis_uuid} value={a.analysis_uuid}>
                    {a.name} {a.b0 != null ? `(${a.b0.toFixed(2)} MHz)` : '(no B₀)'}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        {fieldCheck.message && (
          <div
            role="alert"
            className="mt-4 p-3.5 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl flex items-start gap-2.5 text-xs text-red-800 dark:text-red-500"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-500" />
            <div>
              <span className="font-bold">Static field mismatch: </span>
              {fieldCheck.message}
            </div>
          </div>
        )}
        {fieldCheck.ok && fieldCheck.b0 != null && (
          <p className="mt-3 text-xs text-slate-900 dark:text-slate-200">
            All three sources at <strong>{fieldCheck.b0.toFixed(2)} MHz</strong> (¹H).
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className={sectionCls}>
          <div className="flex items-center gap-4 mb-3">
            <h4 className={headingCls.replace('mb-3', '')}>Constants</h4>
            {(['preset', 'custom'] as const).map((mode) => (
              <label key={mode} className="flex items-center gap-1.5 text-xs text-slate-900 dark:text-slate-200">
                <input
                  type="radio"
                  name="constants-mode"
                  checked={constants.mode === mode}
                  onChange={() => setConstants({ ...constants, mode })}
                />
                {mode === 'preset' ? 'Presets' : 'Custom'}
              </label>
            ))}
          </div>

          {constants.mode === 'preset' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls} htmlFor="sdm-rnh-preset"><span className="normal-case">r<sub>NH</sub> (Å)</span></label>
                <select
                  id="sdm-rnh-preset"
                  className={inputCls}
                  value={constants.rNhPreset}
                  onChange={(e) => setConstants({ ...constants, rNhPreset: e.target.value })}
                >
                  {R_NH_PRESETS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls} htmlFor="sdm-csa-preset"><span className="normal-case">Δσ (ppm)</span></label>
                <select
                  id="sdm-csa-preset"
                  className={inputCls}
                  value={constants.deltaSigmaPreset}
                  onChange={(e) => setConstants({ ...constants, deltaSigmaPreset: e.target.value })}
                >
                  {DELTA_SIGMA_PRESETS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls} htmlFor="sdm-rnh"><span className="normal-case">r<sub>NH</sub> (Å)</span></label>
                <input
                  id="sdm-rnh"
                  className={inputCls}
                  value={constants.rNhAngstrom}
                  onChange={(e) => setConstants({ ...constants, rNhAngstrom: e.target.value })}
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="sdm-csa"><span className="normal-case">Δσ (ppm)</span></label>
                <input
                  id="sdm-csa"
                  className={inputCls}
                  value={constants.deltaSigmaPpm}
                  onChange={(e) => setConstants({ ...constants, deltaSigmaPpm: e.target.value })}
                />
              </div>
            </div>
          )}

          {constantIssues.length > 0 && (
            <ul role="alert" className="mt-3 space-y-1">
              {constantIssues.map((issue) => (
                <li key={issue.field} className="text-xs text-red-700 dark:text-red-500 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  {issue.message}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={sectionCls}>
          <h4 className={headingCls}>Method</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls} htmlFor="sdm-variant">Variant</label>
              <select
                id="sdm-variant"
                className={inputCls}
                value={variant}
                onChange={(e) => setVariant(e.target.value)}
              >
                <option value="farrow1995">farrow1995 — J(0.87 ω_H)</option>
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="sdm-error-method">Error method</label>
              <select
                id="sdm-error-method"
                className={inputCls}
                value={errorMethod}
                onChange={(e) => setErrorMethod(e.target.value as 'analytic' | 'monte_carlo')}
              >
                <option value="analytic">Analytic (exact for Gaussian inputs)</option>
                <option value="monte_carlo">Monte Carlo (cross-check)</option>
              </select>
            </div>
            {errorMethod === 'monte_carlo' && (
              <div>
                <label className={labelCls} htmlFor="sdm-replicates">Replicates</label>
                <input
                  id="sdm-replicates"
                  className={inputCls}
                  value={nReplicates}
                  onChange={(e) => setNReplicates(e.target.value)}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Rex controls: hidden entirely unless the server enables the flag. */}
      {rexEnabled && (
        <div className="p-5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-900/20">
          <div className="flex items-center gap-3 mb-3">
            <label className={labelCls.replace('mb-1', 'mb-0')} htmlFor="sdm-rex">
              R<sub>ex</sub> correction
            </label>
            <ExperimentalBadge />
          </div>
          <select
            id="sdm-rex"
            className={inputCls}
            value={rexSource}
            onChange={(e) => setRexSource(e.target.value as typeof rexSource)}
          >
            <option value="none">None (production)</option>
            <option value="cpmg_analysis">Subtract R_ex from a CPMG run</option>
            <option value="multi_field">Multi-field consistency</option>
          </select>
          <p className="mt-2 text-[11px] text-amber-800 dark:text-amber-400">
            Enabled by <code>{rexFlagName}</code>. Results are marked experimental
            everywhere they appear, including exports and reports.
          </p>

          {rexSource === 'multi_field' && (
            <div className="mt-4 space-y-3">
              <p className="text-[11px] text-amber-800 dark:text-amber-400">
                The three sources above are the first field. Add at least one more
                at a <strong>different</strong> static field — the surplus degree of
                freedom is what the χ² test uses. Three or more fields are needed
                before a scaling exponent α can be reported at all.
              </p>
              {extraFields.map((entry, index) => (
                <div key={index} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                  {(['r1', 'r2', 'noe'] as const).map((role) => {
                    const options = role === 'r1' ? r1Options
                      : role === 'r2' ? eligibleSources(analyses, 'R2') : noeOptions;
                    return (
                      <div key={role}>
                        <label className={labelCls} htmlFor={`extra-${index}-${role}`}>
                          {role === 'noe' ? 'hetNOE' : role.toUpperCase()} (field {index + 2})
                        </label>
                        <select
                          id={`extra-${index}-${role}`}
                          className={inputCls}
                          value={entry[role]}
                          onChange={(e) => {
                            const next = [...extraFields];
                            next[index] = { ...next[index], [role]: e.target.value };
                            setExtraFields(next);
                          }}
                        >
                          <option value="">Select…</option>
                          {options.map((a) => (
                            <option key={a.analysis_uuid} value={a.analysis_uuid}>
                              {a.name} {a.b0 != null ? `(${a.b0.toFixed(2)} MHz)` : '(no B₀)'}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                  <button
                    onClick={() => setExtraFields(extraFields.filter((_, i) => i !== index))}
                    className="px-3 py-2 text-xs font-bold text-red-700 dark:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                onClick={() => setExtraFields([...extraFields, { r1: '', r2: '', noe: '' }])}
                className="px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-400 border border-amber-300 dark:border-amber-700 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/30"
              >
                + Add a field
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
