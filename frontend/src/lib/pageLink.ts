/**
 * Values kept in the query of the page address, so that a reload or a copied link opens
 * the same place. They replace the current history entry: Back leaves the page.
 */

/** The open step or tab of a page. */
export const STEP_PARAM = 'tab';
/** The method step whose results are shown. */
export const METHOD_STEP_PARAM = 'step';

export function readLinkParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

/** The value of `name`, only when it is one the page knows. */
export function readLinkChoice<T extends string>(name: string, known: readonly T[]): T | null {
  const value = readLinkParam(name);
  return known.find(choice => choice === value) ?? null;
}

export function writeLinkParam(name: string, value: string | null): void {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(name, value);
  else url.searchParams.delete(name);
  if (url.href === window.location.href) return;
  // The router's own state stays, or Back and Forward would lose their place.
  window.history.replaceState(window.history.state, '', url);
}
