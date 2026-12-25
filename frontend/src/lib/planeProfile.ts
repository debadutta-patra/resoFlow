/** Plotly figure of one peak over the planes. */
import type { FigureColors } from './clusterFigure';
import { planeValue, residualsOf, type FitPeak, type FittedPlanes } from './peakFitResults';

export function profileFigure(peak: FitPeak, plane: number, planes: FittedPlanes | null, colors: FigureColors) {
  const axis = planes?.axis;
  const values = axis?.values ?? null;
  const position = (index: number) => (values ? values[index] : index);
  const residuals = residualsOf(planes, peak)?.at_top;

  // Reference planes have no place on the axis; their height is drawn as a level instead.
  const points = [...peak.planes.keys()]
    .filter(index => position(index) != null)
    .sort((a, b) => (position(a) as number) - (position(b) as number) || a - b);
  const references = [...peak.planes.keys()].filter(index => position(index) == null);
  const x = points.map(position);
  const label = (index: number) => [`plane ${index}`, planeValue(index, axis)].filter(Boolean).join(' · ');
  const marker = (color: string) => ({
    color,
    size: points.map(index => (index === plane ? 11 : 5)),
    line: { width: points.map(index => (index === plane ? 2 : 0)), color: colors.text },
  });
  const text = { size: 11, color: colors.text };

  const data: any[] = [
    {
      type: 'scatter',
      mode: 'lines+markers',
      x,
      y: points.map(index => peak.planes.get(index)?.height ?? null),
      error_y: {
        type: 'data',
        array: points.map(index => peak.planes.get(index)?.height_err ?? 0),
        color: colors.data,
        thickness: 1,
        width: 0,
      },
      line: { color: colors.data, width: 1.5 },
      marker: marker(colors.data),
      customdata: points,
      text: points.map(label),
      hovertemplate: '%{text}<br>height %{y:.3e}<extra></extra>',
      showlegend: false,
    },
  ];
  if (residuals) {
    data.push({
      type: 'scatter',
      mode: 'lines+markers',
      x,
      y: points.map(index => residuals[index] ?? null),
      yaxis: 'y2',
      line: { color: colors.fit, width: 1.5 },
      marker: marker(colors.fit),
      customdata: points,
      text: points.map(label),
      hovertemplate: '%{text}<br>residual %{y:.3e}<extra></extra>',
      showlegend: false,
    });
  }

  const levels = references.map(index => ({ index, height: peak.planes.get(index)?.height }));
  const last = points.length ? position(points[points.length - 1]) : null;
  const current = position(plane);
  return {
    data,
    layout: {
      margin: { l: 60, r: 15, t: 15, b: 48 },
      hovermode: 'closest',
      xaxis: {
        title: { text: axis?.values ? `${axis.name} (${axis.unit})` : 'Plane' },
        anchor: residuals ? 'y2' : 'y',
      },
      yaxis: {
        title: { text: 'Height' },
        domain: residuals ? [0.4, 1] : [0, 1],
        exponentformat: 'e',
        rangemode: 'tozero',
      },
      ...(residuals && {
        yaxis2: {
          title: { text: 'Residual', font: text },
          domain: [0, 0.27],
          exponentformat: 'e',
          tickfont: { size: 10, color: colors.text },
          gridcolor: colors.grid,
          zeroline: true,
          zerolinecolor: colors.text,
          nticks: 4,
        },
      }),
      shapes: [
        ...levels
          .filter(level => level.height != null)
          .map(level => ({
            type: 'line',
            xref: 'paper',
            x0: 0,
            x1: 1,
            y0: level.height,
            y1: level.height,
            line: { color: colors.text, width: level.index === plane ? 2 : 1, dash: 'dot' },
          })),
        ...(current != null
          ? [
              {
                type: 'line',
                yref: 'paper',
                x0: current,
                x1: current,
                y0: 0,
                y1: 1,
                line: { color: colors.text, width: 1 },
                layer: 'below',
              },
            ]
          : []),
      ],
      annotations:
        levels.length && levels[0].height != null && last != null
          ? [
              {
                xref: 'paper',
                x: 1,
                xanchor: 'right',
                y: levels[0].height,
                yanchor: 'top',
                text: 'reference',
                showarrow: false,
                font: { size: 10, color: colors.text },
              },
            ]
          : [],
    },
  };
}
