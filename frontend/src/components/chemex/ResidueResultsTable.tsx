import React from 'react';
import type { ResultsView } from '../../hooks/useResultsView';
import {
  fieldRates, rateFields, residueAt, type ResidueResult, residueR2, residuesAt, residueShifts, type ResidueSortColumn, residueValue,
} from '../../lib/chemexResults';
import type { ConditionSet } from '../../lib/conditions';
import { fieldLabel, staticFieldOf } from '../../lib/fieldColors';
import { formatUncertainty } from '../../lib/uncertaintyFormatter';
import { type ResidueColumn, ResidueTable, SeriesColors } from '../analysis/ResidueTable';

interface ResidueResultsTableProps {
  selectedResidue: string;
  onSelectResidue: (residue: string) => void;
  fieldColors: Record<string, string>;
  setFieldColors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  view: ResultsView;
  labelOf: (residue: string) => string;
  /** The ones that match the search, in table order. */
  resKeys: string[];
  colorsTitle: string;
  /** Every residue of the step. */
  residues: Record<string, ResidueResult>;
  /** The temperatures or concentrations of the step, each with its own values. */
  conditions: ConditionSet[];
  /** Whether the data give the shifts of the states and the sign of Δω: CEST does, CPMG alone does not. */
  hasShifts: boolean;
}

type ColumnId = Exclude<ResidueSortColumn, 'res'>;
type Column = ResidueColumn<string, ColumnId>;
type ResultColumn = Omit<ResidueColumn<ResidueResult, ColumnId>, 'cellTitle'>;

function redchiColor(residue: ResidueResult): string {
  const redchi = residueValue(residue, 'chi2_red').value ?? 0;
  if (redchi > 2.0) return 'text-red-600 dark:text-red-500 font-bold';
  return redchi > 1.2 ? 'text-amber-800 dark:text-amber-400' : 'text-emerald-800 dark:text-emerald-500';
}

const ppm = (value: number | null | undefined) => value?.toFixed(2) ?? '—';

/** Fitted shifts, fit quality and R₂ of every residue, with search, sorting and the plot colours. */
export const ResidueResultsTable: React.FC<ResidueResultsTableProps> = ({
  selectedResidue, onSelectResidue, fieldColors, setFieldColors, view, labelOf, resKeys,
  colorsTitle, residues, conditions, hasShifts,
}) => {
  const fields = Array.from(new Set(conditions.flatMap(set => rateFields(residuesAt(residues, set))))).sort((a, b) => a - b);
  const colorOfField = (field: number) => Object.entries(fieldColors).find(([label]) => staticFieldOf(label) === field)?.[1];

  /** One line for each set of conditions, or one for all if the value does not depend on them. */
  const perSet = (value: (r: ResidueResult) => string) => (r: ResidueResult) => {
    const lines = conditions.map(set => value(residueAt(r, set)!));
    if (new Set(lines).size === 1) return lines[0];
    return lines.map((line, i) => <div key={conditions[i].label}>{line}</div>);
  };

  const columns: ResultColumn[] = [
    ...(conditions.length > 1
      ? [{
          id: 'conditions' as const,
          label: 'At',
          title: 'The conditions of the values on the same line',
          sortable: false,
          className: () => 'font-sans',
          value: () => conditions.map(set => <div key={set.label}>{set.label}</div>),
        }]
      : []),
    ...(hasShifts
      ? [
          { id: 'csA' as const, label: 'CS_A', title: 'Shift of the ground state A in ppm', headerClassName: 'text-blue-700 dark:text-blue-500', value: perSet(r => ppm(residueShifts(r, null, null).csA)) },
          { id: 'csB' as const, label: 'CS_B', title: 'Shift of the excited state B in ppm', headerClassName: 'text-red-700 dark:text-red-500', value: perSet(r => ppm(residueShifts(r, null, null).csB)) },
        ]
      : []),
    {
      id: 'dw',
      label: hasShifts ? 'Δω (ppm)' : '|Δω| (ppm)',
      title: hasShifts ? 'Chemical shift difference (DW_AB in ppm) with uncertainty' : 'Size of the chemical shift difference (DW_AB in ppm) with uncertainty',
      value: perSet(r => {
        const { value, stderr } = residueValue(r, 'dw_ab');
        return hasShifts
          ? formatUncertainty(value, stderr, { unit: '', forceSign: true }).formatted
          : formatUncertainty(value == null ? value : Math.abs(value), stderr, { unit: '' }).formatted;
      }),
    },
    { id: 'redchi', label: 'Red. χ²', title: 'Reduced χ² fit quality', value: r => ppm(residueValue(r, 'chi2_red').value), className: redchiColor },
    ...(fields.length > 1
      ? fields.map((field): ResultColumn => ({
          id: `r2:${field}`,
          label: (
            <span className="inline-flex items-center gap-1.5">
              {colorOfField(field) && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: colorOfField(field) }} />}
              R₂,₀ {field} MHz
            </span>
          ),
          title: `Transverse relaxation rate without exchange at ${field} MHz (s⁻¹)`,
          value: perSet(r => {
            const rate = fieldRates(r).find(f => f.field === field);
            return formatUncertainty(rate?.value, rate?.stderr, { unit: '' }).formatted;
          }),
        }))
      : [{
          id: 'r2' as const,
          label: 'R₂ (s⁻¹)',
          title: 'Transverse relaxation rate R₂ (s⁻¹)',
          value: perSet(r => {
            const { value, stderr } = residueR2(r);
            return formatUncertainty(value, stderr, { unit: '' }).formatted;
          }),
        }]),
  ];

  return (
    <ResidueTable
      rows={resKeys}
      total={Object.keys(residues).length}
      keyOf={res => res}
      labelOf={labelOf}
      columns={columns.map((c): Column => ({ ...c, value: res => c.value(residues[res]), className: res => c.className?.(residues[res]) ?? '' }))}
      sortColumn={view.sortColumn}
      sortDirection={view.sortDirection}
      onSort={view.toggleSort}
      query={view.searchQuery}
      onQuery={view.setSearchQuery}
      selected={selectedResidue || resKeys[0]}
      onSelect={onSelectResidue}
      rowTitle={res => {
        const chi2 = residueValue(residues[res], 'chi2').value;
        return chi2 != null ? `resoFlow-derived raw χ²*: ${chi2.toFixed(1)} (DOF = Ndata - Nvarys)` : undefined;
      }}
      note={<>{hasShifts ? 'Δω from DW_AB' : 'CPMG alone does not give the sign of Δω'}; Reduced χ² and R₂ with covariance error bars. τ_B = 1/K_BA is resoFlow-derived.</>}
    >
      <SeriesColors
        title={colorsTitle}
        colors={Object.entries(fieldColors).map(([id, color]) => ({ id, label: fieldLabel(id), color }))}
        onChange={(id, color) => setFieldColors({ ...fieldColors, [id]: color })}
        onReset={() => setFieldColors({})}
      />
    </ResidueTable>
  );
};
