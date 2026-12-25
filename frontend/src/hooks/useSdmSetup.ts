import { useCallback, useMemo, useState } from 'react';
import {
  checkFieldConsistency,
  constantsPayload,
  defaultConstantsForm,
  eligibleSources,
  R2_PROVENANCE_OPTIONS,
  r2SourceType,
  validateConstants,
  type ConstantsForm,
  type R2Provenance,
  type SourceAnalysisOption,
} from '../lib/spectralDensity';

/** The form of a spectral density mapping: its sources, constants and error method. */
export function useSdmSetup(analyses: SourceAnalysisOption[]) {
  const [r1Uuid, setR1Uuid] = useState('');
  const [r2Uuid, setR2Uuid] = useState('');
  const [noeUuid, setNoeUuid] = useState('');
  const [constants, setConstants] = useState<ConstantsForm>(defaultConstantsForm());
  const [variant, setVariant] = useState('farrow1995');
  const [errorMethod, setErrorMethod] = useState<'analytic' | 'monte_carlo'>('analytic');
  const [nReplicates, setNReplicates] = useState('2000');
  const [rexSource, setRexSource] = useState<'none' | 'cpmg_analysis' | 'multi_field'>('none');
  // The direct R2 experiment is the default; R2,0 from a CPMG fit is opt-in.
  const [r2Provenance, setR2Provenance] = useState<R2Provenance>('echo_decay');
  // Additional field triples, used only for multi-field consistency.
  const [extraFields, setExtraFields] = useState<
    Array<{ r1: string; r2: string; noe: string }>
  >([]);

  const r1Options = useMemo(() => eligibleSources(analyses, 'R1'), [analyses]);
  const r2Options = useMemo(
    () => eligibleSources(analyses, r2SourceType(r2Provenance)),
    [analyses, r2Provenance],
  );
  const noeOptions = useMemo(() => eligibleSources(analyses, 'hetNOE'), [analyses]);

  const chosen = useMemo(
    () => [
      { role: 'R1', source: r1Options.find((a) => a.analysis_uuid === r1Uuid) ?? null },
      { role: 'R2', source: r2Options.find((a) => a.analysis_uuid === r2Uuid) ?? null },
      { role: 'hetNOE', source: noeOptions.find((a) => a.analysis_uuid === noeUuid) ?? null },
    ],
    [r1Options, r2Options, noeOptions, r1Uuid, r2Uuid, noeUuid],
  );

  // A multi-field CPMG fit legitimately spans several fields, and the backend
  // picks the R2,0 block matching R1/hetNOE. Comparing it against an
  // arbitrary one of its own fields here would reject a valid setup, so the
  // CPMG source sits out of this check.
  const fieldCheck = useMemo(
    () =>
      checkFieldConsistency(
        r2Provenance === 'cpmg_r2_0'
          ? chosen.filter((c) => c.role !== 'R2')
          : chosen,
      ),
    [chosen, r2Provenance],
  );
  const constantIssues = useMemo(() => validateConstants(constants), [constants]);
  const r2Option = R2_PROVENANCE_OPTIONS.find((o) => o.value === r2Provenance)!;
  const complete =
    !!r1Uuid && !!r2Uuid && !!noeUuid && fieldCheck.ok && constantIssues.length === 0;

  /** Fill the form from the saved `analysis.parameters`. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const restore = useCallback((params: any) => {
    if (params.source_r1_analysis_uuid) setR1Uuid(params.source_r1_analysis_uuid);
    if (params.source_r2_analysis_uuid) setR2Uuid(params.source_r2_analysis_uuid);
    if (params.source_noe_analysis_uuid) setNoeUuid(params.source_noe_analysis_uuid);
    if (params.variant) setVariant(params.variant);
    if (params.error_method) setErrorMethod(params.error_method);
    if (params.r2_provenance) setR2Provenance(params.r2_provenance);
    if (params.rex_source) setRexSource(params.rex_source);
    if (params.constants) {
      const c = params.constants;
      setConstants({
        mode: c.r_nh_angstrom != null ? 'custom' : 'preset',
        rNhPreset: c.r_nh_preset ?? '1.02',
        deltaSigmaPreset: c.delta_sigma_preset ?? '-160',
        rNhAngstrom: String(c.r_nh_angstrom ?? '1.02'),
        deltaSigmaPpm: String(c.delta_sigma_ppm ?? '-160'),
      });
    }
  }, []);

  /** The form as the run request wants it; `rexEnabled` is the server's feature flag. */
  const requestBody = (rexEnabled: boolean) => {
    const body: Record<string, unknown> = {
      source_r1_analysis_uuid: r1Uuid,
      source_r2_analysis_uuid: r2Uuid,
      source_noe_analysis_uuid: noeUuid,
      constants: constantsPayload(constants),
      variant,
      error_method: errorMethod,
      n_replicates: Number(nReplicates) || 2000,
      r2_provenance: r2Provenance,
    };
    if (rexEnabled && rexSource !== 'none') {
      body.rex_source = rexSource;
      if (rexSource === 'multi_field') {
        body.additional_field_sources = extraFields.map((f) => ({
          source_r1_analysis_uuid: f.r1,
          source_r2_analysis_uuid: f.r2,
          source_noe_analysis_uuid: f.noe,
        }));
      }
    }
    return body;
  };

  return {
    r1Uuid, setR1Uuid, r2Uuid, setR2Uuid, noeUuid, setNoeUuid, constants, setConstants,
    variant, setVariant, errorMethod, setErrorMethod, nReplicates, setNReplicates, rexSource,
    setRexSource, r2Provenance, setR2Provenance, extraFields, setExtraFields, r1Options,
    r2Options, noeOptions, r2Option, fieldCheck, constantIssues, complete, restore,
    requestBody,
  };
}

export type SdmSetup = ReturnType<typeof useSdmSetup>;
