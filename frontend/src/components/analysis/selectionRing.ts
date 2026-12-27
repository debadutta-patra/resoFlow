/** Plotly trace that marks the chosen residue in a plot over the sequence. */
export const selectionRing = (x: number, y: number, axes: { xaxis?: string; yaxis?: string } = {}) => ({
  x: [x],
  y: [y],
  ...axes,
  type: 'scatter',
  mode: 'markers',
  marker: { symbol: 'circle-open', size: 17, color: '#3b82f6', line: { width: 2.5, color: '#3b82f6' } },
  hoverinfo: 'skip',
  showlegend: false,
});
