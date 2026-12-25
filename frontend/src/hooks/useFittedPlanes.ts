import { useEffect, useRef, useState } from 'react';
import api from '../services/api';
import type { ClusterSurface } from '../lib/clusterFigure';
import type { FittedPlanes, FitResultRow } from '../lib/peakFitResults';

const errorText = (err: any, fallback: string) =>
  typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback;

/** Plane values and residuals of the saved fit. `rows` marks the fit: new rows load them again. */
export function useFittedPlanes(base: string, rows: FitResultRow[]) {
  const [state, setState] = useState<{ planes: FittedPlanes | null; error: string }>({ planes: null, error: '' });
  const hasRows = rows.length > 0;

  useEffect(() => {
    if (!hasRows) return;
    let cancelled = false;
    api
      .get(`${base}/results/planes`)
      .then(response => !cancelled && setState({ planes: response.data, error: '' }))
      .catch(
        err =>
          !cancelled && setState({ planes: null, error: errorText(err, 'Could not load the residuals of the planes.') }),
      );
    return () => {
      cancelled = true;
    };
  }, [base, rows, hasRows]);

  return state;
}

/** Wait this long before asking for a plane, so dragging the slider does not load every plane. */
const SETTLE_MS = 120;

/**
 * Surface of a cluster in a plane. The last one stays until the next arrives, even if it is of
 * another cluster, and the neighbouring planes are loaded ahead.
 */
export function useClusterSurface(
  base: string,
  rows: FitResultRow[],
  clusterId: number | null,
  plane: number,
  planeCount: number,
) {
  const [surface, setSurface] = useState<ClusterSurface | null>(null);
  const [error, setError] = useState('');
  const cache = useRef({ rows, surfaces: new Map<string, Promise<ClusterSurface>>() });

  useEffect(() => {
    if (clusterId == null) return;
    if (cache.current.rows !== rows) cache.current = { rows, surfaces: new Map() };
    const { surfaces } = cache.current;
    const load = (wanted: number) => {
      const path = `${base}/results/clusters/${clusterId}/planes/${wanted}`;
      let request = surfaces.get(path);
      if (!request) {
        request = api.get(path).then(response => response.data as ClusterSurface);
        surfaces.set(path, request);
        request.catch(() => surfaces.delete(path));
      }
      return request;
    };

    let cancelled = false;
    const show = () =>
      load(plane)
        .then(loaded => {
          if (cancelled) return;
          setSurface(loaded);
          setError('');
          for (const next of [plane + 1, plane - 1]) {
            if (next >= 0 && next < planeCount) load(next).catch(() => undefined);
          }
        })
        .catch(err => !cancelled && setError(errorText(err, 'The cluster could not be drawn.')));

    const isLoaded = surfaces.has(`${base}/results/clusters/${clusterId}/planes/${plane}`);
    const timer = window.setTimeout(show, isLoaded ? 0 : SETTLE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [base, rows, clusterId, plane, planeCount]);

  const isCurrent = surface?.cluster_id === clusterId && surface?.plane === plane;
  return { surface, error, isLoading: !error && !isCurrent };
}
