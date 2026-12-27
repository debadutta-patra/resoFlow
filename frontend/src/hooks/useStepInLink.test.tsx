// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { BrowserRouter, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { useChoiceInLink, useStepInLink } from './useStepInLink';

const wrapper = ({ children }: { children: ReactNode }) => createElement(BrowserRouter, null, children);
const at = (address: string) => window.history.replaceState(null, '', address);
const address = () => window.location.pathname + window.location.search;
const STEPS = ['setup', 'logs', 'results'] as const;

afterEach(cleanup);

const open = (known: readonly (typeof STEPS)[number][] = STEPS, initial = { fallback: 'setup' as (typeof STEPS)[number], ready: true }) =>
  renderHook(
    ({ fallback, ready }) => {
      const [step, setStep] = useStepInLink(known, fallback, ready);
      return { step, setStep, navigate: useNavigate() };
    },
    { wrapper, initialProps: initial },
  ).result;

describe('the open step in the link', () => {
  it('opens the step of the link', () => {
    at('/a?tab=logs');
    expect(open().current.step).toBe('logs');
  });

  it.each(['/a', '/a?tab=', '/a?tab=nonsense'])('opens the usual step for %s, and names it', (link) => {
    at(link);
    expect(open().current.step).toBe('setup');
    expect(address()).toBe('/a?tab=setup');
  });

  it('does not open a step that has nothing to show yet', () => {
    at('/a?tab=results');
    expect(open(['setup', 'logs']).current.step).toBe('setup');
    expect(address()).toBe('/a?tab=setup');
  });

  it('follows the page, keeps the other values and adds nothing to the history', () => {
    at('/a?res=12N');
    const page = open();
    const length = window.history.length;
    act(() => page.current.setStep('logs'));
    expect(address()).toBe('/a?res=12N&tab=logs');
    act(() => page.current.setStep(step => (step === 'logs' ? 'results' : step)));
    expect(address()).toBe('/a?res=12N&tab=results');
    expect(window.history.length).toBe(length);
  });

  it('waits for a page that does not know its usual step yet, then stays on it', () => {
    at('/a');
    const { result, rerender } = renderHook(
      ({ fallback, ready }) => useStepInLink(STEPS, fallback, ready)[0],
      { wrapper, initialProps: { fallback: 'setup' as (typeof STEPS)[number], ready: false } },
    );
    expect(address()).toBe('/a');
    rerender({ fallback: 'results', ready: true });
    expect(result.current).toBe('results');
    expect(address()).toBe('/a?tab=results');
    rerender({ fallback: 'setup', ready: true });
    expect(result.current).toBe('results');
  });

  it('goes back to the usual step when the menu opens the same page again', () => {
    at('/a?tab=logs');
    const page = open();
    act(() => page.current.navigate('/a'));
    expect(page.current.step).toBe('setup');
    expect(address()).toBe('/a?tab=setup');
  });

  it('leaves the link of another page alone', () => {
    at('/a?tab=logs');
    const page = open();
    act(() => page.current.navigate('/b'));
    expect(address()).toBe('/b');
  });
});

describe('a choice in the link', () => {
  it('is there only once it is made', () => {
    at('/run');
    const { result } = renderHook(() => useChoiceInLink('view', ['log', 'fids']));
    expect(result.current[0]).toBeNull();
    expect(address()).toBe('/run');
    act(() => result.current[1]('fids'));
    expect(address()).toBe('/run?view=fids');
    act(() => result.current[1](null));
    expect(address()).toBe('/run');
  });

  it('is read from the link when the page knows it', () => {
    at('/run?view=fids');
    expect(renderHook(() => useChoiceInLink('view', ['log', 'fids'])).result.current[0]).toBe('fids');
    expect(renderHook(() => useChoiceInLink('view', ['log'])).result.current[0]).toBeNull();
  });
});
