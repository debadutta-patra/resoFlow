import type { ReactNode } from 'react';
import { KeepGreek } from './KeepGreek';

interface StatCardProps {
  label: string;
  children: ReactNode;
  /** Small text after the value. */
  detail?: string;
  /** Marks a value that resoFlow worked out from fitted ones, and says how. */
  derived?: string;
}

/** One number of a summary row. */
export const StatCard = ({ label, children, detail, derived }: StatCardProps) => (
  <div className={`flex-auto bg-white dark:bg-slate-900/80 px-3 py-2 rounded-xl border ${derived ? 'border-indigo-200 dark:border-indigo-800/70' : 'border-slate-200 dark:border-slate-700/80'}`}>
    <div className="flex items-center justify-between gap-1 mb-0.5 whitespace-nowrap">
      <div className={`text-[10px] font-bold uppercase tracking-wider ${derived ? 'text-indigo-700 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-400'}`}>
        <KeepGreek>{label}</KeepGreek>
      </div>
      {derived && (
        <span
          className="text-[9px] px-1.5 rounded bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-400 font-bold border border-indigo-200 dark:border-indigo-800 cursor-help"
          title={derived}
        >
          derived*
        </span>
      )}
    </div>
    <div className={`text-sm font-bold font-mono whitespace-nowrap ${derived ? 'text-indigo-800 dark:text-indigo-300' : 'text-slate-900 dark:text-white'}`}>
      {children}
      {detail && <span className="ml-1.5 text-[10px] font-normal text-slate-500 dark:text-slate-400 font-sans">{detail}</span>}
    </div>
  </div>
);

/** A row of `StatCard`s; on one line where the screen allows it. */
export const StatRow = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap xl:flex-nowrap gap-2 tabular-nums">{children}</div>
);
