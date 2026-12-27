// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const drawn = vi.hoisted(() => [] as any[]);
vi.mock('plotly.js', () => ({ default: {} }));
vi.mock('react-plotly.js/factory', () => ({ default: () => (props: any) => { drawn.push(props); return null; } }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));

import Plot from './Plot';

it('shows axis titles given as plain text, in the colour of the theme', () => {
  render(<Plot data={[]} layout={{ xaxis: { title: 'Residue' }, yaxis: { title: { text: 'Rate', font: { size: 14 } } }, yaxis2: { title: 'Resid.' } }} />);
  const { layout } = drawn.at(-1);
  expect(layout.xaxis.title).toMatchObject({ text: 'Residue', font: { size: 11, color: '#161c2d' } });
  expect(layout.yaxis.title).toMatchObject({ text: 'Rate', font: { size: 14 } });
  expect(layout.yaxis2.title).toMatchObject({ text: 'Resid.', font: { size: 11, color: '#161c2d' } });
});
