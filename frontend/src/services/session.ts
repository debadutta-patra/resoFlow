/**
 * Whether the server still accepts the sign-in of this page.
 *
 * When it stops doing so, requests wait here until the user has signed in again (or has left),
 * so the page stays open with whatever was not saved. `api.ts` reports the refusal,
 * `AuthContext` settles it and shows the dialog.
 */
let active = false;
let waiting: { answer: Promise<boolean>; settle: (renewed: boolean) => void } | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

/** False before sign-in is confirmed and after sign-out: a refused request is then just refused. */
export const isSessionActive = () => active;

export const isSignInNeeded = () => waiting !== null;

/** Resolves to true once the user has signed in again, false if they signed out instead. */
export function waitForSignIn(): Promise<boolean> {
  if (!waiting) {
    let settle!: (renewed: boolean) => void;
    const answer = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    waiting = { answer, settle };
    notify();
  }
  return waiting.answer;
}

/** The user signed in (true) or out (false). */
export function setSessionActive(next: boolean): void {
  active = next;
  const held = waiting;
  waiting = null;
  held?.settle(next);
  if (held) notify();
}

export function subscribeToSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
