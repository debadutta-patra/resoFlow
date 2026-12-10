/**
 * Structure 3D Viewer - Placeholder for Mol* integration.
 * Mol* library requires separate build step; view displays placeholder.
 */

import React, { useState } from 'react';

interface Structure3DProps {
  structureFileUrl: string;
  mappedResidues: any[];
  settings: any;
  onResidueHover?: (residue: any | null) => void;
  onResidueClick?: (residue: any | null) => void;
  highlightedResidue?: any | null;
  selectedResidue?: any | null;
}

export const Structure3D: React.FC<Structure3DProps> = ({
  structureFileUrl,
  mappedResidues,
  settings,
  onResidueHover,
  onResidueClick,
  highlightedResidue,
  selectedResidue,
}) => {
  return (
    <div
      ref={null}
      style={{ width: '100%', height: '100%', minHeight: 500 }}
      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center p-4"
    >
      <div className="text-center">
        <div className="w-16 h-16 mx-auto mb-4 text-slate-300">
          <svg className="w-full h-full" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 4v5h.582m15.356 2L8.464 5.5A23.2 23.2 0 0111.5 4c5.056 0 9.764 1.947 13.324 4.934z" />
          </svg>
        </div>
        <h3 className="text-lg font-medium text-slate-900 dark:text-white mb-2">3D Structure Viewer</h3>
        <p className="text-sm text-slate-500 max-w-xs mx-auto">
          3D molecular visualization requires the Mol* library to be installed.
        </p>
        <p className="text-xs text-slate-400 mt-2">
          Install with: <code className="bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded">npm install molstar</code>
        </p>
        <p className="text-xs text-slate-500 mt-2">
          The residue mapping table and bar chart below are fully functional.
        </p>
      </div>
    </div>
  );
};

export default Structure3D;