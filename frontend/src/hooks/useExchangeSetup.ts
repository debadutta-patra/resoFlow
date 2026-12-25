import { useState } from 'react';
import type { B1DistributionConfig } from '../components/cest/NestedConfigGroup';

/** The setup form of a combined exchange analysis: its spectra, modules, CEST filters and CPMG timing. */
export function useExchangeSetup() {
  const [selectedSpectrumIds, setSelectedSpectrumIds] = useState<number[]>([]);
  const [useHeight, setUseHeight] = useState<boolean>(false); // amplitude by default
  const [cestModuleName, setCestModuleName] = useState<string>('cest_15n');
  const [cpmgModuleName, setCpmgModuleName] = useState<string>('cpmg_15n_ip');
  const [b1Distribution, setB1Distribution] = useState<B1DistributionConfig>({ type: 'dephasing' });
  const [filterOffsets, setFilterOffsets] = useState<Array<[number, number]>>([]);
  const [filterOffsetsBySpectrum, setFilterOffsetsBySpectrum] = useState<Record<number, Array<[number, number]>>>({});
  const [filterPlanes, setFilterPlanes] = useState<number[]>([]);
  const [dataError, setDataError] = useState<'file' | 'scatter'>('scatter');
  const [cpmgTimeT2, setCpmgTimeT2] = useState<number>(0.04);
  const [cpmgCarrier, setCpmgCarrier] = useState<number>(117.0);

  const toggleSpectrumSelection = (id: number) => {
    setSelectedSpectrumIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  /** Fill the form from a saved configuration. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const restore = (cfg: any) => {
    if (cfg.spectrum_ids) setSelectedSpectrumIds(cfg.spectrum_ids);
    if (cfg.use_height !== undefined) setUseHeight(cfg.use_height);
    if (cfg.cest_module_name) setCestModuleName(cfg.cest_module_name);
    if (cfg.cpmg_module_name) setCpmgModuleName(cfg.cpmg_module_name);
  };

  /** The form as the request that writes the experiment files wants it. */
  const generateRequest = {
    spectrum_ids: selectedSpectrumIds,
    use_height: useHeight,
    cest_module_name: cestModuleName,
    cpmg_module_name: cpmgModuleName,
    b1_distribution: b1Distribution,
    filter_offsets: filterOffsets,
    filter_offsets_by_spectrum: filterOffsetsBySpectrum,
    data_error: dataError,
    cpmg_time_t2: cpmgTimeT2,
    cpmg_carrier: cpmgCarrier,
  };

  /** The part of the configuration this form is saved as. */
  const config = { ...generateRequest, filter_planes: filterPlanes };

  return {
    selectedSpectrumIds, toggleSpectrumSelection, useHeight, setUseHeight, cestModuleName,
    setCestModuleName, cpmgModuleName, setCpmgModuleName, b1Distribution, setB1Distribution,
    filterOffsets, setFilterOffsets, filterOffsetsBySpectrum, setFilterOffsetsBySpectrum,
    filterPlanes, setFilterPlanes, dataError, setDataError, cpmgTimeT2, setCpmgTimeT2,
    cpmgCarrier, setCpmgCarrier, restore, config, generateRequest,
  };
}

export type ExchangeSetup = ReturnType<typeof useExchangeSetup>;
