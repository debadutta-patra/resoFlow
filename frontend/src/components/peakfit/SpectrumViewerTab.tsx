import React from 'react';
import { Activity, AlertCircle, Loader2 } from 'lucide-react';
import type { SpectrumViewer } from '../../hooks/useSpectrumViewer';
import ClusterFitCard from './ClusterFitCard';
import ContourPlot from './ContourPlot';
import LoadedPeaks from './LoadedPeaks';
import ViewerControls from './ViewerControls';

type SpectrumViewerTabProps = Omit<React.ComponentProps<typeof ViewerControls>, 'viewer'> & { viewer: SpectrumViewer };

/** The spectrum with its peaks: where a fit is prepared and started. */
const SpectrumViewerTab: React.FC<SpectrumViewerTabProps> = ({ viewer, ...controls }) => {
  const { data, isDrawing, contours } = viewer;
  if (!data && isDrawing) {
    return (
      <p role="status" className="py-12 flex justify-center items-center gap-3 text-sm text-slate-900 dark:text-slate-200">
        <Loader2 className="w-5 h-5 animate-spin text-blue-700 dark:text-blue-500" /> Loading the spectrum…
      </p>
    );
  }
  // Without any contour the server sends a list that holds nothing but null.
  if (!data?.xs_pos?.some(x => x !== null)) {
    return (
      <div className="p-12 flex flex-col items-center text-center bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-900 dark:text-slate-200">
        <Activity className="w-10 h-10 mb-3" />
        <p className="font-semibold text-sm">No contours found at the current threshold.</p>
        <button type="button" onClick={() => void viewer.draw(contours.baseLevel / 2)} className="mt-3 text-blue-700 dark:text-blue-500 text-xs font-bold hover:underline">
          Lower Threshold
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-start gap-4">
        <ViewerControls viewer={viewer} {...controls} />
        <div className="flex-1 min-w-0">
          <ContourPlot viewer={viewer} data={data} />
        </div>
      </div>
      {viewer.peaks.length > 0 && <LoadedPeaks viewer={viewer} />}
      <ClusterFitCard viewer={viewer} />
      {viewer.clusterError && (
        <div role="alert" className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl text-red-700 dark:text-red-500 text-xs flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {viewer.clusterError}
        </div>
      )}
    </div>
  );
};

export default SpectrumViewerTab;
