export interface RelaxationSpectrum {
  id: number;
  spectrum_uuid: string;
  name: string;
  experiment_type?: string;
  is_fitted?: boolean;
  vdlist_path?: string;
  vclist_path?: string;
  delay?: number | null;
  /** Field as the ¹H frequency in MHz. */
  b0?: number | null;
}

export interface PeakResult {
  assignment: string;
  res_num?: number;
  res_name?: string;
  rate: number;
  rate_err: number;
  rate_err_cov?: number;
  rate_err_resampled?: number;
  interval_68?: [number, number];
  interval_95?: [number, number];
  amplitude: number;
  amplitude_err: number;
  amplitude_err_cov?: number;
  amplitude_err_resampled?: number;
  chisqr: number;
  redchi: number;
  rmse?: number;
  times: number[];
  intensities: number[];
  intensities_err?: number[];
  fit_intensities: number[];
  fit_times_dense?: number[];
  fit_intensities_dense?: number[];
  fit_uncertainty_dense?: number[];
}

export interface RelaxationResults {
  analysis_uuid: string;
  peak_results: PeakResult[];
  noise_model?: string;
  uncertainty_statistics?: any;
  uncertainty_results?: any;
}

export interface RelaxationAnalysis {
  id: number;
  analysis_uuid: string;
  name: string;
  analysis_type: string;
  status: string;
  parameters?: string;
  spectra: RelaxationSpectrum[];
  use_height: boolean;
  has_backup: boolean;
  error_message?: string;
}

export type RatePlotErrorType = 'resampled' | 'covariance' | 'interval_95' | 'interval_68' | 'none';

/** Colours of the plots, under their names in `analysis.parameters`. */
export interface PlotColors {
  plotColor: string;
  observedColor: string;
  ratesColor: string;
}
