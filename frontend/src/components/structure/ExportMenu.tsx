/**
 * Export Menu - PyMOL, ChimeraX, CSV, PNG and "Copy script".
 *
 * Everything is generated from the ViewSpec, so an export reproduces exactly
 * the view that is on screen.
 */

import React, { useState } from 'react';
import { copyText } from '../../lib/clipboard';
import type { ViewSpec } from '../../lib/viewSpec';
import {
  downloadBlob,
  exportBfactor,
  exportBundle,
  exportCSV,
  exportChimeraX,
  exportPNG,
  exportPyMOL,
  fetchPyMOLScript,
} from '../../lib/structureExport';

interface ExportMenuProps {
  viewSpec: ViewSpec;
  projectUuid: string;
  /** Live Mol* handle for a client-side PNG snapshot, if the viewer is mounted. */
  pngExporter?: React.RefObject<{
    exportPNG: (options?: {
      scale?: number;
      transparent?: boolean;
      includeLegend?: boolean;
    }) => Promise<Blob | null>;
  } | null>;
  onExportStart?: () => void;
  onExportComplete?: () => void;
}

export const ExportMenu: React.FC<ExportMenuProps> = ({
  viewSpec,
  projectUuid,
  pngExporter,
  onExportStart,
  onExportComplete,
}) => {
  const [isExporting, setIsExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pngScale, setPngScale] = useState(2);
  const [pngTransparent, setPngTransparent] = useState(false);

  const hasSelection = Boolean(
    viewSpec.metric.analysis_uuid && viewSpec.metric.step && viewSpec.metric.name
  );

  const handleExport = async (
    type: 'pymol' | 'chimerax' | 'csv' | 'png' | 'bundle' | 'bfactor'
  ) => {
    if (!hasSelection) {
      setError('Please select an analysis, step, and metric first');
      return;
    }

    setIsExporting(type);
    setError(null);
    onExportStart?.();

    try {
      switch (type) {
        case 'pymol':
          await exportPyMOL(projectUuid, viewSpec);
          break;
        case 'chimerax':
          await exportChimeraX(projectUuid, viewSpec);
          break;
        case 'csv':
          await exportCSV(projectUuid, viewSpec);
          break;
        case 'bundle':
          await exportBundle(projectUuid, viewSpec);
          break;
        case 'bfactor':
          await exportBfactor(projectUuid, viewSpec);
          break;
        case 'png': {
          // Preferred: snapshot the live Mol* canvas in the browser.
          const handle = pngExporter?.current;
          const blob = handle
            ? await handle.exportPNG({ scale: pngScale, transparent: pngTransparent })
            : null;
          if (blob) {
            const analysis = viewSpec.metric.analysis_uuid?.slice(0, 8) ?? 'analysis';
            const step = viewSpec.metric.step ?? 'step';
            const metric = viewSpec.metric.name ?? 'metric';
            downloadBlob(blob, `resoflow_${analysis}_${step}_${metric}.png`);
            break;
          }
          // Fallback: server-side render (not implemented yet -> 501).
          await exportPNG(projectUuid, viewSpec);
          break;
        }
      }
      onExportComplete?.();
    } catch (err: any) {
      setError(err.message || 'Failed to export ' + type.toUpperCase());
      console.error('Export ' + type + ' failed:', err);
    } finally {
      setIsExporting(null);
    }
  };

  const handleCopyScript = async () => {
    if (!hasSelection) {
      setError('Please select an analysis, step, and metric first');
      return;
    }
    setError(null);
    try {
      const script = await fetchPyMOLScript(projectUuid, viewSpec);
      if (!(await copyText(script))) throw new Error('The browser did not allow copying the script');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err: any) {
      setError(err.message || 'Could not copy the script');
      console.error('Copy script failed:', err);
    }
  };

  interface ExportOption {
    id: string;
    label: string;
    description: string;
    icon: React.ReactElement;
    disabled?: boolean;
  }

  const exports: ExportOption[] = [
    {
      id: 'bundle',
      label: 'Everything (.zip)',
      description: 'Structure, both scripts, CSV, legend and README',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
        </svg>
      ),
    },
    {
      id: 'pymol',
      label: 'PyMOL Script (.pml)',
      description: 'Putty with B-factor colouring',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 16l4-16M6 16l-4-8 4-8" />
        </svg>
      ),
    },
    {
      id: 'chimerax',
      label: 'ChimeraX (.defattr + .cxc)',
      description: 'Worm putty with attribute file (ZIP)',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
        </svg>
      ),
    },
    {
      id: 'bfactor',
      label: 'Structure with values',
      description: 'B-factor coloured CIF/PDB, opens anywhere',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
        </svg>
      ),
    },
    {
      id: 'csv',
      label: 'CSV Mapping Table',
      description: 'Residue mapping with values and errors',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
    },
    {
      id: 'png',
      label: 'PNG Snapshot',
      description: 'Snapshot of the current 3D view',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      ),
    },
  ];

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Export</h3>
        <button
          onClick={handleCopyScript}
          className="text-xs text-indigo-800 dark:text-indigo-500 hover:underline"
        >
          {copied ? 'Copied' : 'Copy script'}
        </button>
      </div>

      {error && (
        <div className="p-3 text-sm text-red-600 dark:text-red-500 bg-red-50 dark:bg-red-900/30 rounded-lg">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {exports.map(exp => (
          <button
            key={exp.id}
            onClick={() =>
              handleExport(
                exp.id as 'pymol' | 'chimerax' | 'csv' | 'png' | 'bundle' | 'bfactor'
              )
            }
            disabled={isExporting !== null || exp.disabled}
            className={[
              'p-3 text-left rounded-lg border transition-all',
              'hover:bg-slate-50 dark:hover:bg-slate-800',
              isExporting === exp.id && 'bg-indigo-50 dark:bg-indigo-900/30 border-indigo-300',
              exp.disabled && 'opacity-50 cursor-not-allowed',
            ].join(' ')}
          >
            <div className="flex items-center gap-3">
              <div className="p-2 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-500 rounded-lg">
                {exp.icon}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                  {exp.label}
                </p>
                <p className="text-xs text-slate-900 dark:text-slate-200 truncate">
                  {exp.description}
                </p>
              </div>
              {isExporting === exp.id && (
                <svg className="animate-spin h-5 w-5 text-indigo-800 dark:text-indigo-500" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
              )}
            </div>
          </button>
        ))}
      </div>

      {/* Image options for the PNG export */}
      <div className="flex items-center gap-3 text-xs text-slate-900 dark:text-slate-200">
        <label htmlFor="png-scale" className="shrink-0">PNG size</label>
        <select
          id="png-scale"
          value={pngScale}
          onChange={e => setPngScale(Number(e.target.value))}
          className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded"
        >
          <option value={1}>1×</option>
          <option value={2}>2×</option>
          <option value={4}>4×</option>
        </select>
        <label className="flex items-center gap-1 cursor-pointer">
          <input
            type="checkbox"
            checked={pngTransparent}
            onChange={e => setPngTransparent(e.target.checked)}
            className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
          />
          Transparent
        </label>
      </div>

      <div className="pt-3 border-t border-slate-200 dark:border-slate-700">
        <p className="text-xs text-slate-900 dark:text-slate-200">
          Exports reproduce the saved view: scale ({viewSpec.color.scale}), range (
          {viewSpec.color.range.mode}), palette ({viewSpec.color.palette}
          {viewSpec.color.reverse ? ', reversed' : ''}), no-data style (
          {viewSpec.color.no_data_style}), {viewSpec.representation.base} representation.
        </p>
      </div>
    </div>
  );
};

export default ExportMenu;
