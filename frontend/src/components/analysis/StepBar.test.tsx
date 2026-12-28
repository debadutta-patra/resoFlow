// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { type Step, StepBar, StepIcon } from './StepBar';
import { MethodsPipelineIcon } from '../icons';

afterEach(cleanup);

const open = vi.fn();
const steps: Step[] = [
  { id: 'a', label: 'Experiments', icon: null, note: '2 spectra', state: 'done', onClick: () => open('a') },
  { id: 'b', label: 'Methods', icon: null, note: '1 error', state: 'warn', next: true, hint: 'Cannot run: Unknown parameter', onClick: () => open('b') },
  { id: 'c', label: 'Results', icon: null, note: 'No results yet', state: 'blocked', disabled: true, onClick: () => open('c') },
];

it('names the steps, the open one, and what each of them says', () => {
  render(<StepBar steps={steps} active="a" />);
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
  const noteOf = (name: string) => document.getElementById(button(name).getAttribute('aria-describedby')!)?.textContent;
  expect(button('Experiments').getAttribute('aria-current')).toBe('step');
  expect(button('Methods').getAttribute('aria-current')).toBeNull();
  expect(noteOf('Methods')).toBe('1 error, next step');
  expect(button('Methods').title).toBe('Cannot run: Unknown parameter');
  fireEvent.click(button('Methods'));
  expect(open).toHaveBeenLastCalledWith('b');
  expect(button('Results').disabled).toBe(true);
});

it('renders StepIcon as a decorative svg tile', () => {
  const { container } = render(<StepIcon icon={MethodsPipelineIcon} />);
  expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
});
