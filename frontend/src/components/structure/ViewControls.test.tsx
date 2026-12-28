/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ViewControls } from './ViewControls';
import { DEFAULT_VIEW_SPEC, setSection, type ViewSpec } from '../../lib/viewSpec';

afterEach(cleanup);

function draw(representation: Partial<ViewSpec['representation']> = {}) {
  const onRepresentationChange = vi.fn();
  render(
    <ViewControls
      viewSpec={setSection(DEFAULT_VIEW_SPEC, 'representation', representation)}
      onRepresentationChange={onRepresentationChange}
      onSceneChange={vi.fn()}
      onRememberCamera={vi.fn()}
      onResetCamera={vi.fn()}
      onHighlightChange={vi.fn()}
    />
  );
  const slider = screen.getByLabelText('Minimum thickness') as HTMLInputElement;
  return { slider, onRepresentationChange };
}

describe('Minimum thickness', () => {
  it('stores the percentage as a fraction', () => {
    const { slider, onRepresentationChange } = draw();
    expect(slider.getAttribute('aria-valuetext')).toBe('Default');

    fireEvent.change(slider, { target: { value: '35' } });
    expect(onRepresentationChange).toHaveBeenCalledWith({ min_width: 0.35 });
  });

  it('shows the stored value', () => {
    const { slider } = draw({ min_width: 0.35 });
    expect(slider.value).toBe('35');
    expect(screen.getByText('35%')).toBeTruthy();
  });

  it('is off when the metric does not set the width', () => {
    expect(draw({ data_mode: 'color_only' }).slider.disabled).toBe(true);
    cleanup();
    expect(draw({ base: 'surface' }).slider.disabled).toBe(true);
  });
});
