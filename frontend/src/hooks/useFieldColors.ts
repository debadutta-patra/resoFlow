import { useMemo, useState } from 'react';
import type { ResidueResult } from '../lib/chemexResults';
import { experimentLabel } from '../lib/exchangeResults';
import { fieldColorsFor } from '../lib/fieldColors';

/** Colour of every measured series in the results. Setting `{}` goes back to the default colours. */
export function useFieldColors(residues: Record<string, ResidueResult> | undefined) {
  const [chosen, setFieldColors] = useState<Record<string, string>>({});
  const labels = useMemo(
    () => Array.from(new Set(Object.values(residues ?? {}).flatMap(r => (r.experiments ?? []).map(experimentLabel)))),
    [residues],
  );
  const fieldColors = useMemo(() => fieldColorsFor(labels, chosen), [labels, chosen]);
  return { fieldColors, setFieldColors };
}
