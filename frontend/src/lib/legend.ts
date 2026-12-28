/**
 * Colour-bar legend: layout and drawing.
 *
 * The same data drives the on-screen overlay (CSS) and the composited export
 * (canvas 2D), so a PNG always shows the legend that was on screen — just at
 * the export resolution.
 */

import { formatRangeBound, getColorForValue, resolvePalette, type PaletteName } from './structureViewer';

export interface LegendData {
  min: number;
  max: number;
  /** Centre the ramp on zero and label it. */
  signed: boolean;
  /** `min` and `max` are log10 of the magnitude; they are labelled as values. */
  log: boolean;
  palette: string;
  reverse: boolean;
  label: string;
  unit: string;
}

export interface LegendLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  barHeight: number;
  fontSize: number;
  titleHeight: number;
}

/** Proportional layout that stays readable from thumbnails to 4× exports. */
export function legendLayout(canvasWidth: number, canvasHeight: number): LegendLayout {
  const width = Math.max(160, Math.min(420, Math.round(canvasWidth * 0.3)));
  const barHeight = Math.max(10, Math.round(width * 0.055));
  const fontSize = Math.max(11, Math.round(width * 0.036));
  const titleHeight = Math.round(fontSize * 1.7);
  const height = titleHeight + barHeight + Math.round(fontSize * 1.9);
  const pad = Math.max(12, Math.round(canvasWidth * 0.02));
  return {
    x: pad,
    y: Math.max(pad, canvasHeight - height - pad),
    width,
    height,
    barHeight,
    fontSize,
    titleHeight,
  };
}

/** Ticks to label: the ends, plus zero when the range straddles it. */
export function legendTicks(data: LegendData): number[] {
  const ticks = [data.min];
  // Zero of a log scale is the value 1, which is no midpoint.
  if (!data.log && data.min < 0 && data.max > 0) ticks.push(0);
  ticks.push(data.max);
  return ticks;
}

function resolvedPalette(data: LegendData): { name: PaletteName; diverging: boolean } {
  return resolvePalette(data.palette);
}

/** Colour at a normalised position, honouring the reverse flag. */
export function legendColorAt(data: LegendData, t: number): string {
  const palette = resolvedPalette(data);
  const position = data.reverse ? 1 - t : t;
  return getColorForValue(position, palette.name, palette.diverging);
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, height / 2, width / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Draw the legend into a 2D context sized ``width`` × ``height``.
 *
 * Kept free of DOM lookups so it can be tested with a stub context.
 */
export function drawLegend(
  ctx: CanvasRenderingContext2D,
  data: LegendData,
  width: number,
  height: number
): LegendLayout {
  const layout = legendLayout(width, height);
  const { x, y, fontSize, barHeight, titleHeight } = layout;

  // Panel behind the bar, so the legend survives a busy background.
  ctx.save();
  ctx.globalAlpha = 0.86;
  ctx.fillStyle = '#ffffff';
  roundedRect(ctx, x - 8, y - 6, layout.width + 16, layout.height + 12, 8);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Titles: metric on the left, palette on the right.
  ctx.fillStyle = '#111827';
  ctx.font = `600 ${fontSize}px Inter, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  const unit = data.unit ? ` (${data.unit})` : '';
  ctx.fillText(`${data.label}${unit}`, x, y + fontSize);

  ctx.font = `${Math.round(fontSize * 0.85)}px Inter, sans-serif`;
  ctx.fillStyle = '#6b7280';
  ctx.textAlign = 'right';
  ctx.fillText(
    `${data.palette}${data.reverse ? ' (reversed)' : ''}`,
    x + layout.width,
    y + fontSize
  );
  ctx.textAlign = 'left';

  // Gradient bar.
  const barY = y + titleHeight;
  const gradient = ctx.createLinearGradient(x, barY, x + layout.width, barY);
  for (let step = 0; step <= 16; step++) {
    const t = step / 16;
    gradient.addColorStop(t, legendColorAt(data, t));
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(x, barY, layout.width, barHeight);

  // Ticks.
  ctx.font = `${Math.round(fontSize * 0.8)}px Inter, sans-serif`;
  ctx.fillStyle = '#374151';
  ctx.textBaseline = 'top';
  const ticks = legendTicks(data);
  const span = data.max - data.min || 1;
  ticks.forEach((tick, index) => {
    const ratio = (tick - data.min) / span;
    const tickX = x + ratio * layout.width;
    ctx.textAlign = index === 0 ? 'left' : index === ticks.length - 1 ? 'right' : 'center';
    ctx.fillText(formatRangeBound(tick, data.log), tickX, barY + barHeight + Math.round(fontSize * 0.25));
  });
  if (data.log) {
    ctx.textAlign = 'center';
    ctx.fillText('log scale', x + layout.width / 2, barY + barHeight + Math.round(fontSize * 0.25));
  }

  ctx.restore();
  return layout;
}
