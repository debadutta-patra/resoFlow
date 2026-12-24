/** One processing run, asked for again every second and a half while its job is not finished. */
import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../services/api';
import {
  apiErrorText,
  isActive,
  processingUrl,
  type ProcessingRunDetail,
} from '../lib/processing';

const POLL_MS = 1500;

export function useProcessingRun(projectUuid: string, runUuid: string) {
  const [run, setRun] = useState<ProcessingRunDetail | null>(null);
  const [error, setError] = useState('');
  // Counts answers that matter; one that was overtaken by a newer request is dropped.
  const latest = useRef(0);
  const url = processingUrl(projectUuid, runUuid);

  /** Shows a run the server returned for another request, and drops older answers. */
  const accept = useCallback((next: ProcessingRunDetail) => {
    latest.current += 1;
    setRun(next);
    setError('');
  }, []);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const res = await api.get<ProcessingRunDetail>(url);
      if (request === latest.current) {
        setRun(res.data);
        setError('');
      }
    } catch (err) {
      if (request === latest.current) {
        setError(apiErrorText(err, 'The run could not be loaded.'));
      }
    }
  }, [url]);

  useEffect(() => {
    void refresh();
    const counter = latest;
    return () => {
      counter.current += 1;
    };
  }, [refresh]);

  const active = run !== null && isActive(run);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [active, refresh]);

  return { run, error, accept, refresh };
}
