import type { SdmResidue } from '../../lib/spectralDensity';

export interface SdmResults {
  b0_h_mhz: number;
  variant: string;
  error_method: string;
  rex_source: string;
  experimental: boolean;
  experimental_notice: string | null;
  j0_caveat: string;
  constants_snapshot: Record<string, number | string>;
  physics_snapshot: Record<string, number | string>;
  summary: {
    tau_c_estimate_ns: number | null;
    correlation_fit?: {
      alpha: number;
      beta_ns_rad: number;
      r: number;
      roots_ns: number[];
      selected_reason: string;
    } | null;
    j0_trimmed_mean: number;
    jwn_trimmed_mean: number;
    jh_trimmed_mean: number;
    n_residues: number;
    n_flagged: number;
    n_excluded: number;
    n_excluded_by_noe?: number;
    n_excluded_by_user?: number;
    noe_threshold?: number | null;
    flag_counts: Record<string, number>;
    flag_descriptions: Record<string, string>;
    systematic_band: {
      description: string;
      j0_fractional: number;
      j_wn_fractional: number;
      j_h_fractional: number;
    };
  };
  residues: SdmResidue[];
  excluded_residues: Array<{ residue: string; res_num: number | null; reason: string }>;
}

export interface SdmAnalysis {
  analysis_uuid: string;
  name: string;
  status: string;
  experimental: boolean;
  created_at: string | null;
  error_message: string | null;
  results?: SdmResults | null;
}

/** A run over several static fields has a shape of its own. */
export interface MultiFieldResultsShape {
  fields_mhz: number[];
  multifield_caveat: string;
  experimental_notice: string | null;
  summary: {
    n_fields: number;
    dof: number;
    n_residues: number;
    n_exchange_flagged: number;
    median_chi2: number | null;
    median_alpha: number | null;
    scaling_available: boolean;
    scaling_unavailable_reason: string | null;
    n_excluded: number;
  };
  residues: Array<{
    assignment: string;
    res_num: number | null;
    j0: number;
    j0_err: number;
    chi2: number;
    p_value: number;
    scaling_exponent: { alpha: number; alpha_err: number | null } | null;
    per_field: Array<{ b0_h_mhz: number; r2: number; r2_residual: number }>;
  }>;
  excluded_residues: Array<{ residue: string; reason: string }>;
}
