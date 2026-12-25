/** Names the peaks a fit lost and leads to each of them. */
import React, { useState } from 'react';
import type { FitPeak, lostPeaks } from '../../lib/peakFitResults';

const SHOWN = 12;

interface Props {
  lost: ReturnType<typeof lostPeaks>;
  onSelect: (peak: FitPeak, plane: number) => void;
  className: string;
}

const LostPeaksNote: React.FC<Props> = ({ lost, onSelect, className }) => {
  const [showAll, setShowAll] = useState(false);
  const hidden = showAll ? 0 : Math.max(0, lost.length - SHOWN);
  const button = 'font-semibold underline decoration-dotted underline-offset-2 hover:no-underline';
  return (
    <div role="alert" className={className}>
      <p>
        <strong>
          The fit lost {lost.length === 1 ? 'one peak' : `${lost.length} peaks`}.
        </strong>{' '}
        The fitted line moved away from the peak, or became too narrow or too wide to be one. Do not use the height and
        amplitude of a lost peak; analyses that use this fit still read them. Fit again with another lineshape or
        algorithm, or clear <strong>Fit</strong> for the residue in <strong>Loaded Peaks</strong> and fit again.
      </p>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
        {lost.slice(0, lost.length - hidden).map(({ peak, plane, planeCount }) => (
          <span key={peak.id}>
            <button type="button" className={button} title={`Show plane ${plane}`} onClick={() => onSelect(peak, plane)}>
              {peak.assignment}
            </button>{' '}
            {planeCount === peak.planes.size ? '' : `(${planeCount} of ${peak.planes.size} planes)`}
          </span>
        ))}
        {hidden > 0 && (
          <button type="button" className={button} onClick={() => setShowAll(true)}>
            and {hidden} more
          </button>
        )}
      </p>
    </div>
  );
};

export default LostPeaksNote;
