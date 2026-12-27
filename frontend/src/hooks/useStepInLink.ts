import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { STEP_PARAM, readLinkChoice, writeLinkParam } from '../lib/pageLink';

/**
 * The open step of a page, kept in its address (`?tab=`).
 *
 * `known` are the steps a link may open now; any other value opens `fallback`. A page that
 * learns its fallback from the server passes `ready: false` until then.
 */
export function useStepInLink<T extends string>(
  known: readonly T[],
  fallback: T,
  ready = true,
): [T, Dispatch<SetStateAction<T>>] {
  const [step, setStep] = useState<T | null>(() => readLinkChoice(STEP_PARAM, known) ?? (ready ? fallback : null));

  useEffect(() => {
    if (ready) setStep(current => current ?? fallback);
  }, [ready, fallback]);

  useEffect(() => {
    if (step) writeLinkParam(STEP_PARAM, step);
  }, [step]);

  // A link to the page that is already open, such as its entry in the side menu.
  const { key, pathname } = useLocation();
  const seen = useRef({ key, pathname });
  useEffect(() => {
    const before = seen.current;
    seen.current = { key, pathname };
    if (before.key === key || before.pathname !== pathname) return;
    const next = readLinkChoice(STEP_PARAM, known) ?? fallback;
    setStep(next);
    writeLinkParam(STEP_PARAM, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new address counts
  }, [key, pathname]);

  const choose = useCallback<Dispatch<SetStateAction<T>>>(
    next => setStep(current => (typeof next === 'function' ? next(current ?? fallback) : next)),
    [fallback],
  );
  return [step ?? fallback, choose];
}

/**
 * A choice kept in the address only once it is made. `null` lets the page decide, as a
 * processing run does while it moves from step to step.
 */
export function useChoiceInLink<T extends string>(name: string, known: readonly T[]): [T | null, (choice: T | null) => void] {
  const [choice, setChoice] = useState<T | null>(() => readLinkChoice(name, known));
  const choose = useCallback(
    (next: T | null) => {
      setChoice(next);
      writeLinkParam(name, next);
    },
    [name],
  );
  return [choice, choose];
}
