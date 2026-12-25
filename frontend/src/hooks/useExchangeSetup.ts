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
  const [cpmgDataError, setCpmgDataError] = useState<'duplicates' | 'file'>('duplicates');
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
    if (cfg.b1_distribution?.type) setB1Distribution(cfg.b1_distribution);
    if (Array.isArray(cfg.filter_offsets)) setFilterOffsets(cfg.filter_offsets);
    if (cfg.filter_offsets_by_spectrum) setFilterOffsetsBySpectrum(cfg.filter_offsets_by_spectrum);
    if (Array.isArray(cfg.filter_planes)) setFilterPlanes(cfg.filter_planes);
    if (cfg.data_error) setDataError(cfg.data_error);
    if (cfg.cpmg_data_error) setCpmgDataError(cfg.cpmg_data_error);
    if (cfg.cpmg_time_t2 != null) setCpmgTimeT2(cfg.cpmg_time_t2);
    if (cfg.cpmg_carrier != null) setCpmgCarrier(cfg.cpmg_carrier);
  };

  /** The form as it is saved, and as the request that writes the experiment files wants it. */
  const config = {
    spectrum_ids: selectedSpectrumIds,
    use_height: useHeight,
    cest_module_name: cestModuleName,
    cpmg_module_name: cpmgModuleName,
    b1_distribution: b1Distribution,
    filter_offsets: filterOffsets,
    filter_offsets_by_spectrum: filterOffsetsBySpectrum,
    filter_planes: filterPlanes,
    data_error: dataError,
    cpmg_data_error: cpmgDataError,
    cpmg_time_t2: cpmgTimeT2,
    cpmg_carrier: cpmgCarrier,
  };

  return {
    selectedSpectrumIds, toggleSpectrumSelection, useHeight, setUseHeight, cestModuleName,
    setCestModuleName, cpmgModuleName, setCpmgModuleName, b1Distribution, setB1Distribution,
    filterOffsets, setFilterOffsets, filterOffsetsBySpectrum, setFilterOffsetsBySpectrum,
    filterPlanes, setFilterPlanes, dataError, setDataError, cpmgDataError, setCpmgDataError,
    cpmgTimeT2, setCpmgTimeT2, cpmgCarrier, setCpmgCarrier, restore, config,
  };
}

export type ExchangeSetup = ReturnType<typeof useExchangeSetup>;
