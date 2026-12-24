/** Height of a peak and misfit of its cluster over the planes; a click chooses a plane. */
import React, { useMemo } from 'react';
import Plot from '../Plot';
import { useTheme } from '../../context/ThemeContext';
import { FIGURE_COLORS } from '../../lib/clusterFigure';
import { profileFigure } from '../../lib/planeProfile';
import type { FitPeak, FittedPlanes } from '../../lib/peakFitResults';

interface Props {
  peak: FitPeak;
  plane: number;
  planes: FittedPlanes | null;
  onSelectPlane: (plane: number) => void;
}

const PlaneProfile: React.FC<Props> = ({ peak, plane, planes, onSelectPlane }) => {
  const { theme } = useTheme();
  const colors = FIGURE_COLORS[theme === 'dark' ? 'dark' : 'light'];
  const { data, layout } = useMemo(() => profileFigure(peak, plane, planes, colors), [peak, plane, planes, colors]);
  return (
    <Plot
      data={data}
      layout={layout}
      config={{ responsive: true, displaylogo: false, displayModeBar: false }}
      style={{ width: '100%', height: planes?.misfits[peak.clusterId ?? -1] ? '300px' : '220px' }}
      onClick={event => {
        const chosen = event.points[0]?.customdata;
        if (typeof chosen === 'number') onSelectPlane(chosen);
      }}
    />
  );
};

export default PlaneProfile;
