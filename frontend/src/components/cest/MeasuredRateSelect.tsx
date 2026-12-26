import React from 'react';
import {
  countMeasuredRates,
  fieldNote,
  measuredRateSource,
  type RateKey,
  type RateSourceAnalysis,
  residuesWithoutRate,
} from '../../lib/measuredRates';
import type { ParameterConfig, ProfileRef } from '../../lib/parameterConfig';
import { inputCls, labelCls } from '../chemex/styles';

interface MeasuredRateSelectProps {
  rateKey: RateKey;
  analyses: RateSourceAnalysis[];
  cestSpectra: Array<{ b0?: number }>;
  config: ParameterConfig;
  profiles: ProfileRef[];
  /** Why the choice can't be changed now, e.g. a running fit. */
  locked: string | null;
  onSelect: (rateKey: RateKey, source: RateSourceAnalysis | null) => void;
}

const shortList = (keys: string[]) => (keys.length > 6 ? `${keys.slice(0, 6).join(', ')} and ${keys.length - 6} more` : keys.join(', '));

/** Choose the R1 or R2 analysis whose rates are the starting values of the fit. */
export const MeasuredRateSelect: React.FC<MeasuredRateSelectProps> = ({
  rateKey, analyses, cestSpectra, config, profiles, locked, onSelect,
}) => {
  const rate = rateKey === 'r1_a' ? 'R1' : 'R2';
  const id = `cest-inherit-${rateKey}`;
  const options = (analyses || []).filter(a => a.analysis_type === rate && a.status === 'COMPLETED');
  const current = measuredRateSource(config, rateKey);
  const currentAnalysis = (analyses || []).find(a => a.analysis_uuid === current?.id);
  const missing = current ? residuesWithoutRate(config, rateKey, profiles) : [];
  const note = currentAnalysis ? fieldNote(currentAnalysis, cestSpectra) : null;
  const count = current ? countMeasuredRates(config, rateKey, current.id) : 0;

  return (
    <div>
      <label htmlFor={id} className={labelCls}>Inherit {rate} from Analysis</label>
      <select
        id={id}
        value={current?.id ?? ''}
        disabled={!!locked}
        onChange={e => onSelect(rateKey, options.find(a => a.analysis_uuid === e.target.value) ?? null)}
        className={inputCls}
      >
        <option value="">None (ChemEx default)</option>
        {options.map(a => <option key={a.analysis_uuid} value={a.analysis_uuid}>{a.name}</option>)}
        {current && !options.some(a => a.analysis_uuid === current.id) && (
          <option value={current.id}>{current.label} (no longer available)</option>
        )}
      </select>
      {locked && <p className="text-[11px] text-slate-900 dark:text-slate-200 mt-1">{locked}</p>}
      {current && (
        <p className="text-[11px] text-slate-900 dark:text-slate-200 mt-1">
          {rate}_A of {count} residue{count === 1 ? '' : 's'} starts from the measured rate.
          {missing.length > 0 && ` No rate for ${shortList(missing)}, which start${missing.length === 1 ? 's' : ''} from ChemEx's default.`}
        </p>
      )}
      {note && <p className="text-[11px] text-amber-800 dark:text-amber-500 mt-1">Rates depend on the field: {note}.</p>}
    </div>
  );
};
