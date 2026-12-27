import React from 'react';
import { AlertCircle, CheckCircle2, Search } from 'lucide-react';
import {
  canBeNumber, EXPERIMENT_TYPES, isCpmg, type NumberField, type PathField, type SpectrumForm, type SpectrumRecord,
} from '../../lib/spectrumInfo';
import { inputCls, labelCls, sectionCls } from '../chemex/styles';

const headingCls = 'text-sm font-bold text-slate-900 dark:text-slate-200 mb-3';
const hintCls = 'mt-1.5 text-[11px] text-slate-900 dark:text-slate-200';

/** Whether the file of a path is there. Nothing where that is not known. */
export const DiskBadge = ({ exists }: { exists?: boolean | null }) => {
  if (exists == null) return null;
  const Icon = exists ? CheckCircle2 : AlertCircle;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-medium normal-case tracking-normal whitespace-nowrap ${exists ? 'text-emerald-800 dark:text-emerald-500' : 'text-amber-800 dark:text-amber-400'}`}>
      <Icon className="w-3.5 h-3.5" />
      {exists ? 'Verified on disk' : 'File not found on disk'}
    </span>
  );
};

interface SpectrumInfoTabProps {
  spectrum: SpectrumRecord;
  form: SpectrumForm;
  onChange: (patch: Partial<SpectrumForm>) => void;
  onBrowse: (field: PathField) => void;
  onUnlink: () => void;
}

/** What the user tells about the spectrum: its files, the experiment, and results made elsewhere. */
const SpectrumInfoTab: React.FC<SpectrumInfoTabProps> = ({ spectrum, form, onChange, onBrowse, onUnlink }) => {
  const type = form.experiment_type;

  const pathField = (field: PathField, label: string, { hint, note, placeholder }: { hint?: string; note?: string; placeholder?: string } = {}) => (
    <div>
      <label htmlFor={field} className={`${labelCls} flex flex-wrap items-center gap-x-2`}>
        {label}
        {note && <span className="font-normal normal-case tracking-normal">{note}</span>}
        {form[field] &&
          (form[field] !== (spectrum[field] || '')
            ? <span className="text-[11px] font-medium normal-case tracking-normal text-blue-700 dark:text-blue-500">(Unsaved)</span>
            : <DiskBadge exists={spectrum[`${field}_exists`]} />)}
      </label>
      <div className="flex gap-2">
        <input
          id={field}
          name={field}
          type="text"
          value={form[field]}
          onChange={event => onChange({ [field]: event.target.value })}
          placeholder={placeholder}
          className={`${inputCls} flex-1 min-w-0 font-mono`}
        />
        <button
          type="button"
          onClick={() => onBrowse(field)}
          aria-label={`Browse for ${label}`}
          title={`Browse for ${label}`}
          className="px-3 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-200 transition-colors"
        >
          <Search className="w-4 h-4" />
        </button>
      </div>
      {hint && <p className={hintCls}>{hint}</p>}
    </div>
  );

  const numberField = (field: NumberField, label: string, unit: string, placeholder: string, hint?: string) => {
    const isWrong = !canBeNumber(form[field]);
    return (
      <div>
        <label htmlFor={field} className={labelCls}>{label} <span className="normal-case">({unit})</span></label>
        <input
          id={field}
          name={field}
          type="text"
          inputMode="decimal"
          value={form[field]}
          onChange={event => onChange({ [field]: event.target.value })}
          placeholder={`e.g. ${placeholder}`}
          aria-invalid={isWrong}
          className={`${inputCls} ${isWrong ? '!border-red-500 !ring-red-500' : ''}`}
        />
        {isWrong && <p className="mt-1 text-xs text-red-700 dark:text-red-500">Must be a valid number</p>}
        {hint && <p className={hintCls}>{hint}</p>}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className={`${sectionCls} space-y-4`}>
          <h4 className={headingCls}>Spectrum</h4>
          {pathField('file_path', 'Spectrum File Path', {
            placeholder: '/path/to/spectrum.ft2',
            hint: 'Path to NMRPipe processed spectrum (.ft2) or Bruker pdata directory.',
          })}
          {pathField('peaklist_path', 'Peaklist Path')}
          <div className="grid grid-cols-2 gap-4">
            {numberField('b0', 'B0', 'MHz', '600.13', 'Spectrometer frequency (auto-extracted from FT2 if available)')}
            {numberField('temperature', 'Temperature', 'K', '298.0')}
          </div>
        </div>

        <div className={`${sectionCls} space-y-4`}>
          <h4 className={headingCls}>Experiment</h4>
          <div>
            <label htmlFor="experiment_type" className={labelCls}>Experiment Type</label>
            <select
              id="experiment_type"
              name="experiment_type"
              value={type}
              onChange={event => onChange({ experiment_type: event.target.value })}
              className={inputCls}
            >
              <option value="">Select type...</option>
              {EXPERIMENT_TYPES.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>

          {type === 'T1' && pathField('vdlist_path', 'VD List Path')}

          {type === 'T2' && pathField('vclist_path', 'VC List Path')}
          {type === 'T2' && numberField('delay', 'Delay', 's', '0.01')}

          {isCpmg(type) && pathField('vclist_path', 'VC List Path', {
            note: '(Number of CPMG cycles)',
            placeholder: 'e.g. vclist with 0, 2, 4, 8... (optional if VD List provided)',
          })}
          {isCpmg(type) && pathField('vdlist_path', 'VD List Path', {
            note: '(Frequencies in Hz or delays in s)',
            placeholder: 'e.g. vdlist with 0, 50, 100, 200... (optional if VC List provided)',
            hint: 'Provide either VC List (cycle counts) or VD List (frequencies/delays). If VD List is provided, cycle counts are automatically calculated as ncyc = round(ν_cpmg × t_relax).',
          })}
          {isCpmg(type) && numberField('t_relax', 'T-Relax', 's', '0.4')}

          {type === 'CEST' && (
            <>
              {pathField('f3list_path', 'F3 List Path')}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {numberField('b1', 'B1', 'Hz', '25.0')}
                {numberField('t_relax', 'T-Relax', 's', '0.5')}
                {numberField('carrier', 'Carrier', 'ppm', '118.0')}
              </div>
              <p className={hintCls}>Carrier: 15N carrier frequency used during CEST irradiation.</p>
            </>
          )}

          {type === 'hetNOE' && (
            <div>
              <label htmlFor="hetnoe_mode" className={labelCls}>hetNOE Sequence</label>
              <select
                id="hetnoe_mode"
                name="hetnoe_mode"
                value={form.hetnoe_mode}
                onChange={event => onChange({ hetnoe_mode: event.target.value })}
                className={inputCls}
              >
                <option value="">Select sequence...</option>
                <option value="0,1">0, 1 (No-Sat, Sat)</option>
                <option value="1,0">1, 0 (Sat, No-Sat)</option>
              </select>
            </div>
          )}
        </div>
      </div>

      <div className={`${sectionCls} space-y-4`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-200 flex items-center gap-2">
              Peak Fitting Results Data
              {spectrum.is_fitted && (
                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-500 border border-emerald-200 dark:border-emerald-800">
                  Fitted
                </span>
              )}
            </h4>
            <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
              Linked results JSON file containing fitted peak parameters, linewidths, and clusters.
            </p>
          </div>
          {(spectrum.is_fitted || form.results_json_path) && (
            <button
              type="button"
              onClick={onUnlink}
              title="Unlink and clear fitting results from this spectrum"
              className="px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-red-700 dark:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg border border-red-200 dark:border-red-900/60 transition-colors"
            >
              Unlink Fitting Data
            </button>
          )}
        </div>
        {pathField('results_json_path', 'Results JSON Path', {
          placeholder: '/path/to/peak_fitting_results.json',
          hint: 'Path to peak fitting output JSON. Updating and saving will link the results to this spectrum.',
        })}
      </div>
    </div>
  );
};

export default SpectrumInfoTab;
