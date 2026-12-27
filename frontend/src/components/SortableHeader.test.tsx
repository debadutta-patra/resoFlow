// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import SortableHeader from './SortableHeader';

it('is a column header with a button, and says how the table is sorted', () => {
  const onSort = vi.fn();
  const table = (sorted: 'asc' | 'desc' | false) => (
    <table><thead><tr><SortableHeader sorted={sorted} onSort={onSort}>Residue</SortableHeader></tr></thead></table>
  );
  const { rerender } = render(table(false));
  const header = screen.getByRole('columnheader', { name: 'Residue' });
  expect(header.getAttribute('aria-sort')).toBeNull();
  screen.getByRole('button', { name: 'Residue' }).click();
  expect(onSort).toHaveBeenCalledTimes(1);
  rerender(table('asc'));
  expect(header.getAttribute('aria-sort')).toBe('ascending');
  rerender(table('desc'));
  expect(header.getAttribute('aria-sort')).toBe('descending');
});
