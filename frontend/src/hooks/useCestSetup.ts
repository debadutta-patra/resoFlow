import { useEffect, useMemo, useState } from 'react';
import type { CestSpectrum } from '../components/cest/types';
import type { B1DistributionConfig } from '../components/cest/NestedConfigGroup';

/* eslint-disable @typescript-eslint/no-explicit-any -- module values are free-form, as in the engine's files */

/** The setup form of a CEST analysis: its spectra, experiment module and profile filters. */
export function useCestSetup(cestSpectra: CestSpectrum[]) {
  const [selectedSpectrumIds, setSelectedSpectrumIds] = useState<number[]>([]);
  const [useHeight, setUseHeight] = useState(false); // amplitude by default
  const [r1AnalysisUuid, setR1AnalysisUuid] = useState('');
  const [r2AnalysisUuid, setR2AnalysisUuid] = useState('');
  const [selectedModule, setSelectedModule] = useState<string>('cest_15n');
  const [moduleExtraValues, setModuleExtraValues] = useState<Record<string, any>>({
    carrier_dec: 8.5,
    b1_frq_dec: 2000.0,
    d1: 1.0,
    taua: 0.002,
  });
  const [moduleFlags, setModuleFlags] = useState<Record<string, boolean>>({
    antitrosy: false,
    eta_block: false,
  });
  const [b1Distribution, setB1Distribution] = useState<B1DistributionConfig>({
    type: 'dephasing',
  });
  const [filterOffsets, setFilterOffsets] = useState<Array<[number, number]>>([[0.0, 25.0]]);
  const [filterOffsetsBySpectrum, setFilterOffsetsBySpectrum] = useState<Record<number, Array<[number, number]>>>({});
  const [filterPlanes, setFilterPlanes] = useState<number[]>([]);
  const [dataError, setDataError] = useState<'file' | 'scatter'>('scatter');

  const handleUpdateFilterOffsetsForSpectrum = (spectrumId: number, offsets: Array<[number, number]>) => {
    setFilterOffsetsBySpectrum(prev => ({
      ...prev,
      [spectrumId]: offsets,
    }));
    setFilterOffsets(offsets);
  };

  const handleResetFilterOffsetsForSpectrum = (spectrumId: number) => {
    const s = cestSpectra.find(x => x.id === spectrumId);
    const b1Val = s?.b1 != null ? Number(s.b1) : 25.0;
    handleUpdateFilterOffsetsForSpectrum(spectrumId, [[0.0, b1Val]]);
  };

  useEffect(() => {
    if (selectedSpectrumIds.length > 0 && cestSpectra.length > 0) {
      setFilterOffsetsBySpectrum(prev => {
        let changed = false;
        const next = { ...prev };
        selectedSpectrumIds.forEach(id => {
          if (!next[id]) {
            const s = cestSpectra.find(x => x.id === id);
            const b1Val = s?.b1 != null ? Number(s.b1) : 25.0;
            next[id] = [[0.0, b1Val]];
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
  }, [selectedSpectrumIds, cestSpectra]);

  const selectedCestSpectra = useMemo(
    () => cestSpectra.filter(s => selectedSpectrumIds.includes(s.id)),
    [cestSpectra, selectedSpectrumIds]
  );
  const toggleSpectrumSelection = (id: number) => {
    setSelectedSpectrumIds(prev => {
      const isSelected = prev.includes(id);
      if (!isSelected && !filterOffsetsBySpectrum[id]) {
        const s = cestSpectra.find(x => x.id === id);
        const b1Val = s?.b1 != null ? Number(s.b1) : 25.0;
        setFilterOffsetsBySpectrum(curr => ({
          ...curr,
          [id]: [[0.0, b1Val]],
        }));
      }
      return isSelected ? prev.filter(x => x !== id) : [...prev, id];
    });
  };

  /** Fill the form from a saved configuration. */
  const restore = (c: any) => {
    if (c.spectrum_ids) setSelectedSpectrumIds(c.spectrum_ids);
    if (c.selected_module) setSelectedModule(c.selected_module);
    if (typeof c.use_height === 'boolean') setUseHeight(c.use_height);
    if (c.module_extra_values) setModuleExtraValues(c.module_extra_values);
    if (c.module_flags) setModuleFlags(c.module_flags);
    if (c.b1_distribution) setB1Distribution(c.b1_distribution);
    if (c.filter_offsets_by_spectrum && typeof c.filter_offsets_by_spectrum === 'object') {
      setFilterOffsetsBySpectrum(c.filter_offsets_by_spectrum);
    }
    if (c.filter_offsets) setFilterOffsets(c.filter_offsets);
    if (c.filter_planes) setFilterPlanes(c.filter_planes);
    if (c.data_error) setDataError(c.data_error);
  };

  /** The part of the configuration this form is saved as. */
  const config = {
    spectrum_ids: selectedSpectrumIds,
    selected_module: selectedModule,
    module_extra_values: moduleExtraValues,
    module_flags: moduleFlags,
    b1_distribution: b1Distribution,
    filter_offsets_by_spectrum: filterOffsetsBySpectrum,
    filter_offsets: filterOffsetsBySpectrum,
    filter_planes: filterPlanes,
    data_error: dataError,
  };

  /** The form as the request that writes the experiment files wants it. */
  const generateRequest = {
    spectrum_ids: selectedSpectrumIds,
    use_height: useHeight,
    selected_module: selectedModule,
    b1_distribution: b1Distribution,
    filter_offsets_by_spectrum: filterOffsetsBySpectrum,
    filter_offsets: filterOffsetsBySpectrum,
    filter_planes: filterPlanes,
    data_error: dataError,
    ...moduleExtraValues,
    ...moduleFlags,
  };

  return {
    selectedSpectrumIds, setSelectedSpectrumIds, useHeight, setUseHeight, r1AnalysisUuid,
    setR1AnalysisUuid, r2AnalysisUuid, setR2AnalysisUuid, selectedModule, setSelectedModule,
    moduleExtraValues, setModuleExtraValues, moduleFlags, setModuleFlags, b1Distribution,
    setB1Distribution, filterOffsets, setFilterOffsets, filterOffsetsBySpectrum,
    setFilterOffsetsBySpectrum, filterPlanes, setFilterPlanes, dataError, setDataError,
    selectedCestSpectra, toggleSpectrumSelection, handleUpdateFilterOffsetsForSpectrum,
    handleResetFilterOffsetsForSpectrum, restore, config, generateRequest,
  };
}

export type CestSetup = ReturnType<typeof useCestSetup>;
