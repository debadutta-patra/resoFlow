import { useMemo, useState } from 'react';
import { CPMG_MODULES } from '../components/cpmg/CpmgModuleSelector';
import type { CpmgSpectrum } from '../components/cpmg/types';

/** The setup form of a CPMG analysis: its spectra, experiment module and pulse parameters. */
export function useCpmgSetup(spectra: CpmgSpectrum[]) {
  const [selectedSpectrumIds, setSelectedSpectrumIds] = useState<number[]>([]);
  const [selectedParentModule, setSelectedParentModule] = useState<string>("cpmg_15n_ip");
  const [is0013, setIs0013] = useState(false);
  const [isAntiTrosy, setIsAntiTrosy] = useState(false);
  const [isSmallProtein, setIsSmallProtein] = useState(false);
  const [isDoubleQuantum, setIsDoubleQuantum] = useState(false);

  const [setupValues, setSetupValues] = useState<{
    time_t2: number;
    carrier: number;
    pw90: number;
    data_error: "duplicates" | "file";
    carrier_h?: number;
    carrier_n?: number;
    pw90_h?: number;
    pw90_n?: number;
    taub?: number;
    t_zeta?: number;
    ncyc_max?: number;
    temperature?: number;
    p_total?: number;
    l_total?: number;
  }>({
    time_t2: 0.04,
    carrier: 117.0,
    pw90: 35.0e-6,
    data_error: "duplicates",
    temperature: 298.15,
  });

  const [useHeight, setUseHeight] = useState(false); // amplitude by default

  const moduleDef = useMemo(
    () => CPMG_MODULES.find((m) => m.id === selectedParentModule) || CPMG_MODULES[0],
    [selectedParentModule]
  );

  const resolvedModuleName = useMemo(() => {
    if (is0013 && moduleDef.has0013Variant) {
      return `${moduleDef.id}_0013`;
    }
    return moduleDef.id;
  }, [moduleDef, is0013]);

  const selectedSpectraFields = useMemo(() => {
    const selected = spectra.filter((s) => selectedSpectrumIds.includes(s.id));
    const b0Set = new Set<number>();
    selected.forEach((s) => b0Set.add(s.b0 || 600.0));
    return Array.from(b0Set).sort((a, b) => a - b);
  }, [spectra, selectedSpectrumIds]);

  /** Fill the form from a saved configuration. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const restore = (c: any) => {
    if (c.selectedSpectrumIds) setSelectedSpectrumIds(c.selectedSpectrumIds);
    if (c.selectedParentModule) setSelectedParentModule(c.selectedParentModule);
    if (typeof c.useHeight === 'boolean') setUseHeight(c.useHeight);
    if (c.is0013 !== undefined) setIs0013(c.is0013);
    if (c.isAntiTrosy !== undefined) setIsAntiTrosy(c.isAntiTrosy);
    if (c.isSmallProtein !== undefined) setIsSmallProtein(c.isSmallProtein);
    if (c.isDoubleQuantum !== undefined) setIsDoubleQuantum(c.isDoubleQuantum);
    if (c.setupValues) setSetupValues(c.setupValues);
  };

  /** The part of the configuration this form is saved as. */
  const config = {
    selectedSpectrumIds,
    selectedParentModule,
    resolvedModuleName,
    useHeight,
    is0013,
    isAntiTrosy,
    isSmallProtein,
    isDoubleQuantum,
    setupValues,
  };

  /** The form as the request that writes the experiment files wants it. */
  const generateRequest = {
    spectrum_ids: selectedSpectrumIds,
    selected_module: resolvedModuleName,
    time_t2: setupValues.time_t2,
    carrier: setupValues.carrier,
    pw90: setupValues.pw90,
    data_error: setupValues.data_error,
    use_height: useHeight,
    carrier_h: setupValues.carrier_h,
    carrier_n: setupValues.carrier_n,
    pw90_h: setupValues.pw90_h,
    pw90_n: setupValues.pw90_n,
    taub: setupValues.taub,
    t_zeta: setupValues.t_zeta,
    ncyc_max: setupValues.ncyc_max,
    small_protein: isSmallProtein,
    antitrosy: isAntiTrosy,
    dq_flg: isDoubleQuantum,
  };

  return {
    selectedSpectrumIds, setSelectedSpectrumIds, selectedParentModule, setSelectedParentModule,
    is0013, setIs0013, isAntiTrosy, setIsAntiTrosy, isSmallProtein, setIsSmallProtein,
    isDoubleQuantum, setIsDoubleQuantum, setupValues, setSetupValues, useHeight, setUseHeight,
    moduleDef, resolvedModuleName, selectedSpectraFields, restore, config, generateRequest,
  };
}

export type CpmgSetup = ReturnType<typeof useCpmgSetup>;
