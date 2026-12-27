// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterDelayWhenVisible, pollWhileVisible } from './polling';

function show(state: 'visible' | 'hidden') {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('polling', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('pauses while the tab is hidden and asks at once when it is shown again', () => {
    const poll = vi.fn();
    const stop = pollWhileVisible(poll, 1000);
    vi.advanceTimersByTime(2000);
    expect(poll).toHaveBeenCalledTimes(2);
    show('hidden');
    vi.advanceTimersByTime(60000);
    expect(poll).toHaveBeenCalledTimes(2);
    show('visible');
    expect(poll).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1000);
    expect(poll).toHaveBeenCalledTimes(4);
    stop();
    show('visible');
    vi.advanceTimersByTime(5000);
    expect(poll).toHaveBeenCalledTimes(4);
  });

  it('does not start in a hidden tab', () => {
    show('hidden');
    const poll = vi.fn();
    const stop = pollWhileVisible(poll, 1000);
    vi.advanceTimersByTime(5000);
    expect(poll).not.toHaveBeenCalled();
    show('visible');
    expect(poll).toHaveBeenCalledTimes(1);
    stop();
  });

  it('holds a single delayed call until the tab is visible, and can cancel it', () => {
    const next = vi.fn();
    afterDelayWhenVisible(next, 1000);
    show('hidden');
    vi.advanceTimersByTime(5000);
    expect(next).not.toHaveBeenCalled();
    show('visible');
    show('visible');
    expect(next).toHaveBeenCalledTimes(1);

    const cancel = afterDelayWhenVisible(next, 1000);
    show('hidden');
    vi.advanceTimersByTime(1000);
    cancel();
    show('visible');
    expect(next).toHaveBeenCalledTimes(1);
  });
});
