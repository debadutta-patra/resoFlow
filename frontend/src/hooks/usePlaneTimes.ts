import { useEffect, useState } from 'react';
import api from '../services/api';

/** Delay times of every spectrum in seconds, one per plane, from the source the fit reads. */
export function usePlaneTimes(projectUuid: string, spectra: Array<{ id: number; spectrum_uuid: string; name: string }>, enabled: boolean) {
  const [times, setTimes] = useState<Record<number, number[]>>({});
  const [error, setError] = useState('');
  const chosen = spectra.map(s => s.id).join(',');

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      const failed: string[] = [];
      const entries = await Promise.all(
        spectra.map(async s => {
          try {
            // The route addresses spectra by UUID, not by database id.
            const res = await api.get(`/api/projects/${projectUuid}/spectra/${s.spectrum_uuid}/relaxation-times`);
            return [s.id, (res.data.times || []) as number[]] as const;
          } catch (err: any) {
            failed.push(`${s.name}: ${err?.response?.data?.detail || 'request failed'}`);
            return [s.id, [] as number[]] as const;
          }
        }),
      );
      if (!cancelled) {
        setTimes(Object.fromEntries(entries));
        setError(failed.join(' — '));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, projectUuid, chosen]);

  return { times, error };
}
