import { describe, expect, it, vi } from 'vitest';
import { drawLegend, legendColorAt, legendLayout, legendTicks, type LegendData } from './legend';

const DATA: LegendData = {
  min: -6.52,
  max: 6.52,
  signed: true,
  log: false,
  palette: 'blue_white_red',
  reverse: false,
  label: 'Δω_AB',
  unit: 'ppm',
};

describe('legendLayout', () => {
  it('scales with the image but stays readable', () => {
    const small = legendLayout(400, 300);
    const large = legendLayout(2400, 1800);

    expect(large.width).toBeGreaterThan(small.width);
    expect(small.width).toBeGreaterThanOrEqual(160);
    expect(large.width).toBeLessThanOrEqual(420);
    expect(small.fontSize).toBeGreaterThanOrEqual(11);
  });

  it('keeps the legend inside the canvas', () => {
    const layout = legendLayout(400, 300);
    expect(layout.x).toBeGreaterThanOrEqual(0);
    expect(layout.y).toBeGreaterThanOrEqual(0);
    expect(layout.y + layout.height).toBeLessThanOrEqual(300);
  });
});

describe('legendTicks', () => {
  it('labels both ends and zero for a signed range', () => {
    expect(legendTicks(DATA)).toEqual([-6.52, 0, 6.52]);
  });

  it('omits zero when the range does not straddle it', () => {
    expect(legendTicks({ ...DATA, min: 0, max: 6 })).toEqual([0, 6]);
    expect(legendTicks({ ...DATA, min: -2, max: 3, signed: false, log: true })).toEqual([-2, 3]);
  });
});

describe('legendColorAt', () => {
  it('runs blue to red for blue-white-red', () => {
    expect(legendColorAt(DATA, 0)).toBe('#374eb8');
    expect(legendColorAt(DATA, 1)).toBe('#df3b3b');
  });

  it('honours the reverse flag', () => {
    expect(legendColorAt({ ...DATA, reverse: true }, 0)).toBe('#df3b3b');
  });
});

describe('drawLegend', () => {
  function stubContext() {
    const gradient = { addColorStop: vi.fn() };
    return {
      gradient,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
      createLinearGradient: vi.fn(() => gradient),
      globalAlpha: 1,
      fillStyle: '',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    } as unknown as CanvasRenderingContext2D & { gradient: { addColorStop: unknown }; fillText: unknown };
  }

  it('draws a gradient bar and labels every tick', () => {
    const ctx = stubContext();
    const layout = drawLegend(ctx, DATA, 1200, 900);

    // The bar gets a multi-stop gradient.
    const addColorStop = (ctx as unknown as { gradient: { addColorStop: { mock: { calls: unknown[] } } } }).gradient.addColorStop;
    expect(addColorStop.mock.calls.length).toBeGreaterThan(5);

    const texts = (ctx.fillText as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(c => c[0]);
    expect(texts).toContain('Δω_AB (ppm)');
    expect(texts).toContain('blue_white_red');
    expect(texts).toContain('-6.52');
    expect(texts).toContain('0.00');
    expect(texts).toContain('6.52');

    expect(layout.width).toBeGreaterThan(0);
    // Drawing must not leak canvas state.
    expect((ctx.save as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(
      (ctx.restore as unknown as { mock: { calls: unknown[] } }).mock.calls.length
    );
  });

  it('labels a log scale in the unit of the metric', () => {
    const ctx = stubContext();
    drawLegend(ctx, { ...DATA, min: -2.5, max: 2, signed: false, log: true }, 800, 600);
    const texts = (ctx.fillText as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(c => c[0]);
    expect(texts).toEqual(expect.arrayContaining(['0.00316', 'log scale', '100']));
    expect(texts).not.toContain('0.00');
  });

  it('notes a reversed palette in the label', () => {
    const ctx = stubContext();
    drawLegend(ctx, { ...DATA, reverse: true }, 800, 600);
    const texts = (ctx.fillText as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(c => c[0]);
    expect(texts).toContain('blue_white_red (reversed)');
  });
});
