import { useState } from 'react';
import type { ResidueSortColumn } from '../lib/chemexResults';

/** How the results tab is shown. Held by the page, so it survives a switch to another tab. */
export function useResultsView() {
  const [sortColumn, setSortColumn] = useState<ResidueSortColumn>('res');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'single' | 'grid'>('single');
  const [showStepStats, setShowStepStats] = useState(false);
  const [showProvenance, setShowProvenance] = useState(false);

  /** Sort by a column, or turn its order round; the worst fits and largest shifts come first. */
  const toggleSort = (column: ResidueSortColumn) => {
    if (sortColumn === column) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(column);
      setSortDirection(column === 'dw' || column === 'redchi' ? 'desc' : 'asc');
    }
  };

  return {
    sortColumn, sortDirection, toggleSort, searchQuery, setSearchQuery, viewMode, setViewMode,
    showStepStats, setShowStepStats, showProvenance, setShowProvenance,
  };
}

export type ResultsView = ReturnType<typeof useResultsView>;
