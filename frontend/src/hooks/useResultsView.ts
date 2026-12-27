import { useState } from 'react';
import type { ResidueSortColumn } from '../lib/chemexResults';
import { useTableView } from './useTableView';

/** How the results tab is shown. Held by the page, so it survives a switch to another tab. */
export function useResultsView() {
  const { sortColumn, sortDirection, toggleSort, query, setQuery } = useTableView<ResidueSortColumn>('res', ['dw', 'redchi']);
  const [viewMode, setViewMode] = useState<'single' | 'grid'>('single');
  const [showStepStats, setShowStepStats] = useState(false);
  const [showProvenance, setShowProvenance] = useState(false);

  return {
    sortColumn, sortDirection, toggleSort, searchQuery: query, setSearchQuery: setQuery, viewMode, setViewMode,
    showStepStats, setShowStepStats, showProvenance, setShowProvenance,
  };
}

export type ResultsView = ReturnType<typeof useResultsView>;
