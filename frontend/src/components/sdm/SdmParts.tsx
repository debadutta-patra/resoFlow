/** Small pieces shared by the spectral density views. */

import type { ReactNode } from 'react';
import { Download, FileText, FlaskConical } from 'lucide-react';
import { DownloadAction, SummaryBar } from '../analysis/SummaryBar';

/** Shown wherever numbers from an experimental analysis are rendered. */
export const ExperimentalBadge = () => (
  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-400 text-[10px] font-black uppercase tracking-wider border border-amber-300 dark:border-amber-700">
    <FlaskConical className="w-3 h-3" />
    Experimental
  </span>
);

export const ExperimentalNotice = ({ text }: { text: string | null }) => (
  <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 flex items-start gap-3">
    <FlaskConical className="w-5 h-5 shrink-0 mt-0.5 text-amber-800 dark:text-amber-400" />
    <div className="text-sm text-amber-900 dark:text-amber-400">
      <strong>Experimental analysis.</strong> {text}
    </div>
  </div>
);

export const NoResiduesNotice = () => (
  <div className="py-12 text-center text-sm text-slate-900 dark:text-slate-200">
    Every residue is excluded, so there is nothing to plot. Include one again in the residue table.
  </div>
);

interface SdmSummaryBarProps {
  title: string;
  projectUuid: string;
  analysis: { analysis_uuid: string; name: string };
  experimental: boolean;
  onError: (message: string) => void;
  children?: ReactNode;
}

/** Title and downloads of the results. */
export const SdmSummaryBar = ({ title, projectUuid, analysis, experimental, onError, children }: SdmSummaryBarProps) => {
  const base = `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/sdm`;
  return (
    <SummaryBar
      title={title}
      actions={
        <>
          <DownloadAction icon={FileText} path={`${base}/report?style=publication`} fileName={`sdm_${analysis.analysis_uuid}_report.pdf`} onError={onError}>
            Report (PDF)
          </DownloadAction>
          <DownloadAction icon={Download} primary path={`${base}/export.csv`} fileName={`${analysis.name}_spectral_densities.csv`} onError={onError}>
            Download Densities (CSV)
          </DownloadAction>
        </>
      }
    >
      {experimental && <ExperimentalBadge />}
      {children}
    </SummaryBar>
  );
};

/** Residues that no result was computed for, and why. */
export const ExcludedList = ({ items }: { items: Array<{ residue: string; reason: string }> }) => (
  <ul className="space-y-1 max-h-48 overflow-y-auto">
    {items.map(item => (
      <li key={item.residue} className="text-xs text-slate-900 dark:text-slate-200">
        <strong>{item.residue}</strong>: {item.reason}
      </li>
    ))}
  </ul>
);
