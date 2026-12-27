import { useEffect, useRef } from 'react';

const hasEnded = (status: string | undefined) =>
  ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'CANCELLED'].includes(status ?? '');

/**
 * Calls `onEnd` when a run ends while the page is open, however it ends. A page opened on a
 * finished run loads its results itself; calling `onEnd` for that would load them twice.
 */
export function useRunEnd(status: string | undefined, onEnd: () => void): void {
  const previous = useRef(status);
  useEffect(() => {
    const wasOver = hasEnded(previous.current);
    previous.current = status;
    if (!wasOver && hasEnded(status)) onEnd();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the status counts
  }, [status]);
}
