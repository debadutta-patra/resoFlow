/**
 * Residue Table - Sortable, filterable table with linked hover/click.
 */

import React, { useMemo, useState } from 'react';
import type { MappedResidue, ViewerSettings } from '../../lib/structureViewer';
import {
  getColorForValue,
  formatRangeBound,
  resolveColorSpec,
  STATUS_LABELS,
  type ResidueStatus,
} from '../../lib/structureViewer';
import { StatusLegend } from './StatusLegend';

interface ResidueTableProps {
  residues: MappedResidue[];
  settings: ViewerSettings;
  highlightedResidue?: MappedResidue | null;
  selectedResidue?: MappedResidue | null;
  onHover?: (residue: MappedResidue | null) => void;
  onClick?: (residue: MappedResidue | null) => void;
  onRowClick?: (residue: MappedResidue) => void;
}

type SortConfig = { key: string; direction: 'asc' | 'desc' } | null;

export const ResidueTable: React.FC<ResidueTableProps> = ({
  residues,
  settings,
  highlightedResidue,
  selectedResidue,
  onHover,
  onClick,
  onRowClick,
}) => {
  const [sortConfig, setSortConfig] = useState<SortConfig>(null);
  const [filter, setFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'per_residue' | 'global_shared' | 'fixed'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ResidueStatus>('all');
  const [showOnlyWithData, setShowOnlyWithData] = useState(false);
  
  // The legend, the bar chart and the 3D view all read this one scale.
  const colorSpec = useMemo(() => resolveColorSpec(residues, settings), [residues, settings]);
  const gradient = useMemo(
    () =>
      'linear-gradient(90deg, ' +
      [0, 0.25, 0.5, 0.75, 1]
        .map(t => getColorForValue(t, colorSpec.palette, colorSpec.diverging))
        .join(', ') +
      ')',
    [colorSpec]
  );
  
  const filteredResidues = useMemo(() => {
    let result = residues;
    
    if (filter) {
      const f = filter.toLowerCase();
      result = result.filter(r => 
        r.nmr_key.toLowerCase().includes(f) ||
        r.struct_res_name.toLowerCase().includes(f) ||
        r.probe.toLowerCase().includes(f)
      );
    }
    
    if (scopeFilter !== 'all') {
      result = result.filter(r => r.scope === scopeFilter);
    }

    if (statusFilter !== 'all') {
      result = result.filter(r => r.status === statusFilter);
    }

    if (showOnlyWithData) {
      result = result.filter(r => r.has_data);
    }
    
    if (sortConfig) {
      result = [...result].sort((a, b) => {
        let aVal: any = a[sortConfig.key as keyof MappedResidue];
        let bVal: any = b[sortConfig.key as keyof MappedResidue];
        
        if (aVal === null) aVal = '';
        if (bVal === null) bVal = '';
        
        if (typeof aVal === 'string' && typeof bVal === 'string') {
          aVal = aVal.toLowerCase();
          bVal = bVal.toLowerCase();
        }
        
        if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    } else {
      // Default sort by structure residue number
      result = [...result].sort((a, b) => a.struct_res_num - b.struct_res_num);
    }
    
    return result;
  }, [residues, filter, scopeFilter, statusFilter, showOnlyWithData, sortConfig]);
  
  const handleSort = (key: string) => {
    setSortConfig(prev => {
      if (prev && prev.key === key) {
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: 'asc' };
    });
  };
  
  const getSortIcon = (key: string) => {
    if (!sortConfig || sortConfig.key !== key) return '\u21C5';
    return sortConfig.direction === 'asc' ? '\u2191' : '\u2193';
  };
  
  const columns = [
    { key: 'nmr_key', label: 'Key', width: '64px' },
    { key: 'struct_res_num', label: 'Pos', width: '52px' },
    { key: 'struct_res_name', label: 'AA', width: '44px' },
    { key: 'chain', label: 'Ch', width: '36px' },
    { key: 'status', label: 'Status', width: '86px' },
    { key: 'scope', label: 'Scope', width: '78px' },
    { key: 'value', label: 'Value', width: '72px' },
    { key: 'error', label: '± Err', width: '66px' },
    { key: 'probe', label: 'Probe', width: '58px' },
  ];
  
  // Render value cell
  function renderValueCell(residue: MappedResidue): React.ReactNode {
    if (residue.status === 'ok' && residue.value !== null) {
      return residue.value.toFixed(3);
    }
    return <span className="text-slate-900 dark:text-slate-200 italic">-</span>;
  }
  
  function renderErrorCell(residue: MappedResidue): React.ReactNode {
    if (residue.status === 'ok' && residue.error !== null) {
      return '\u00B1' + residue.error.toFixed(3);
    }
    return <span className="text-slate-900 dark:text-slate-200 italic">-</span>;
  }
  
  function renderStatusCell(residue: MappedResidue): React.ReactNode {
    const className = [
      'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium',
      residue.status === 'ok' && 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-500',
      residue.status === 'failed' && 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
      residue.status === 'missing' && 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-500',
      residue.status === 'no_data' && 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-200',
    ].join(' ');

    return <span className={className}>{STATUS_LABELS[residue.status]}</span>;
  }
  
  function renderScopeBadge(residue: MappedResidue): React.ReactNode {
    const className = [
      'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium',
      residue.scope === 'per_residue' && 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-500',
      residue.scope === 'global_shared' && 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
      residue.scope === 'fixed' && 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-200',
    ].join(' ');
    
    const label = residue.scope === 'per_residue' ? 'Per-residue' :
      residue.scope === 'global_shared' ? 'Global' : 'Fixed';
    
    return <span className={className}>{label}</span>;
  }
  
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col">
      {/* Filters */}
      <div className="flex-none p-3 border-b border-slate-200 dark:border-slate-700 flex flex-wrap gap-3">
        <div className="flex-1 min-w-[200px]">
          <input
            type="text"
            placeholder="Filter residues..."
            value={filter}
            onChange={e => setFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <select
          value={scopeFilter}
          onChange={e => setScopeFilter(e.target.value as any)}
          className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
        >
          <option value="all">All Scopes</option>
          <option value="per_residue">Per-residue</option>
          <option value="global_shared">Global shared</option>
          <option value="fixed">Fixed</option>
        </select>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as 'all' | ResidueStatus)}
          className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
          aria-label="Filter by residue status"
        >
          <option value="all">All statuses</option>
          <option value="ok">Fitted</option>
          <option value="failed">Fit failed</option>
          <option value="no_data">No data</option>
          <option value="missing">Missing from structure</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showOnlyWithData}
            onChange={e => setShowOnlyWithData(e.target.checked)}
            className="rounded border-slate-300 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
          />
          Only with data
        </label>
        <span className="text-sm text-slate-900 dark:text-slate-200 ml-auto">
          {filteredResidues.length} / {residues.length} residues
        </span>
      </div>
      
      {/* Table: bounded height with its own scroll, inside the scrolling column */}
      <div className="overflow-auto max-h-[45vh] min-h-[8rem]">
        <table className="w-full text-xs tabular-nums">
          <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 z-10">
            <tr>
              {columns.map(col => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                  className="text-left font-semibold whitespace-nowrap"
                  style={{ minWidth: col.width }}
                >
                  <button
                    type="button"
                    onClick={() => handleSort(col.key)}
                    className="flex items-center gap-1 w-full px-2 py-2 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
                  >
                    {col.label}
                    <span aria-hidden="true" className="text-[10px] opacity-50">{getSortIcon(col.key)}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
            {filteredResidues.map((residue, index) => {
              const isHighlighted = highlightedResidue?.nmr_key === residue.nmr_key;
              const isSelected = selectedResidue?.nmr_key === residue.nmr_key;
              
              return (
                <tr
                  key={residue.nmr_key}
                  data-nmr-key={residue.nmr_key}
                  data-selected={isSelected ? 'true' : 'false'}
                  aria-selected={isSelected}
                  onMouseEnter={() => onHover?.(residue)}
                  onMouseLeave={() => onHover?.(null)}
                  onClick={() => {
                    onRowClick?.(residue);
                    onClick?.(residue);
                  }}
                  className={[
                    isSelected && 'bg-blue-50 dark:bg-indigo-900/50 font-semibold',
                    isHighlighted && !isSelected && 'bg-blue-50/50 dark:bg-blue-900/15',
                    !isSelected && index % 2 === 1 && 'bg-slate-50/50 dark:bg-slate-800/40',
                    'cursor-pointer transition-colors whitespace-nowrap',
                  ].filter(Boolean).join(' ')}
                >
                  <td className="px-2 py-1.5 font-mono text-slate-900 dark:text-white">
                    {residue.nmr_key}
                  </td>
                  <td className="px-2 py-1.5 text-slate-900 dark:text-slate-200">
                    {residue.struct_res_num}
                    {residue.struct_ins_code && (
                      <span className="text-xs text-slate-900 dark:text-slate-200 ml-1">{residue.struct_ins_code}</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 font-medium text-slate-900 dark:text-slate-200">
                    {residue.struct_res_name}
                  </td>
                  <td className="px-2 py-1.5 text-slate-900 dark:text-slate-200">
                    {residue.chain}
                  </td>
                  <td className="px-2 py-1.5">
                    {renderStatusCell(residue)}
                  </td>
                  <td className="px-2 py-1.5">
                    {renderScopeBadge(residue)}
                  </td>
                  <td className="px-2 py-1.5 font-mono text-slate-900 dark:text-white">
                    {renderValueCell(residue)}
                  </td>
                  <td className="px-2 py-1.5 font-mono text-slate-900 dark:text-slate-200">
                    {renderErrorCell(residue)}
                  </td>
                  <td className="px-2 py-1.5 text-slate-900 dark:text-slate-200">
                    {residue.probe}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      
      {/* Colour scale */}
      <div className="flex-none p-3 border-t border-slate-200 dark:border-slate-700">
        <div className="flex items-center gap-3 text-xs text-slate-900 dark:text-slate-200 flex-wrap">
          <span>Colour scale:</span>
          <div
            className="w-40 h-4 rounded border border-slate-200 dark:border-slate-700"
            style={{ background: gradient }}
            title={colorSpec.palette}
          />
          <span className="font-mono">
            {colorSpec.palette}
            {colorSpec.diverging ? ' (diverging)' : ''}
          </span>
          <span className="ml-auto font-mono">
            Min: {formatRangeBound(colorSpec.range.min, colorSpec.range.log)} | Max: {formatRangeBound(colorSpec.range.max, colorSpec.range.log)}
          </span>
        </div>
        <StatusLegend className="mt-2" />
      </div>
    </div>
  );
};

export default ResidueTable;