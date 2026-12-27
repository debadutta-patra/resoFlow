/** Class strings shared by the CEST, CPMG and combined exchange pages. */

export const inputCls = 'w-full text-sm px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-900 dark:text-slate-200';
export const labelCls = 'block text-xs font-semibold text-slate-900 dark:text-slate-200 mb-1 uppercase tracking-wider';
export const sectionCls = 'bg-slate-50 dark:bg-slate-800/50 p-5 rounded-xl border border-slate-200 dark:border-slate-700';
export const btnPrimary = 'px-4 py-2 bg-blue-600 hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-all shadow-sm disabled:opacity-50';
export const btnSecondary = 'px-4 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-900 dark:text-slate-200 text-sm font-medium rounded-lg transition-all';
export const btnOutlined = 'px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-200 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 transition-all';

export const RUN_STATUS_COLORS: Record<string, string> = {
  NOT_STARTED: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
  PENDING: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800',
  RUNNING: 'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-500 dark:border-blue-800',
  CANCELLING: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/40 dark:text-amber-400 dark:border-amber-700',
  CANCELLED: 'bg-slate-100 text-slate-900 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
  COMPLETED: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-500 dark:border-emerald-800',
  COMPLETED_WITH_ERRORS: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800',
  FAILED: 'bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-500 dark:border-red-800',
};

export function formatRunStatus(status?: string | null): string {
  switch ((status || '').toUpperCase()) {
    case 'NOT_STARTED':
      return 'NOT STARTED';
    case 'PENDING':
      return 'QUEUED';
    case 'COMPLETED_WITH_ERRORS':
      return 'COMPLETED (WARNINGS)';
    default:
      return (status || 'NOT STARTED').toUpperCase();
  }
}
