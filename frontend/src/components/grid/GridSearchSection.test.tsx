// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../services/api';
import { GridSearchSection } from './GridSearchSection';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('../Plot', () => ({ default: () => <div data-testid="plot" /> }));

const pairs = [
  ['KEX_AB, T->25.0C', 'PB, T->25.0C'],
  ['KEX_AB, T->35.0C', 'PB, T->35.0C'],
];
const parameters = pairs.flat();

const surfacesAsked = () =>
  vi.mocked(api.get).mock.calls
    .map(([url]) => new URL(url, 'http://x'))
    .filter(u => u.pathname.endsWith('/2d'))
    .map(u => [u.searchParams.get('x'), u.searchParams.get('y')]);

describe('GridSearchSection with two temperatures', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      const { pathname, searchParams } = new URL(url, 'http://x');
      if (pathname.endsWith('/1d')) return { data: { parameters, profiles: [] } };
      if (pathname.endsWith('/2d')) {
        return {
          data: {
            x_param: searchParams.get('x'), y_param: searchParams.get('y'), x: [1], y: [1], z_delta: [[0]], z_chisqr: [[1]],
            min_point: { x: 1, y: 1, chisqr: 1 }, available_parameters: parameters,
          },
        };
      }
      return { data: { has_grid: true, parameters, pairs, specs: {}, groups: [], has_1d_pdf: false, has_2d_pdf: false } };
    });
  });

  it('offers and requests only pairs at the same temperature', async () => {
    render(<GridSearchSection projectUuid="p" analysisUuid="a" stepName="STEP1" />);
    await waitFor(() => expect(surfacesAsked()).toEqual([pairs[0]]));
    const [x, y] = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect([...x.options].map(o => o.text)).toContain('KEX_AB (T->35.0C)');
    expect([...y.options].map(o => o.value)).toEqual(['PB, T->25.0C']);

    fireEvent.change(x, { target: { value: 'KEX_AB, T->35.0C' } });
    await waitFor(() => expect(surfacesAsked().at(-1)).toEqual(pairs[1]));
    expect((screen.getAllByRole('combobox')[1] as HTMLSelectElement).value).toBe('PB, T->35.0C');
  });
});
