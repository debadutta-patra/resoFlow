import { useMemo, useState } from 'react';
import { surfaceFromClusterFit } from '../lib/clusterFigure';
import { isResidueExcluded } from '../lib/residueExclusion';
import type { SpectrumRecord } from '../lib/spectrumInfo';
import api from '../services/api';

export interface SpectrumData {
  xs_pos: (number | null)[];
  ys_pos: (number | null)[];
  xs_neg: (number | null)[];
  ys_neg: (number | null)[];
  xlabel: string;
  ylabel: string;
  estimated_noise: number;
  base_level?: number;
  auto_base_level_sigma?: number;
}

/** A row of the peak table that is fitted, with the names of the columns in its file. */
export interface LoadedPeak {
  ASS?: string;
  RES_NUM?: number | string;
  RES_NAME?: string;
  X_PPM: number;
  Y_PPM: number;
  X_RADIUS_PPM?: number;
  Y_RADIUS_PPM?: number;
  CLUSTID?: number;
  MEMCNT?: number;
}

const DEFAULT_CONFIG = {
  peaklist_format: 'csv',
  x_radius_ppm: 0.04,
  y_radius_ppm: 0.4,
  lineshape: 'PV',
  fit_method: 'leastsq',
  clustering_method: 'auto',
  struc_el: 'disk',
  struc_size: [3],
  noise: null as number | null,
  max_cluster_size: null as number | null,
  to_fix: ['fraction', 'sigma', 'center'],
  processors: 4,
  use_persistent_peaktable: false,
};

export type FitConfig = typeof DEFAULT_CONFIG;

const detailOf = (err: any, fallback: string): string => {
  const detail = err.response?.data?.detail;
  return typeof detail === 'string' ? detail : fallback;
};

interface Options {
  /** `/api/projects/…/spectra/…` */
  base: string;
  onSpectrum: (spectrum: SpectrumRecord) => void;
  onMessage: (message: string) => void;
  /** The spectrum could not be drawn. */
  onError: (message: string) => void;
}

/**
 * The contours, the loaded peaks and how to fit them. Held by the page, so that edited peaks
 * survive a look at another step.
 */
export function useSpectrumViewer({ base, onSpectrum, onMessage, onError }: Options) {
  const [data, setData] = useState<SpectrumData | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [contours, setContours] = useState({ baseLevel: 0, multiplier: 1.4, count: 20 });

  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [peaks, setPeaks] = useState<LoadedPeak[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [xRange, setXRange] = useState<[number, number] | null>(null);
  const [yRange, setYRange] = useState<[number, number] | null>(null);
  // Text, not numbers: a controlled number input reports an empty value while the user is
  // still typing "-", which would wipe the minus sign.
  const [xShift, setXShift] = useState('0');
  const [yShift, setYShift] = useState('0');

  const [error, setError] = useState('');
  const [isSavingPeaks, setIsSavingPeaks] = useState(false);
  const [clusterFit, setClusterFit] = useState<any>(null);
  const [isFittingCluster, setIsFittingCluster] = useState(false);
  const [clusterError, setClusterError] = useState('');
  const clusterSurface = useMemo(() => (clusterFit ? surfaceFromClusterFit(clusterFit) : null), [clusterFit]);

  /** Take over what is saved with the spectrum. */
  const restore = (spectrum: SpectrumRecord) => {
    setExcluded(spectrum.excluded_residues || []);
    setXShift(String(spectrum.x_shift_offset ?? 0));
    setYShift(String(spectrum.y_shift_offset ?? 0));
  };

  const draw = async (level = contours.baseLevel) => {
    try {
      onError('');
      setIsDrawing(true);
      const response = await api.get(`${base}/data?base_level=${level}&multiplier=${contours.multiplier}&number_contours=${contours.count}`);
      setData(response.data);
      // A level of 0 lets the server choose one from the noise.
      const used = level === 0 && response.data.base_level ? response.data.base_level : level;
      setContours(previous => (previous.baseLevel === contours.baseLevel ? { ...previous, baseLevel: used } : previous));
    } catch (err) {
      onError(detailOf(err, 'Failed to load spectrum data. Note: The database file_path might be invalid or nmrglue failed to parse it.'));
    } finally {
      setIsDrawing(false);
    }
  };

  const updateConfig = (patch: Partial<FitConfig>) => setConfig(previous => ({ ...previous, ...patch }));
  const clustering = {
    peaklist_format: config.peaklist_format,
    clustering_method: config.clustering_method,
    struc_el: config.struc_el,
    struc_size: config.struc_size,
  };

  const showPeaks = (loaded: LoadedPeak[]) => {
    setPeaks(loaded);
    setSelected([]);
    setError('');
  };

  /** Number of peaks outside the spectrum, which were left out. */
  const loadPeaks = async (): Promise<number> => {
    try {
      const response = await api.post(`${base}/fitting/preview-clusters`, {
        ...clustering,
        x_radius_ppm: config.x_radius_ppm,
        y_radius_ppm: config.y_radius_ppm,
        use_persistent_peaktable: config.use_persistent_peaktable,
      });
      showPeaks(response.data.peaks || []);
      return response.data.out_of_range_dropped || 0;
    } catch (err) {
      setError(detailOf(err, 'Could not load peaks from file. Make sure the peaklist path is correct.'));
      return 0;
    }
  };

  const recluster = async () => {
    try {
      const response = await api.post(`${base}/fitting/recluster`, {
        ...clustering,
        peaks,
        dims: [0, 1, 2],
        use_persistent_peaktable: config.use_persistent_peaktable,
      });
      showPeaks(response.data.peaks || []);
    } catch (err) {
      setError(detailOf(err, 'Could not recluster peaks.'));
    }
  };

  const savePeaks = async () => {
    try {
      setIsSavingPeaks(true);
      await api.post(`${base}/fitting/recluster`, { ...clustering, peaks, dims: [0, 1, 2] });
      onMessage('Peaks saved to persistent JSON!');
    } catch (err: any) {
      setError(`Failed to save peaks: ${detailOf(err, err.message)}`);
    } finally {
      setIsSavingPeaks(false);
    }
  };

  const applyShifts = async () => {
    try {
      setError('');
      const x = parseFloat(xShift) || 0;
      const y = parseFloat(yShift) || 0;
      const response = await api.put(base, { x_shift_offset: x, y_shift_offset: y });
      onSpectrum(response.data);
      setXShift(String(x));
      setYShift(String(y));
      const dropped = await loadPeaks();
      const signed = (value: number) => `${value >= 0 ? '+' : ''}${value}`;
      onMessage(
        `Referencing offsets applied (X ${signed(x)}, Y ${signed(y)} ppm).` +
          (dropped > 0 ? ` ${dropped} peak(s) fall outside the spectrum at this correction and were dropped.` : ''),
      );
    } catch (err) {
      setError(detailOf(err, 'Could not save the referencing offsets.'));
    }
  };

  const isExcluded = (peak: LoadedPeak) => isResidueExcluded(peak.RES_NUM ?? peak.ASS, excluded);

  const saveExcluded = async (next: string[], problem: string) => {
    const previous = excluded;
    setExcluded(next);
    try {
      const response = await api.put(base, { excluded_residues: next });
      onSpectrum(response.data);
    } catch (err) {
      setExcluded(previous);
      setError(detailOf(err, problem));
    }
  };

  const toggleExclusion = (peak: LoadedPeak) => {
    const token = String(peak.RES_NUM ?? peak.ASS ?? '').trim();
    if (!token) return;
    const next = excluded.includes(token) ? excluded.filter(residue => residue !== token) : [...excluded, token];
    void saveExcluded(next, 'Could not save the residue exclusion.');
  };

  const fitCluster = async (clusterId: number) => {
    try {
      setIsFittingCluster(true);
      setClusterError('');
      setClusterFit(null);
      const response = await api.post(`${base}/fitting/fit-cluster`, {
        ...clustering,
        cluster_id: clusterId,
        peaks,
        x_radius_ppm: config.x_radius_ppm,
        y_radius_ppm: config.y_radius_ppm,
        lineshape: config.lineshape,
        fit_method: config.fit_method,
        noise: config.noise || undefined,
        use_persistent_peaktable: config.use_persistent_peaktable,
        to_fix: config.to_fix,
      });
      setClusterFit(response.data);
    } catch (err) {
      setClusterError(detailOf(err, 'Cluster fitting failed.'));
    } finally {
      setIsFittingCluster(false);
    }
  };

  return {
    data, isDrawing, draw, contours, setContours,
    config, updateConfig,
    peaks, setPeaks, selected, setSelected, loadPeaks, recluster, savePeaks, isSavingPeaks,
    xRange, setXRange, yRange, setYRange,
    xShift, setXShift, yShift, setYShift, applyShifts,
    excluded, isExcluded, toggleExclusion,
    includeAll: () => saveExcluded([], 'Could not clear the residue exclusions.'),
    clusterFit, clusterSurface, closeClusterFit: () => setClusterFit(null), fitCluster, isFittingCluster, clusterError,
    error, setError,
    restore,
    /** What a fit of all clusters is asked for. */
    runRequest: () => ({ ...config, peaks: peaks.filter(peak => !isExcluded(peak)) }),
  };
}

export type SpectrumViewer = ReturnType<typeof useSpectrumViewer>;
