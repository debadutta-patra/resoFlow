import { KeepGreek } from './KeepGreek';

/** Heading of a panel below the results table, with a coloured bar. */
export const SectionTitle = ({ accent, children }: { accent: string; children: string }) => (
  <h4 className="text-[10px] font-black text-slate-900 dark:text-slate-200 uppercase tracking-widest mb-4 flex items-center gap-2">
    <span className={`w-1.5 h-4 rounded-full ${accent}`} /> <span><KeepGreek>{children}</KeepGreek></span>
  </h4>
);
