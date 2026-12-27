import type { ReactNode } from 'react';
import { ArrowUpDown, Eye, EyeOff, RotateCcw, Search } from 'lucide-react';
import SortableHeader from '../SortableHeader';
import { KeepGreek } from './KeepGreek';

export type SortDirection = 'asc' | 'desc';

export interface ResidueColumn<Row, Id extends string> {
  id: Id;
  label: ReactNode;
  title?: string;
  value: (row: Row) => ReactNode;
  className?: (row: Row) => string;
  /** Tooltip of the cell. */
  cellTitle?: (row: Row) => string | undefined;
  headerClassName?: string;
  /** False for a column with nothing to sort by. */
  sortable?: boolean;
}

interface Inclusion<Row> {
  label: string;
  isIncluded: (row: Row) => boolean;
  /** Why a row is left out for another reason than its switch, which then does nothing. */
  lockedBy?: (row: Row) => string | null;
  onToggle: (row: Row) => void;
}

/** What the rows are called, for tables of something else than residues. */
interface RowNames {
  many: string;
  one: string;
  search: string;
  noMatch?: string;
}

const RESIDUES: RowNames = { many: 'Residues', one: 'Res', search: 'Filter residues (e.g. 13N)...' };

interface ResidueTableProps<Row, Id extends string> {
  names?: RowNames;
  /** The rows that match the search, in table order. */
  rows: Row[];
  /** Number of rows without the search. */
  total: number;
  keyOf: (row: Row) => string;
  labelOf: (row: Row) => ReactNode;
  columns: ResidueColumn<Row, Id>[];
  /** Further columns, reached by scrolling sideways. */
  moreColumns?: ResidueColumn<Row, Id>[];
  sortColumn: Id | 'res';
  sortDirection: SortDirection;
  onSort: (column: Id | 'res') => void;
  query: string;
  onQuery: (query: string) => void;
  selected: string;
  onSelect: (key: string) => void;
  rowTitle?: (row: Row) => string | undefined;
  /** Lets residues be left out, with an eye in every row. */
  inclusion?: Inclusion<Row>;
  /** On wide screens, as tall as the card beside it instead of a fixed number of rows. */
  fillsColumn?: boolean;
  note: ReactNode;
  /** Below the note, at the foot of the card. */
  children?: ReactNode;
}

/** The residue table on the left of every results tab: search, sorting, one row per residue. */
export function ResidueTable<Row, Id extends string>({
  names = RESIDUES, rows, total, keyOf, labelOf, columns, moreColumns = [], sortColumn, sortDirection, onSort,
  query, onQuery, selected, onSelect, rowTitle, inclusion, fillsColumn = false, note, children,
}: ResidueTableProps<Row, Id>) {
  const header = (id: Id | 'res', label: ReactNode, title: string | undefined, className: string) => (
    <SortableHeader
      key={id}
      sorted={sortColumn === id && sortDirection}
      onSort={() => onSort(id)}
      title={title}
      className={`gap-1 py-2 hover:bg-slate-200 dark:hover:bg-slate-700 ${className}`}
    >
      <span className="whitespace-nowrap">{typeof label === 'string' ? <KeepGreek>{label}</KeepGreek> : label}</span>
      {sortColumn === id && <ArrowUpDown className="w-2.5 h-2.5" />}
    </SortableHeader>
  );
  const columnHeader = (c: ResidueColumn<Row, Id>) =>
    c.sortable === false
      ? <th key={c.id} scope="col" title={c.title} className="px-2 py-2">{c.label}</th>
      : header(c.id, c.label, c.title, `px-2 ${c.headerClassName ?? ''}`);
  const cell = (c: ResidueColumn<Row, Id>, row: Row) => (
    <td key={c.id} title={c.cellTitle?.(row)} className={`px-2 py-2 ${c.className?.(row) ?? ''}`}>{c.value(row)}</td>
  );

  return (
    <div className={`lg:col-span-5 min-w-0 border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden flex flex-col shadow-sm ${fillsColumn ? 'lg:h-0 lg:min-h-full' : ''}`}>
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center gap-3">
        <h5 className="text-xs font-bold text-slate-900 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap">
          <span>{names.many}</span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-slate-200">
            {rows.length} / {total}
          </span>
        </h5>
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-900 dark:text-slate-200" />
          <input
            type="text"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={names.search}
            aria-label={`Filter ${names.many.toLowerCase()}`}
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
      </div>

      <div className={`overflow-auto max-h-[492px] ${fillsColumn ? 'lg:max-h-none lg:flex-1 lg:min-h-0' : ''}`}>
        <table className="w-full text-left text-xs border-collapse">
          <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider border-b border-slate-200 dark:border-slate-700 z-10">
            <tr>
              {header('res', names.one, undefined, 'px-3')}
              {columns.map(columnHeader)}
              {inclusion && <th scope="col" className="px-3 py-2 text-right whitespace-nowrap">{inclusion.label}</th>}
              {moreColumns.map(columnHeader)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums whitespace-nowrap">
            {rows.map(row => {
              const key = keyOf(row);
              const locked = inclusion?.lockedBy?.(row) ?? null;
              const included = !inclusion || (inclusion.isIncluded(row) && !locked);
              return (
                <tr
                  key={key}
                  data-row={key}
                  onClick={() => onSelect(key)}
                  title={rowTitle?.(row)}
                  className={`cursor-pointer transition-colors ${
                    selected === key
                      ? 'bg-blue-50 dark:bg-indigo-900/50 text-slate-900 dark:text-white font-semibold border-l-2 border-l-blue-600 dark:border-l-indigo-400'
                      : 'hover:bg-blue-50/60 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-200'
                  } ${included ? '' : '[&>td:not([data-switch])]:opacity-50'}`}
                >
                  <td className="px-3 py-2 font-sans font-semibold">{labelOf(row)}</td>
                  {columns.map(c => cell(c, row))}
                  {inclusion && (
                    <td data-switch className="px-3 text-right">
                      <button
                        type="button"
                        disabled={!!locked}
                        onClick={e => { e.stopPropagation(); inclusion.onToggle(row); }}
                        aria-label={`${included ? 'Exclude' : 'Include'} ${key}`}
                        title={locked ?? (included ? 'Leave this residue out' : 'Left out: click to include it')}
                        className="p-1 -my-1 align-middle rounded text-slate-700 dark:text-slate-300 enabled:hover:text-slate-900 dark:enabled:hover:text-white disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        {included ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                    </td>
                  )}
                  {moreColumns.map(c => cell(c, row))}
                </tr>
              );
            })}
            {rows.length === 0 && names.noMatch && (
              <tr>
                <td colSpan={1 + columns.length + (inclusion ? 1 : 0) + moreColumns.length} className="px-3 py-8 text-center font-sans text-slate-900 dark:text-slate-200">
                  {names.noMatch}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="p-2.5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-[10px] text-slate-900 dark:text-slate-200 italic">
        {note}
      </div>
      {children}
    </div>
  );
}

interface SeriesColorsProps {
  title: string;
  colors: Array<{ id: string; label: string; color: string }>;
  onChange: (id: string, color: string) => void;
  onReset: () => void;
}

/** The colours of the plots, at the foot of the residue table. */
export const SeriesColors = ({ title, colors, onChange, onReset }: SeriesColorsProps) => (
  <div className="mt-auto p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
    <h5 className="text-[10px] font-bold text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-2 flex items-center justify-between">
      <span>{title}</span>
      <button type="button" onClick={onReset} aria-label="Default colors" title="Default colors" className="text-slate-900 dark:text-slate-200 hover:text-slate-600">
        <RotateCcw className="w-3 h-3 hover:rotate-180 transition-transform" />
      </button>
    </h5>
    <div className="flex flex-wrap gap-2">
      {colors.map(({ id, label, color }) => (
        <label key={id} className="flex items-center gap-1.5 px-2 py-1 bg-white dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer">
          <input
            type="color"
            value={color}
            onChange={(e) => onChange(id, e.target.value)}
            className="w-3.5 h-3.5 rounded cursor-pointer border-none bg-transparent p-0"
          />
          <span className="text-[9px] font-bold text-slate-900 dark:text-slate-200 font-mono">{label}</span>
        </label>
      ))}
    </div>
  </div>
);
