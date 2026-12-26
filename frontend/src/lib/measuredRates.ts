/**
 * R1 and R2 measured in a relaxation analysis as starting values of a ChemEx fit: the rate of
 * each residue goes into parameters.toml. Whether it is then fitted or fixed is up to the method.
 *
 * The choice is not stored on its own. It is read back from the source of the values, so it
 * cannot disagree with the parameters file.
 */

import { type ParameterConfig, type ProfileRef, type ResidueParams, isResidueExcluded, withValue } from './parameterConfig';
import { B0_TOLERANCE_MHZ } from './spectralDensity';
import { parseSpinKey, type SpinSystemKey } from './spinSystem';

export type RateKey = 'r1_a' | 'r2_a';

export interface RateSourceAnalysis {
  analysis_uuid: string;
  name: string;
  analysis_type: string;
  status: string;
  parameters?: string;
  spectra?: Array<{ b0?: number | null }>;
}

export interface MeasuredRate {
  assignment?: string;
  rate?: number | null;
  rate_err?: number | null;
}

const fieldsOf = (spectra: Array<{ b0?: number | null }> | undefined): number[] =>
  (spectra ?? []).map(s => s.b0).filter((b): b is number => b != null);

/**
 * Relaxation rates depend on the field, and [R1_A] sets one starting value per residue for
 * every field. Says so when the rates and the CEST data are not all from one field.
 */
export function fieldNote(
  source: Pick<RateSourceAnalysis, 'spectra'>,
  cestSpectra: Array<{ b0?: number | null }>
): string | null {
  const target = fieldsOf(cestSpectra);
  if (target.length === 0) return null;
  if (Math.max(...target) - Math.min(...target) > B0_TOLERANCE_MHZ) return 'the CEST spectra are at several fields, and all start from the same rate';
  const other = fieldsOf(source.spectra).find(b => Math.abs(b - target[0]) > B0_TOLERANCE_MHZ);
  return other === undefined ? null : `measured at ${Math.round(other)} MHz, the CEST data at ${Math.round(target[0])} MHz`;
}

const isFrom = (params: ResidueParams, key: RateKey, id: string): boolean => {
  const source = params[key]?.source;
  return source?.kind === 'inherited' && source.sourceRunId === id;
};

/** How many residues have a rate from this analysis. */
export const countMeasuredRates = (config: ParameterConfig, key: RateKey, id: string): number =>
  Object.values(config.residues ?? {}).filter(p => isFrom(p, key, id)).length;

/** The analysis the measured rates came from, if any residue has one. */
export function measuredRateSource(config: ParameterConfig, key: RateKey): { id: string; label: string } | null {
  for (const params of Object.values(config.residues ?? {})) {
    const source = params?.[key]?.source;
    // "Starting values" from the last run are also 'inherited', but carry a label for an id.
    if (source?.kind === 'inherited' && source.sourceRunId !== source.sourceRunLabel) {
      return { id: source.sourceRunId, label: source.sourceRunLabel };
    }
  }
  return null;
}

/** Remove the measured rates; values the user typed stay. */
export function clearMeasuredRates(config: ParameterConfig, key: RateKey): ParameterConfig {
  const source = measuredRateSource(config, key);
  if (!source) return config;
  const residues: Record<string, ResidueParams> = {};
  for (const [resKey, params] of Object.entries(config.residues)) {
    const rest = { ...params };
    if (isFrom(params, key, source.id)) delete rest[key];
    if (Object.keys(rest).length > 0) residues[resKey] = rest;
  }
  return { ...config, residues };
}

const sameSpin = (a: SpinSystemKey, b: SpinSystemKey): boolean => a.matches(b) && a.spins[0] === b.spins[0];

/**
 * Write the measured rates into the config, replacing those of an earlier choice. A rate
 * belongs to a profile when residue, amino acid and nucleus agree; the residue number alone
 * would give a backbone 15N the rate of its side chain.
 */
export function applyMeasuredRates(
  config: ParameterConfig,
  key: RateKey,
  source: RateSourceAnalysis,
  rates: MeasuredRate[],
  profiles: ProfileRef[],
  at: string = new Date().toISOString()
): { config: ParameterConfig; count: number } {
  const targets = profiles.map(p => ({ residue: p.residue, spin: parseSpinKey(p.full_residue || p.residue) }));
  const excluded = excludedInSource(source).map(parseSpinKey);
  const cleared = clearMeasuredRates(config, key);
  const residues = { ...cleared.residues };
  const done = new Set<string>();

  for (const { assignment, rate, rate_err } of rates) {
    if (!assignment || rate == null || !Number.isFinite(rate) || rate <= 0) continue;
    const spin = parseSpinKey(assignment);
    if (!spin.resNum || excluded.some(e => sameSpin(e, spin))) continue;
    const resKey = targets.find(t => sameSpin(t.spin, spin))?.residue;
    if (!resKey || done.has(resKey)) continue;
    done.add(resKey);
    residues[resKey] = {
      ...residues[resKey],
      [key]: {
        ...withValue(residues[resKey]?.[key], Number(rate.toFixed(4)), {
          kind: 'inherited', sourceRunId: source.analysis_uuid, sourceRunLabel: source.name, at,
        }),
        err: rate_err ?? null,
      },
    };
  }
  return done.size ? { config: { ...cleared, residues }, count: done.size } : { config, count: 0 };
}

function excludedInSource(source: RateSourceAnalysis): string[] {
  try {
    const params = JSON.parse(source.parameters || '{}');
    return (params.excludedResidues ?? params.excluded_residues ?? []).map(String);
  } catch {
    return [];
  }
}

/** Residues in the fit without a value for the rate; ChemEx starts them from its own. */
export const residuesWithoutRate = (config: ParameterConfig, key: RateKey, profiles: ProfileRef[]): string[] =>
  profiles
    .filter(p => !config.residues?.[p.residue]?.[key] && !isResidueExcluded(config, p.residue, profiles))
    .map(p => p.residue);
