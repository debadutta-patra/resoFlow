import { useState } from 'react';
import type { PeakSortKey } from '../lib/peakFitResults';
import { useTableView } from './useTableView';

/** The peak table calls the column of the name "res", like every residue table. */
export type PeakColumn = Exclude<PeakSortKey, 'assignment'> | 'res';

const VALUE_COLUMNS: PeakColumn[] = ['height', 'amp', 'residual', 'largest', 'q', 'center_x_ppm', 'center_y_ppm', 'fwhm_x_hz', 'fwhm_y_hz'];

/** What the results show: the plane, the peak, and the search and order of the table. */
export function useFitResultsView() {
  const [plane, setPlane] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const table = useTableView<PeakColumn>('res', VALUE_COLUMNS);
  return { plane, setPlane, selectedId, setSelectedId, table };
}

export type FitResultsView = ReturnType<typeof useFitResultsView>;
