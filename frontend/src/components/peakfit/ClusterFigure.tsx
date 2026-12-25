/** Data and model of a cluster: a 3D view, or contours side by side. */
import React, { useMemo, useState } from 'react';
import Plot from '../Plot';
import { useTheme } from '../../context/ThemeContext';
import { contourFigure, FIGURE_COLORS, surfaceFigure, type ClusterSurface, type ContourPanel } from '../../lib/clusterFigure';

const PANELS: [ContourPanel, string][] = [
  ['experimental', 'Experimental'],
  ['model', 'Model'],
  ['residuals', 'Residuals'],
];
const CONFIG = { responsive: true, displaylogo: false };

interface Props {
  surface: ClusterSurface;
  /** Peak that keeps its label when the cluster is too large to label all. */
  chosen?: string;
  /** Contours beside each other on wide screens; stacked when the figure has half the page. */
  wide?: boolean;
}

const ClusterFigure: React.FC<Props> = ({ surface, chosen, wide = false }) => {
  const { theme } = useTheme();
  const colors = FIGURE_COLORS[theme === 'dark' ? 'dark' : 'light'];
  const [view, setView] = useState<'3d' | 'contours'>('3d');
  const [lockScale, setLockScale] = useState(false);
  const [turned, setTurned] = useState<{ clusterId: number; camera: object } | null>(null);

  const solid = useMemo(
    () => (view === '3d' ? surfaceFigure(surface, colors, lockScale, chosen) : null),
    [view, surface, colors, lockScale, chosen],
  );
  const contours = useMemo(
    () =>
      view === 'contours'
        ? PANELS.map(([panel, title]) => ({ title, ...contourFigure(surface, panel, colors, lockScale, chosen) }))
        : [],
    [view, surface, colors, lockScale, chosen],
  );

  /** Camera of the user while the cluster stays the same. Plotly writes into it, so it gets a copy. */
  const camera = turned?.clusterId === surface.cluster_id ? turned.camera : solid?.layout.scene.camera;
  const keepCamera = (event: object) => {
    const moved = (event as Record<string, object | undefined>)['scene.camera'];
    if (moved) setTurned({ clusterId: surface.cluster_id, camera: moved });
    // The modebar buttons that reset the camera report its parts.
    else if ('scene.camera.eye' in event) setTurned(null);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-4 px-4 py-2">
        <div role="group" aria-label="View" className="inline-flex rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden">
          {([['3d', '3D'], ['contours', 'Contours']] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => setView(key)}
              className={`px-3 py-1 text-xs font-medium transition-colors ${
                view === key
                  ? 'bg-blue-600 text-white dark:bg-indigo-600'
                  : 'text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {surface.intensity_range && (
          <label
            className="flex items-center gap-1.5 text-xs text-slate-900 dark:text-slate-200"
            title="Use one intensity scale for all planes, to compare them"
          >
            <input
              type="checkbox"
              checked={lockScale}
              onChange={event => setLockScale(event.target.checked)}
              className="w-3.5 h-3.5 accent-blue-600"
            />
            Same scale in all planes
          </label>
        )}
      </div>
      {solid && (
        <Plot
          data={solid.data}
          layout={{ ...solid.layout, scene: { ...solid.layout.scene, camera: structuredClone(camera) } }}
          config={CONFIG}
          onRelayout={keepCamera}
          style={{ width: '100%', height: '460px' }}
        />
      )}
      {contours.length > 0 && (
        <div className={`grid grid-cols-1 gap-3 px-4 pb-4 ${wide ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          {contours.map(({ title, data, layout }) => (
            <div key={title}>
              <h5 className="text-xs font-semibold text-center text-slate-900 dark:text-slate-200">{title}</h5>
              <Plot data={data} layout={layout} config={CONFIG} style={{ width: '100%', height: '280px' }} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ClusterFigure;
