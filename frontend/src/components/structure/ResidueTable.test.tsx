// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ResidueTable } from './ResidueTable';
import { DEFAULT_VIEWER_SETTINGS, type MappedResidue } from '../../lib/structureViewer';

const residue = (num: number, value: number) =>
  ({ nmr_key: `G${num}N`, struct_res_num: num, struct_res_name: 'GLY', chain: 'A', probe: 'N', status: 'ok', scope: 'per_residue', value, error: 0.1, has_data: true }) as unknown as MappedResidue;

afterEach(cleanup);

it('sorts from the header buttons and says which way', () => {
  render(<ResidueTable residues={[residue(1, 5), residue(2, 1), residue(3, 3)]} settings={DEFAULT_VIEWER_SETTINGS} />);
  const order = () => Array.from(document.querySelectorAll('tbody tr')).map(r => r.textContent?.match(/G\dN/)?.[0]);
  const header = () => screen.getByRole('columnheader', { name: 'Value' });
  expect(header().getAttribute('aria-sort')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Value' }));
  expect(order()).toEqual(['G2N', 'G3N', 'G1N']);
  expect(header().getAttribute('aria-sort')).toBe('ascending');
  fireEvent.click(screen.getByRole('button', { name: 'Value' }));
  expect(order()).toEqual(['G1N', 'G3N', 'G2N']);
  expect(header().getAttribute('aria-sort')).toBe('descending');
});
