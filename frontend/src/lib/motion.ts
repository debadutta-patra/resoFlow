/** For `scrollIntoView`, whose explicit behaviour the reduced-motion rules in index.css cannot change. */
export const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
