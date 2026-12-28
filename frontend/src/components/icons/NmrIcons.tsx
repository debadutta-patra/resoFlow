import { type ComponentType, type SVGProps, useId } from 'react';

export interface IconProps extends SVGProps<SVGSVGElement> {
  className?: string;
}

export type IconComponent = ComponentType<IconProps>;

const svgAttrs = (className?: string): SVGProps<SVGSVGElement> => ({
  fill: 'none',
  'aria-hidden': true,
  focusable: false,
  className: className ?? 'w-5 h-5',
});

/** Brand mark: three NMR resonance peaks rising out of a flowing multi-strand wave. */
export function ResoFlowLogo({ className, ...rest }: IconProps) {
  const uid = useId();
  const peakTeal = `rf-peak-teal-${uid}`;
  const peakBlue = `rf-peak-blue-${uid}`;
  const peakOrange = `rf-peak-orange-${uid}`;
  const waveBlue = `rf-wave-blue-${uid}`;
  const waveOrange = `rf-wave-orange-${uid}`;

  return (
    <svg viewBox="0 0 32 32" {...svgAttrs(className)} {...rest}>
      <defs>
        <linearGradient id={peakTeal} x1="8" y1="10" x2="8" y2="23" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id={peakBlue} x1="14.5" y1="5" x2="14.5" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#2563eb" stopOpacity="0.16" />
        </linearGradient>
        <linearGradient id={peakOrange} x1="20.5" y1="9" x2="20.5" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f97316" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#f97316" stopOpacity="0.14" />
        </linearGradient>
        <linearGradient id={waveBlue} x1="2" y1="22" x2="30" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0284c7" />
          <stop offset="50%" stopColor="#06b6d4" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
        <linearGradient id={waveOrange} x1="4" y1="26" x2="30" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ea580c" />
          <stop offset="100%" stopColor="#fb923c" />
        </linearGradient>
      </defs>
      <path d="M4.2 21.5 C6.2 21.2 7.1 11.2 8.5 11.2 C9.9 11.2 10.7 19.8 12.6 20.6 Z" fill={`url(#${peakTeal})`} />
      <path d="M4.2 21.5 C6.2 21.2 7.1 11.2 8.5 11.2 C9.9 11.2 10.7 19.8 12.6 20.6" stroke="#14b8a6" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M9.6 21.2 C11.8 20.8 12.9 6.2 14.6 6.2 C16.3 6.2 17.4 19.2 19.8 20.2 Z" fill={`url(#${peakBlue})`} />
      <path d="M9.6 21.2 C11.8 20.8 12.9 6.2 14.6 6.2 C16.3 6.2 17.4 19.2 19.8 20.2" stroke="#0891b2" strokeWidth="1.65" strokeLinecap="round" />
      <path d="M16.4 19.8 C18.1 19.3 19.0 10.2 20.4 10.2 C21.8 10.2 22.7 17.8 24.8 18.2 Z" fill={`url(#${peakOrange})`} />
      <path d="M16.4 19.8 C18.1 19.3 19.0 10.2 20.4 10.2 C21.8 10.2 22.7 17.8 24.8 18.2" stroke="#f97316" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M2.5 22.4 C9.5 24.8 15.8 15.8 29.5 16.0" stroke={`url(#${waveBlue})`} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M3.2 25.0 C11.0 27.2 17.2 18.4 29.5 18.6" stroke={`url(#${waveOrange})`} strokeWidth="2.1" strokeLinecap="round" />
      <path d="M6.8 26.8 C13.5 27.6 19.2 20.8 29.2 21.2" stroke="#38bdf8" strokeWidth="1.5" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}

/** 2D NMR contour spectrum with concentric cross-peaks. */
export function NmrSpectraIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M4 12 H20 M12 4 V20" stroke="currentColor" strokeWidth="1" strokeOpacity="0.15" />
      <path d="M4 4 V20 H20" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.5" />
      <g transform="rotate(-36 12 12)">
        <ellipse cx="12" cy="12" rx="4.4" ry="2.6" fill="var(--icon-primary)" fillOpacity="0.14" stroke="var(--icon-primary)" strokeWidth="1.5" />
        <ellipse cx="12" cy="12" rx="2.1" ry="1.15" stroke="var(--icon-accent)" strokeWidth="1.35" />
      </g>
      <circle cx="8" cy="7.5" r="2.2" fill="var(--icon-accent)" fillOpacity="0.14" stroke="var(--icon-primary)" strokeWidth="1.4" />
      <circle cx="8" cy="7.5" r="0.85" fill="var(--icon-accent)" />
      <circle cx="16.8" cy="16.2" r="2.2" fill="var(--icon-accent)" fillOpacity="0.14" stroke="var(--icon-primary)" strokeWidth="1.4" />
      <circle cx="16.8" cy="16.2" r="0.85" fill="var(--icon-accent)" />
    </svg>
  );
}

/** Folded protein alpha-helix ribbon for the 3D structure viewer. */
export function ProteinStructureIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M6.5 6.8 C10.5 5.2 14.5 6.5 17 8.4" stroke="var(--icon-primary)" strokeWidth="1.75" strokeLinecap="round" strokeOpacity="0.38" />
      <path d="M6.8 11.8 C10.8 10.2 14.8 11.5 17.2 13.4" stroke="var(--icon-primary)" strokeWidth="1.75" strokeLinecap="round" strokeOpacity="0.38" />
      <path d="M7.2 16.8 C11.0 15.3 14.6 16.4 17.2 18.2" stroke="var(--icon-primary)" strokeWidth="1.75" strokeLinecap="round" strokeOpacity="0.38" />
      <path d="M17 8.4 C17.8 9.2 17.5 10.5 15.2 11.2 L8.8 12.4 C6.5 13 6.2 14.3 7.2 15.2" stroke="var(--icon-primary)" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M17.2 13.4 C17.9 14.2 17.5 15.5 15.2 16.2 L9.0 17.4 C6.9 17.9 6.5 19.0 7.6 19.8" stroke="var(--icon-accent)" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M16.5 4.2 C14.5 4.8 10.5 5.8 8.4 6.4 C6.3 7.0 6.1 8.4 7.0 9.4" stroke="var(--icon-accent)" strokeWidth="2.1" strokeLinecap="round" />
      <circle cx="17.2" cy="4.2" r="1.5" fill="var(--icon-accent)" />
      <circle cx="7.8" cy="19.8" r="1.5" fill="var(--icon-primary)" />
    </svg>
  );
}

/** Time-domain FID transforming into a frequency-domain NMR peak. */
export function FidProcessingIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M2.5 12 H11.2" stroke="currentColor" strokeWidth="1" strokeOpacity="0.22" />
      <path d="M2.8 12 L4.1 6.2 L5.5 17.4 L6.9 8.0 L8.3 15.4 L9.6 10.0 L10.8 13.0" stroke="var(--icon-primary)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.8 12 H14.4 M13.4 10.6 L14.8 12 L13.4 13.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.6" />
      <path d="M15.2 17.5 C16.6 17.5 17.2 6.5 18.2 6.5 C19.2 6.5 19.8 17.5 21.4 17.5 Z" fill="var(--icon-accent)" fillOpacity="0.18" />
      <path d="M15.2 17.5 C16.6 17.5 17.2 6.5 18.2 6.5 C19.2 6.5 19.8 17.5 21.4 17.5" stroke="var(--icon-accent)" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Nuclear spin precession cone around B0 for spectrum general information. */
export function SpinInfoIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M12 3.2 V20.5" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 2" strokeOpacity="0.4" />
      <path d="M6.2 8.2 L12 16.5 L17.8 8.2" stroke="var(--icon-primary)" strokeWidth="1.1" strokeOpacity="0.24" />
      <ellipse cx="12" cy="8" rx="6.2" ry="2.4" fill="var(--icon-accent)" fillOpacity="0.12" stroke="var(--icon-accent)" strokeWidth="1.6" />
      <path d="M12 16.5 L16.2 8.2" stroke="var(--icon-primary)" strokeWidth="1.95" strokeLinecap="round" />
      <path d="M14.1 8.5 L16.5 7.8 L16.9 10.2" stroke="var(--icon-primary)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="17.2" r="2.6" fill="var(--icon-primary)" fillOpacity="0.2" stroke="var(--icon-primary)" strokeWidth="1.7" />
      <circle cx="12" cy="17.2" r="1" fill="var(--icon-accent)" />
    </svg>
  );
}

/** CEST intensity profile with major and minor dips and pick markers. */
export function CestProfileIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M3 6.5 H21" stroke="currentColor" strokeWidth="1.1" strokeDasharray="2 2" strokeOpacity="0.28" />
      <path d="M3 19.8 H21" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.4" />
      <path d="M8.4 5.2 V13.2" stroke="var(--icon-amber)" strokeWidth="1.2" strokeDasharray="1.5 1.5" strokeOpacity="0.8" />
      <path d="M15.6 5.2 V18.2" stroke="var(--icon-primary)" strokeWidth="1.2" strokeDasharray="1.5 1.5" strokeOpacity="0.7" />
      <path d="M3 6.8 H5.5 C6.7 6.8 7.4 13.0 8.4 13.0 C9.4 13.0 10.1 6.8 11.4 6.8 H12.4 C13.7 6.8 14.5 18.0 15.6 18.0 C16.7 18.0 17.5 6.8 18.9 6.8 H21" stroke="var(--icon-primary)" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="8.4" cy="13.0" r="1.65" fill="var(--icon-amber)" stroke="var(--icon-surface)" strokeWidth="0.8" />
      <circle cx="15.6" cy="18.0" r="1.75" fill="var(--icon-accent)" stroke="var(--icon-surface)" strokeWidth="0.8" />
    </svg>
  );
}

/** CPMG relaxation dispersion profile (R2,eff vs nu_CPMG) with data points. */
export function CpmgDispersionIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M3.8 4.2 V19.5 H20.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.42" />
      <path d="M11 16.4 H20.2" stroke="var(--icon-accent)" strokeWidth="1.15" strokeDasharray="2 2" strokeOpacity="0.65" />
      <path d="M4.8 6.4 C7.4 6.5 8.8 7.8 10.6 11.6 C12.4 15.2 14.8 16.2 20 16.4" stroke="var(--icon-primary)" strokeWidth="1.85" strokeLinecap="round" />
      <circle cx="5.8" cy="6.6" r="1.45" fill="var(--icon-accent)" />
      <circle cx="9.2" cy="9.2" r="1.45" fill="var(--icon-accent)" />
      <circle cx="12.8" cy="14.4" r="1.45" fill="var(--icon-accent)" />
      <circle cx="18.2" cy="16.3" r="1.45" fill="var(--icon-accent)" />
    </svg>
  );
}

/** Precision parameter calibration sliders for Parameters and Setup steps. */
export function ParametersIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M3.8 6.5 H20.2 M3.8 12 H20.2 M3.8 17.5 H20.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.25" />
      <path d="M3.8 6.5 H14.8" stroke="var(--icon-primary)" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M3.8 12 H9.2" stroke="var(--icon-accent)" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M3.8 17.5 H13.2" stroke="var(--icon-primary)" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="15.2" cy="6.5" r="2.2" fill="var(--icon-surface)" stroke="var(--icon-primary)" strokeWidth="1.8" />
      <circle cx="9.2" cy="12" r="2.2" fill="var(--icon-surface)" stroke="var(--icon-accent)" strokeWidth="1.8" />
      <circle cx="13.8" cy="17.5" r="2.2" fill="var(--icon-surface)" stroke="var(--icon-primary)" strokeWidth="1.8" />
    </svg>
  );
}

/** Multi-stage fitting workflow pipeline for the ChemEx Methods step. */
export function MethodsPipelineIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M7.2 11.2 C8.8 8.8 9.8 7.5 11.8 7.5 C13.8 7.5 14.8 8.8 16.4 11.2" stroke="var(--icon-primary)" strokeWidth="1.65" strokeLinecap="round" />
      <path d="M7.2 12.8 C8.8 15.2 9.8 16.5 11.8 16.5 C13.8 16.5 14.8 15.2 16.4 12.8" stroke="var(--icon-accent)" strokeWidth="1.65" strokeLinecap="round" strokeOpacity="0.85" />
      <path d="M7.5 12 H16.2" stroke="currentColor" strokeWidth="1.2" strokeDasharray="1.8 2" strokeOpacity="0.32" />
      <circle cx="5.2" cy="12" r="2.2" fill="var(--icon-primary)" fillOpacity="0.18" stroke="var(--icon-primary)" strokeWidth="1.75" />
      <circle cx="12" cy="7.5" r="2.0" fill="var(--icon-surface)" stroke="var(--icon-primary)" strokeWidth="1.75" />
      <circle cx="12" cy="16.5" r="2.0" fill="var(--icon-surface)" stroke="var(--icon-accent)" strokeWidth="1.75" />
      <circle cx="18.6" cy="12" r="2.5" fill="var(--icon-emerald)" fillOpacity="0.2" stroke="var(--icon-emerald)" strokeWidth="1.75" />
      <circle cx="18.6" cy="12" r="0.95" fill="var(--icon-emerald)" />
    </svg>
  );
}

/** Minimalist console window for the Logs step. */
export function TerminalLogsIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <rect x="3" y="4.2" width="18" height="15.6" rx="3" fill="var(--icon-primary)" fillOpacity="0.09" stroke="var(--icon-primary)" strokeWidth="1.7" />
      <path d="M3.5 8.6 H20.5" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.24" />
      <circle cx="6.2" cy="6.4" r="0.85" fill="currentColor" fillOpacity="0.45" />
      <circle cx="8.6" cy="6.4" r="0.85" fill="currentColor" fillOpacity="0.3" />
      <path d="M6.8 11.8 L9.6 14.1 L6.8 16.4" stroke="var(--icon-emerald)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.6 16.4 H16.8" stroke="var(--icon-accent)" strokeWidth="1.85" strokeLinecap="round" />
      <path d="M11.6 12.6 H17.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.4" />
    </svg>
  );
}

/** Fitted Lorentzian peak curve passing through measured points. */
export function PeakFittingIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M3 19.2 H21" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.4" />
      <path d="M3.8 18.6 C7.2 18.4 8.8 14.6 10.2 9.4 C10.9 6.6 11.4 5.2 12 5.2 C12.6 5.2 13.1 6.6 13.8 9.4 C15.2 14.6 16.8 18.4 20.2 18.6 Z" fill="var(--icon-primary)" fillOpacity="0.14" />
      <path d="M3.8 18.6 C7.2 18.4 8.8 14.6 10.2 9.4 C10.9 6.6 11.4 5.2 12 5.2 C12.6 5.2 13.1 6.6 13.8 9.4 C15.2 14.6 16.8 18.4 20.2 18.6" stroke="var(--icon-primary)" strokeWidth="1.85" strokeLinecap="round" />
      <circle cx="5.6" cy="18.1" r="1.25" fill="var(--icon-accent)" />
      <circle cx="8.9" cy="13.6" r="1.25" fill="var(--icon-accent)" />
      <circle cx="12.0" cy="5.4" r="1.35" fill="var(--icon-accent)" />
      <circle cx="15.1" cy="13.6" r="1.25" fill="var(--icon-accent)" />
      <circle cx="18.4" cy="18.1" r="1.25" fill="var(--icon-accent)" />
    </svg>
  );
}

/** Per-residue quantitative analysis results bars with overlaid trend. */
export function FitResultsIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M3.8 4.2 V19.5 H20.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.4" />
      <rect x="6.2" y="13.5" width="2.4" height="5.5" rx="0.8" fill="var(--icon-primary)" fillOpacity="0.28" stroke="var(--icon-primary)" strokeWidth="1.1" />
      <rect x="10.2" y="9.8" width="2.4" height="9.2" rx="0.8" fill="var(--icon-primary)" fillOpacity="0.28" stroke="var(--icon-primary)" strokeWidth="1.1" />
      <rect x="14.2" y="11.8" width="2.4" height="7.2" rx="0.8" fill="var(--icon-primary)" fillOpacity="0.28" stroke="var(--icon-primary)" strokeWidth="1.1" />
      <rect x="18.0" y="7.5" width="2.4" height="11.5" rx="0.8" fill="var(--icon-emerald)" fillOpacity="0.28" stroke="var(--icon-emerald)" strokeWidth="1.1" />
      <path d="M7.4 11.2 L11.4 7.4 L15.4 9.2 L19.2 5.4" stroke="var(--icon-emerald)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="19.2" cy="5.4" r="1.5" fill="var(--icon-emerald)" />
    </svg>
  );
}

/** Reduced spectral density J(omega) Lorentzian curve with three sampled frequencies. */
export function SpectralDensityIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M3.8 4.2 V19.5 H20.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.4" />
      <path d="M4.8 6.2 C8.5 6.4 10.6 10.8 13.4 14.5 C15.4 16.8 17.8 17.5 20.2 17.8 V19.2 H4.8 Z" fill="var(--icon-primary)" fillOpacity="0.12" />
      <path d="M4.8 6.2 C8.5 6.4 10.6 10.8 13.4 14.5 C15.4 16.8 17.8 17.5 20.2 17.8" stroke="var(--icon-primary)" strokeWidth="1.85" strokeLinecap="round" />
      <path d="M5.8 6.4 V19.2 M11.6 12.2 V19.2 M18.2 17.4 V19.2" stroke="var(--icon-accent)" strokeWidth="1.45" strokeLinecap="round" />
      <circle cx="5.8" cy="6.4" r="1.45" fill="var(--icon-accent)" />
      <circle cx="11.6" cy="12.2" r="1.45" fill="var(--icon-accent)" />
      <circle cx="18.2" cy="17.4" r="1.45" fill="var(--icon-accent)" />
    </svg>
  );
}

/** Longitudinal relaxation (R1 / T1) exponential decay curve with delay points. */
export function R1RelaxationIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M3.8 4.2 V19.5 H20.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.4" />
      <path d="M4.8 6.0 C7.5 11.8 11.4 16.0 20.0 17.8 V19.2 H4.8 Z" fill="var(--icon-primary)" fillOpacity="0.13" />
      <path d="M4.8 6.0 C7.5 11.8 11.4 16.0 20.0 17.8" stroke="var(--icon-primary)" strokeWidth="1.85" strokeLinecap="round" />
      <circle cx="5.6" cy="7.6" r="1.35" fill="var(--icon-accent)" />
      <circle cx="8.8" cy="12.6" r="1.35" fill="var(--icon-accent)" />
      <circle cx="13.4" cy="15.9" r="1.35" fill="var(--icon-accent)" />
      <circle cx="18.8" cy="17.6" r="1.35" fill="var(--icon-accent)" />
    </svg>
  );
}

/** Transverse relaxation (R2 / T2) spin-echo decay bars bounded by an exponential envelope. */
export function R2RelaxationIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M3.8 4.2 V19.5 H20.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.4" />
      <path d="M6.2 7.5 V19.2 M9.4 11.4 V19.2 M12.6 14.2 V19.2 M15.8 16.1 V19.2 M19.0 17.4 V19.2" stroke="var(--icon-primary)" strokeWidth="1.85" strokeLinecap="round" strokeOpacity="0.72" />
      <path d="M5.2 5.8 C8.2 11.5 12.2 15.8 20.0 17.8" stroke="var(--icon-accent)" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="2.4 2" />
      <circle cx="6.2" cy="7.5" r="1.15" fill="var(--icon-accent)" />
      <circle cx="12.6" cy="14.2" r="1.15" fill="var(--icon-accent)" />
    </svg>
  );
}

/** Heteronuclear NOE steady-state intensity ratio (I_sat / I_ref). */
export function HetNoeIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M3 19.5 H21" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.4" />
      <path d="M4.2 19.2 C5.8 19.0 6.5 6.0 8.2 6.0 C9.9 6.0 10.6 19.0 12.2 19.2 Z" fill="var(--icon-primary)" fillOpacity="0.18" />
      <path d="M4.2 19.2 C5.8 19.0 6.5 6.0 8.2 6.0 C9.9 6.0 10.6 19.0 12.2 19.2" stroke="var(--icon-primary)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M12.2 19.2 C13.7 19.0 14.3 10.2 16.0 10.2 C17.7 10.2 18.3 19.0 19.8 19.2 Z" fill="var(--icon-emerald)" fillOpacity="0.2" />
      <path d="M12.2 19.2 C13.7 19.0 14.3 10.2 16.0 10.2 C17.7 10.2 18.3 19.0 19.8 19.2" stroke="var(--icon-emerald)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M8.2 5.6 H18.8" stroke="currentColor" strokeWidth="1.1" strokeDasharray="1.8 1.8" strokeOpacity="0.35" />
      <path d="M16.0 6.0 V9.6" stroke="var(--icon-emerald)" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M14.8 8.3 L16.0 9.7 L17.2 8.3" stroke="var(--icon-emerald)" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Two-state conformational chemical exchange (A <-> B) for combined exchange fits. */
export function CombinedExchangeIcon({ className, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" {...svgAttrs(className)} {...rest}>
      <path d="M2.8 19.5 H21.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.4" />
      <path d="M3.8 19.2 C5.4 19.0 6.0 8.8 7.6 8.8 C9.2 8.8 9.8 19.0 11.4 19.2 Z" fill="var(--icon-primary)" fillOpacity="0.18" />
      <path d="M3.8 19.2 C5.4 19.0 6.0 8.8 7.6 8.8 C9.2 8.8 9.8 19.0 11.4 19.2" stroke="var(--icon-primary)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M13.6 19.2 C14.8 19.0 15.4 12.8 16.8 12.8 C18.2 12.8 18.8 19.0 20.2 19.2 Z" fill="var(--icon-amber)" fillOpacity="0.22" />
      <path d="M13.6 19.2 C14.8 19.0 15.4 12.8 16.8 12.8 C18.2 12.8 18.8 19.0 20.2 19.2" stroke="var(--icon-amber)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M9.0 6.4 C11.4 4.0 14.8 4.4 16.6 7.4" stroke="var(--icon-accent)" strokeWidth="1.55" strokeLinecap="round" />
      <path d="M14.7 7.2 L16.8 7.7 L16.8 5.5" stroke="var(--icon-accent)" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15.4 10.0 C13.4 11.4 11.2 11.0 9.6 9.2" stroke="var(--icon-primary)" strokeWidth="1.4" strokeLinecap="round" strokeOpacity="0.8" />
      <path d="M9.6 10.9 L9.4 9.0 L11.3 9.2" stroke="var(--icon-primary)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.8" />
    </svg>
  );
}

const TILE_SIZES = {
  sm: 'w-7 h-7 min-w-[28px] p-1 rounded-lg',
  md: 'w-10 h-10 min-w-[40px] p-1.5 rounded-xl',
  lg: 'w-14 h-14 min-w-[56px] p-2 rounded-xl',
  xl: 'w-16 h-16 min-w-[64px] p-2.5 rounded-2xl',
} as const;

export type IconTileSize = keyof typeof TILE_SIZES;

/** Framed, theme-aware container for step icons, cards, and empty states. */
export function IconTile({
  icon: Icon,
  size = 'sm',
  className = '',
}: {
  icon: IconComponent;
  size?: IconTileSize;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center shrink-0 aspect-square border border-blue-200/80 dark:border-blue-800/70 bg-blue-50/80 dark:bg-blue-950/70 text-slate-900 dark:text-slate-100 shadow-sm ${TILE_SIZES[size]} ${className}`.trim()}
    >
      <Icon className="w-full h-full" />
    </span>
  );
}

/** Render the matching NMR icon for an analysis type string. */
export function AnalysisTypeIcon({
  analysisType,
  className,
}: {
  analysisType?: string | null;
  className?: string;
}) {
  const key = (analysisType || '').trim().toUpperCase();
  if (key === 'R1' || key === 'T1') return <R1RelaxationIcon className={className} />;
  if (key === 'R2' || key === 'T2') return <R2RelaxationIcon className={className} />;
  if (key === 'HETNOE' || key === 'NOE') return <HetNoeIcon className={className} />;
  if (key === 'SDM') return <SpectralDensityIcon className={className} />;
  if (key.includes('CEST')) return <CestProfileIcon className={className} />;
  if (key.includes('CPMG')) return <CpmgDispersionIcon className={className} />;
  if (key === 'EXCHANGE') return <CombinedExchangeIcon className={className} />;
  return <FitResultsIcon className={className} />;
}
