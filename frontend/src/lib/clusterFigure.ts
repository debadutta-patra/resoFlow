/** Plotly traces for the data, model and residual of a fitted cluster. */

type Grid = (number | null)[][];

export interface ClusterSurface {
  cluster_id: number;
  plane: number;
  x_ppm: number[];
  y_ppm: number[];
  xlabel: string;
  ylabel: string;
  /** Null outside the points used by the fit. */
  experimental: Grid;
  model: Grid;
  residuals: Grid;
  /** Lowest and highest data point of the cluster over all planes. */
  intensity_range: [number, number] | null;
  noise_sigma: number | null;
  /** RMS residual in units of the noise. */
  misfit: number | null;
  /** Largest residual as a fraction of the strongest data point. */
  largest_residual: number | null;
  peaks: { assignment: string; x_ppm: number; y_ppm: number; height?: number | null }[];
}

/** The reply of a single-cluster fit in the spectra viewer, in the same shape. */
export function surfaceFromClusterFit(reply: any): ClusterSurface {
  return {
    cluster_id: reply.cluster_id,
    plane: 0,
    x_ppm: reply.x_ppm,
    y_ppm: reply.y_ppm,
    xlabel: 'HN (ppm)',
    ylabel: '15N (ppm)',
    experimental: reply.experimental,
    model: reply.model,
    residuals: reply.residuals,
    intensity_range: null,
    noise_sigma: null,
    misfit: null,
    largest_residual: null,
    peaks: (reply.peak_annotations ?? []).map((peak: any) => ({
      assignment: peak.label,
      x_ppm: peak.x_ppm,
      y_ppm: peak.y_ppm,
      height: peak.height,
    })),
  };
}

export interface FigureColors {
  data: string;
  fit: string;
  text: string;
  grid: string;
  /** Grid of the 3D view, which ignores transparency. */
  solidGrid: string;
  /** Low, zero and high residual. */
  residual: [string, string, string];
}

// Data and fit pass the colour-vision and contrast checks on the panel of each theme.
export const FIGURE_COLORS: Record<'light' | 'dark', FigureColors> = {
  light: {
    data: '#5e3c99',
    fit: '#e66101',
    text: '#4c4f69',
    grid: 'rgba(76, 79, 105, 0.15)',
    solidGrid: '#d5d8e0',
    residual: ['#257de0', '#efefef', '#ec4647'],
  },
  dark: {
    data: '#8b74e8',
    fit: '#d9772b',
    text: '#cdd6f4',
    grid: 'rgba(205, 214, 244, 0.15)',
    solidGrid: '#45475a',
    residual: ['#338ced', '#45455a', '#eb6263'],
  },
};

export function gridRange(...grids: Grid[]): [number, number] {
  let low = Infinity;
  let high = -Infinity;
  for (const grid of grids) {
    for (const row of grid) {
      for (const value of row) {
        if (value == null) continue;
        if (value < low) low = value;
        if (value > high) high = value;
      }
    }
  }
  return low <= high ? [low, high] : [0, 1];
}

/** Grid lines of a surface as one line trace; a null breaks the line at the edge of the window. */
export function wireframe(x: number[], y: number[], z: Grid) {
  const line = { x: [] as (number | null)[], y: [] as (number | null)[], z: [] as (number | null)[] };
  const add = (i: number, j: number) => {
    const value = z[j][i];
    line.x.push(value == null ? null : x[i]);
    line.y.push(value == null ? null : y[j]);
    line.z.push(value);
  };
  const lift = () => {
    line.x.push(null);
    line.y.push(null);
    line.z.push(null);
  };
  y.forEach((_, j) => {
    x.forEach((__, i) => add(i, j));
    lift();
  });
  x.forEach((_, i) => {
    y.forEach((__, j) => add(i, j));
    lift();
  });
  return line;
}

/** Residuals in units of the noise when it is known, and the symmetric limit of their colours. */
export function residualScale(surface: ClusterSurface): { values: Grid; limit: number; label: string } {
  const noise = surface.noise_sigma;
  const values = noise
    ? surface.residuals.map(row => row.map(value => (value == null ? null : value / noise)))
    : surface.residuals;
  const [low, high] = gridRange(values);
  const largest = Math.max(Math.abs(low), Math.abs(high));
  // Residuals that are only noise stay pale instead of filling the scale.
  return {
    values,
    limit: noise ? Math.max(5, largest) : largest || 1,
    label: noise ? 'Residual<br>(× noise)' : 'Residual',
  };
}

const residualColorscale = ([low, zero, high]: FigureColors['residual']) => [
  [0, low],
  [0.5, zero],
  [1, high],
];

const colorbar = (title: string, colors: FigureColors) => ({
  title: { text: title, font: { size: 10, color: colors.text } },
  thickness: 12,
  len: 0.7,
  tickfont: { size: 9, color: colors.text },
  exponentformat: 'e',
  nticks: 6,
  outlinewidth: 0,
});

function intensityRange(surface: ClusterSurface, lockScale: boolean): [number, number] {
  const shown = gridRange(surface.experimental, surface.model);
  const all = surface.intensity_range;
  return lockScale && all ? [Math.min(shown[0], all[0]), Math.max(shown[1], all[1])] : shown;
}

/** Above this many peaks the labels of a cluster cover each other. */
const MAX_LABELS = 8;

/** Peaks in the drawn window. A lost peak can lie far outside and would shrink the data to a dot. */
function drawnPeaks({ peaks, x_ppm, y_ppm }: ClusterSurface) {
  const within = (value: number, axis: number[]) => value >= Math.min(...axis) && value <= Math.max(...axis);
  return peaks.filter(peak => within(peak.x_ppm, x_ppm) && within(peak.y_ppm, y_ppm));
}

/** Peaks to label: all of a small cluster, only the chosen one of a large cluster. */
function labelledPeaks(surface: ClusterSurface, chosen?: string) {
  const peaks = drawnPeaks(surface);
  if (peaks.length <= MAX_LABELS || !peaks.some(peak => peak.assignment === chosen)) return peaks;
  return peaks.filter(peak => peak.assignment === chosen);
}

export function surfaceFigure(surface: ClusterSurface, colors: FigureColors, lockScale: boolean, chosen?: string) {
  const { x_ppm: x, y_ppm: y, experimental, model } = surface;
  const residual = residualScale(surface);
  const [low, high] = intensityRange(surface, lockScale);
  const pad = (high - low) * 0.05 || 1;
  const unit = surface.noise_sigma ? ' × noise' : '';

  const axis = (title: string) => ({
    title: { text: title, font: { size: 13, color: colors.text } },
    tickfont: { size: 12, color: colors.text },
    nticks: 6,
    gridcolor: colors.solidGrid,
    zeroline: false,
    showbackground: false,
    showspikes: false,
  });
  const labelled = labelledPeaks(surface, chosen).filter(peak => peak.height != null);
  // The top of a peak may lie between two points, above everything drawn. The height of a lost
  // peak can be anything; its label must not stretch the axis until the data look flat.
  const tops = labelled.map(peak => Math.min(Math.max(peak.height as number, low), high + (high - low) / 2));
  const top = Math.max(high, ...tops) + 2 * pad;

  return {
    data: [
      {
        type: 'surface',
        name: 'Residual',
        x,
        y,
        z: model,
        surfacecolor: residual.values,
        colorscale: residualColorscale(colors.residual),
        cmin: -residual.limit,
        cmax: residual.limit,
        opacity: 0.75,
        lighting: { ambient: 0.9, diffuse: 0.2, specular: 0 },
        contours: { x: { highlight: false }, y: { highlight: false }, z: { highlight: false } },
        colorbar: colorbar(residual.label, colors),
        text: model.map((row, j) =>
          row.map((value, i) =>
            value == null
              ? ''
              : `${x[i].toFixed(3)}, ${y[j].toFixed(2)} ppm<br>data ${experimental[j][i]?.toExponential(2)}` +
                `<br>fit ${value.toExponential(2)}<br>residual ${formatResidual(residual.values[j][i])}${unit}`,
          ),
        ),
        hoverinfo: 'text',
      },
      {
        type: 'scatter3d',
        mode: 'lines',
        name: 'Data',
        ...wireframe(x, y, experimental),
        line: { color: colors.data, width: 2 },
        hoverinfo: 'skip',
        showlegend: true,
      },
      {
        type: 'scatter3d',
        mode: 'lines',
        name: 'Fit',
        ...wireframe(x, y, model),
        line: { color: colors.fit, width: 5, dash: 'dash' },
        hoverinfo: 'skip',
        showlegend: true,
      },
      {
        type: 'scatter3d',
        mode: 'text',
        x: labelled.map(peak => peak.x_ppm),
        y: labelled.map(peak => peak.y_ppm),
        z: tops.map(height => height + pad),
        text: labelled.map(peak => peak.assignment),
        // Text shrinks with the extent of the scene, so the one label of a large cluster is larger.
        textfont: { size: labelled.length < drawnPeaks(surface).length ? 26 : 14, color: colors.text },
        hoverinfo: 'skip',
        showlegend: false,
      },
    ],
    layout: {
      margin: { l: 0, r: 0, t: 0, b: 0 },
      legend: { orientation: 'h', x: 0, y: 1, font: { size: 11, color: colors.text } },
      // Keeps hidden legend entries while planes change.
      uirevision: surface.cluster_id,
      scene: {
        aspectmode: 'manual',
        aspectratio: { x: 1.2, y: 1.2, z: 0.8 },
        camera: { eye: { x: -1.2, y: -1.5, z: 0.7 }, center: { x: 0, y: 0, z: -0.12 } },
        xaxis: { ...axis(surface.xlabel), autorange: 'reversed' },
        yaxis: { ...axis(surface.ylabel), autorange: 'reversed' },
        zaxis: { ...axis('Intensity'), range: [low - pad, top], exponentformat: 'e' },
      },
    },
  };
}

const formatResidual = (value: number | null) =>
  value == null ? '—' : Math.abs(value) < 1000 ? value.toFixed(1) : value.toExponential(2);

export type ContourPanel = 'experimental' | 'model' | 'residuals';

export function contourFigure(
  surface: ClusterSurface,
  panel: ContourPanel,
  colors: FigureColors,
  lockScale: boolean,
  chosen?: string,
) {
  const peaks = drawnPeaks(surface);
  const labels = new Set(labelledPeaks(surface, chosen));
  const isResidual = panel === 'residuals';
  const residual = residualScale(surface);
  const [zmin, zmax] = isResidual ? [-residual.limit, residual.limit] : intensityRange(surface, lockScale);
  const markers = {
    type: 'scatter',
    mode: 'markers+text',
    x: peaks.map(peak => peak.x_ppm),
    y: peaks.map(peak => peak.y_ppm),
    text: peaks.map(peak => (labels.has(peak) ? peak.assignment : '')),
    hovertext: peaks.map(peak => peak.assignment),
    textposition: 'top right',
    textfont: { size: 10, color: 'white' },
    marker: { symbol: 'x', color: 'white', size: 8, line: { width: 1, color: 'black' } },
    hoverinfo: 'text',
    showlegend: false,
  };
  return {
    data: [
      {
        type: 'contour',
        x: surface.x_ppm,
        y: surface.y_ppm,
        z: isResidual ? residual.values : surface[panel],
        zmin,
        zmax,
        autocontour: false,
        contours: { coloring: 'fill', start: zmin, end: zmax, size: (zmax - zmin) / 16 || 1 },
        line: { width: 0.5 },
        colorscale: isResidual ? residualColorscale(colors.residual) : 'Viridis',
        colorbar: colorbar(isResidual ? residual.label : 'Intensity', colors),
      },
      ...(isResidual ? [] : [markers]),
    ],
    layout: {
      margin: { l: 45, r: 10, t: 10, b: 40 },
      xaxis: { title: { text: surface.xlabel, font: { size: 10 } }, autorange: 'reversed', tickfont: { size: 9 } },
      yaxis: { title: { text: surface.ylabel, font: { size: 10 } }, autorange: 'reversed', tickfont: { size: 9 } },
    },
  };
}
