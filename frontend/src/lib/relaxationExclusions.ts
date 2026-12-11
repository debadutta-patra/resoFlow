/**
 * State helpers for the relaxation plane filter.
 *
 * `excluded_planes` is keyed by spectrum id, so clearing the last excluded
 * plane of a spectrum removes the key entirely: an empty list in the saved
 * parameters would otherwise read as "filter configured" on the next run.
 */

export function togglePlaneExclusion(
  map: Record<number, number[]>,
  spectrumId: number,
  planeIndex: number
): Record<number, number[]> {
  const current = map[spectrumId] ?? [];
  const next = current.includes(planeIndex)
    ? current.filter(i => i !== planeIndex)
    : [...current, planeIndex].sort((a, b) => a - b);

  const out = { ...map };
  if (next.length) out[spectrumId] = next;
  else delete out[spectrumId];
  return out;
}

export function excludedPlaneCount(map: Record<number, number[]>): number {
  return Object.values(map).reduce((total, planes) => total + planes.length, 0);
}
