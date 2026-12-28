// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ColorControls } from './ColorControls';
import { DEFAULT_VIEWER_SETTINGS, type ViewerSettings } from '../../lib/structureViewer';

function renderControls(settings: Partial<ViewerSettings>) {
  return render(
    <ColorControls
      settings={{ ...DEFAULT_VIEWER_SETTINGS, palette: 'viridis', ...settings }}
      residues={[]}
      onPaletteChange={vi.fn()}
      onReverseChange={vi.fn()}
      onRangeModeChange={vi.fn()}
      onManualRangeChange={vi.fn()}
      onScaleChange={vi.fn()}
      onNoDataStyleChange={vi.fn()}
    />
  );
}

const PALETTE_HINT = /This palette is sequential/;
const CENTRED_HINT = /centred on zero/;
const MAGNITUDE_HINT = /Range covers the plotted magnitudes/;
const LOG_HINT = /loses its sign/;

afterEach(cleanup);

describe('ColorControls hints', () => {
  it('says a signed metric is centred on zero on a linear scale', () => {
    renderControls({ transform: 'signed', scale: 'linear' });
    expect(screen.getByText(PALETTE_HINT)).toBeTruthy();
    expect(screen.getByText(CENTRED_HINT)).toBeTruthy();
    expect(screen.queryByText(MAGNITUDE_HINT)).toBeNull();
    expect(screen.queryByText(LOG_HINT)).toBeNull();
  });

  it('says nothing about zero on a log scale, which colours by magnitude', () => {
    renderControls({ transform: 'signed', scale: 'log' });
    expect(screen.queryByText(PALETTE_HINT)).toBeNull();
    expect(screen.queryByText(CENTRED_HINT)).toBeNull();
    expect(screen.getByText(MAGNITUDE_HINT)).toBeTruthy();
    expect(screen.getByText(LOG_HINT)).toBeTruthy();
  });

  it('does not suggest another palette when a diverging one is chosen', () => {
    renderControls({ transform: 'signed', scale: 'linear', palette: 'blue_white_red' });
    expect(screen.queryByText(PALETTE_HINT)).toBeNull();
    expect(screen.getByText(CENTRED_HINT)).toBeTruthy();
  });
});
