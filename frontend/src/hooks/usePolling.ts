import { useEffect, useRef } from 'react';
import { pollWhileVisible } from '../lib/polling';

/** Calls the latest `poll` every `ms` while `active` and the tab is visible. The first call is up to the caller. */
export function usePolling(poll: () => unknown, ms: number, active: boolean): void {
  const latest = useRef(poll);
  useEffect(() => {
    latest.current = poll;
  });
  useEffect(() => {
    if (!active) return;
    return pollWhileVisible(() => void latest.current(), ms);
  }, [active, ms]);
}
