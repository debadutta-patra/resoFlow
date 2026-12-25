export interface CpmgSpectrum {
  id: number;
  spectrum_uuid: string;
  name: string;
  experiment_type?: string;
  b0?: number;
  carrier?: number;
  t_relax?: number;
  vdlist_path?: string;
  results_json_path?: string;
  is_fitted?: boolean;
}

export interface CpmgAnalysis {
  id: number;
  analysis_uuid: string;
  name: string;
  analysis_type: string;
  status: string;
  error_message?: string;
  bundle_status?: string;
  summary_redchi?: number;
  summary_n_residues?: number;
  completed_at?: string;
}
