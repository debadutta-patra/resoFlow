/** Asking the server again and again, but only while someone can see the answer. */

const isHidden = () => document.visibilityState === 'hidden';

/** Calls `poll` every `ms` while the tab is visible, and at once when it is shown again. Returns the stop function. */
export function pollWhileVisible(poll: () => void, ms: number): () => void {
  let timer: number | undefined;
  const start = () => {
    window.clearInterval(timer);
    timer = window.setInterval(poll, ms);
  };
  const onVisibility = () => {
    if (isHidden()) {
      window.clearInterval(timer);
    } else {
      poll();
      start();
    }
  };
  if (!isHidden()) start();
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

/** Calls `next` once after `ms`; in a hidden tab, when it is shown again. Returns the cancel function. */
export function afterDelayWhenVisible(next: () => void, ms: number): () => void {
  const run = () => {
    if (isHidden()) return;
    document.removeEventListener('visibilitychange', run);
    next();
  };
  const timer = window.setTimeout(() => {
    document.addEventListener('visibilitychange', run);
    run();
  }, ms);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', run);
  };
}
