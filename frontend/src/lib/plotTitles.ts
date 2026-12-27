/** Plotly 3 shows a title only when it is `{ text }`; plain text is dropped without a word. */

type Dict = Record<string, any>;

const withTitle = (part: Dict, font?: Dict): Dict =>
  typeof part?.title === 'string' ? { ...part, title: { text: part.title, ...(font && { font }) } } : part;

/** The layout with the titles of the plot and of every axis (`xaxis`, `yaxis2`, …) as objects; `axisFont` is for the axes. */
export function layoutTitles(layout: Dict | undefined, axisFont?: Dict): Dict {
  const out: Dict = withTitle({ ...layout });
  for (const key of Object.keys(out)) {
    if (/^[xy]axis\d*$/.test(key)) out[key] = withTitle(out[key], axisFont);
  }
  return out;
}

/** The traces with the titles of their colour bars as objects. */
export function traceTitles(data: Dict[]): Dict[] {
  if (!data?.some(t => typeof (t?.colorbar?.title ?? t?.marker?.colorbar?.title) === 'string')) return data;
  return data.map(t => ({
    ...t,
    ...(t.colorbar && { colorbar: withTitle(t.colorbar) }),
    ...(t.marker?.colorbar && { marker: { ...t.marker, colorbar: withTitle(t.marker.colorbar) } }),
  }));
}

/** The title of a CEST offset axis from a unit label such as "ppm (¹³C)". */
export function offsetTitle(unitLabel = 'ppm'): string {
  const [, unit, nucleus] = unitLabel.match(/^(.*?) \((.+)\)$/) ?? [];
  return `${nucleus ?? '¹⁵N'} offset (${unit ?? unitLabel})`;
}
