export interface ExchangeSpectrum {
  id: number;
  spectrum_uuid?: string;
  name: string;
  experiment_type?: string | null;
  is_fitted?: boolean;
  b1?: number | null;
  b0?: number | null;
  carrier?: number | null;
  t_relax?: number | null;
  f3list_path?: string | null;
  temperature?: number | null;
}

export interface ExchangeAnalysis {
  id: number;
  analysis_uuid: string;
  name: string;
  analysis_type: string;
  status: string;
  parameters?: string | null;
  spectra?: ExchangeSpectrum[];
  use_height?: boolean;
  has_backup?: boolean;
  error_message?: string;
  bundle_status?: string;
  summary_redchi?: number;
  summary_n_residues?: number;
  completed_at?: string;
}

/** Tabs of the page. */
export type ExchangeTab = 'experiments' | 'pick_cest' | 'dispersion' | 'parameters' | 'methods' | 'logs' | 'results';
