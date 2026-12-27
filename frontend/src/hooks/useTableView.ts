import { useState } from 'react';

/** Search and sorting of a residue table. Held by the page, so they survive a switch to another step. */
export function useTableView<Column extends string>(first: Column, largestFirst: Column[] = []) {
  const [sortColumn, setSortColumn] = useState<Column>(first);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [query, setQuery] = useState('');

  /** Sort by a column, or turn its order round. */
  const toggleSort = (column: Column) => {
    if (sortColumn === column) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(column);
      setSortDirection(largestFirst.includes(column) ? 'desc' : 'asc');
    }
  };

  return { sortColumn, sortDirection, toggleSort, query, setQuery };
}

export type TableView<Column extends string> = ReturnType<typeof useTableView<Column>>;
