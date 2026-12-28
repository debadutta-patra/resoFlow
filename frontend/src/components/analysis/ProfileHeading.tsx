import type { ReactNode } from 'react';

interface ProfileHeadingProps {
  title: string;
  caption: string;
  /** Fitted values of the residue, as chips. */
  children?: ReactNode;
}

/** Name of the residue above its profile, with its fitted values. */
export const ProfileHeading = ({ title, caption, children }: ProfileHeadingProps) => (
  <div className="flex items-center justify-between flex-wrap gap-2">
    <div>
      <h4 className="text-lg font-bold text-slate-900 dark:text-white leading-none mb-1">{title || 'Select a Residue'}</h4>
      <p className="text-[10px] font-medium text-slate-900 dark:text-slate-200 italic">{caption}</p>
    </div>
    <div className="flex items-center gap-2 text-xs font-mono flex-wrap">{children}</div>
  </div>
);

const chip = 'px-2 py-0.5 rounded border font-semibold flex items-center gap-1';

/** Shifts of the two states and their difference, for each set of conditions on a line of its own. */
export const ShiftChips = ({ shifts }: { shifts: Array<ShiftChipsProps & { conditions: string }> }) =>
  shifts.length === 1
    ? <ShiftChipsAt {...shifts[0]} />
    : (
      <div className="space-y-1">
        {shifts.map(set => (
          <div key={set.conditions} className="flex items-center gap-2 flex-wrap">
            <span className="font-sans font-semibold text-slate-900 dark:text-slate-200">{set.conditions}</span>
            <ShiftChipsAt {...set} />
          </div>
        ))}
      </div>
    );

interface ShiftChipsProps {
  csA?: number | null;
  csB?: number | null;
  dw?: number | null;
}

const ShiftChipsAt = ({ csA, csB, dw }: ShiftChipsProps) => (
  <>
    {csA != null && (
      <span className={`${chip} bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-500 border-blue-200 dark:border-blue-800`}>
        <span className="w-2 h-0.5 bg-blue-600 inline-block" />
        CS_A: {csA.toFixed(2)} ppm
      </span>
    )}
    {csB != null && (
      <span className={`${chip} bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-500 border-red-200 dark:border-red-800`}>
        <span className="w-2 h-0.5 border-t-2 border-dashed border-red-600 inline-block" />
        CS_B: {csB.toFixed(2)} ppm
      </span>
    )}
    {dw != null && <DwChip>Δω: {dw > 0 ? '+' : ''}{dw.toFixed(2)} ppm</DwChip>}
  </>
);

export const DwChip = ({ children }: { children: ReactNode }) => (
  <span className={`${chip} bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800`}>
    <span>{children}</span>
  </span>
);

/** Any other value of the residue. */
export const ValueChip = ({ children, title }: { children: ReactNode; title?: string }) => (
  <span title={title} className={`${chip} text-slate-900 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700`}>
    <span>{children}</span>
  </span>
);

/** A value of one measured series, marked with the colour of the series. */
export const SeriesChip = ({ color, children }: { color: string; children: ReactNode }) => (
  <span className={`${chip} text-slate-900 dark:text-slate-200`} style={{ borderColor: color, backgroundColor: `${color}1f` }}>
    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
    <span>{children}</span>
  </span>
);
