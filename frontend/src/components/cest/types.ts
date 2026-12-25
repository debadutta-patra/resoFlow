export interface CestSpectrum {
  id: number;
  spectrum_uuid: string;
  name: string;
  experiment_type?: string;
  is_fitted?: boolean;
  b1?: number;
  b0?: number;
  carrier?: number;
  t_relax?: number;
  f3list_path?: string;
}

export interface CestAnalysis {
  id: number;
  analysis_uuid: string;
  name: string;
  analysis_type: string;
  status: string;
  parameters?: string;
  spectra: CestSpectrum[];
  use_height: boolean;
  has_backup: boolean;
  error_message?: string;
  bundle_status?: string;
  summary_redchi?: number;
  summary_n_residues?: number;
  completed_at?: string;
}

export interface CestExperiment {
  b1: string;
  b1_actual: number;
  b0: number;
  carrier: number;
  offsets: number[];
  intensities: number[];
  uncertainties: number[];
  filepath: string;
  error?: string;
}

export interface CestProfile {
  residue: string;
  full_residue?: string;
  experiments: CestExperiment[];
}

export interface CestPick {
  cs_a: number | null;
  cs_b: number | null;
  cs_c: number | null;
  cs_d: number | null;
  cs_e: number | null;
  cs_f: number | null;
  /** CS_A auto-filled from the fitted peak position, not yet confirmed. */
  cs_a_auto?: boolean;
}

export const EMPTY_CEST_PICK = { cs_a: null, cs_b: null, cs_c: null, cs_d: null, cs_e: null, cs_f: null };
