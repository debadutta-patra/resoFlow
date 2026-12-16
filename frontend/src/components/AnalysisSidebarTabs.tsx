import type { ReactNode } from 'react';

export interface AnalysisSidebarTab<TKey extends string> {
  id: TKey;
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  badge?: {
    count: number;
    className: string;
  };
}

interface AnalysisSidebarTabsProps<TKey extends string> {
  activeTab: TKey;
  collapsed: boolean;
  tabs: AnalysisSidebarTab<TKey>[];
  onSelect: (tab: TKey) => void;
}

export function AnalysisSidebarTabs<TKey extends string>({
  activeTab,
  collapsed,
  tabs,
  onSelect,
}: AnalysisSidebarTabsProps<TKey>) {
  return (
    <>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={tab.onClick ?? (() => onSelect(tab.id))}
          className={`flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 whitespace-nowrap w-auto md:w-full ${
            collapsed ? 'md:justify-center' : 'md:justify-start'
          } ${
            activeTab === tab.id
              ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-500 font-semibold text-base scale-[1.03] shadow-sm border border-blue-100/50 dark:border-blue-900/50'
              : 'text-sm text-slate-900 hover:text-slate-900 hover:bg-slate-50 dark:text-slate-200 dark:hover:text-white dark:hover:bg-slate-800/50'
          }`}
          title={tab.label}
        >
          {tab.icon}
          <span className={collapsed ? 'md:hidden' : 'md:inline'}>{tab.label}</span>
          {tab.badge && tab.badge.count > 0 && !collapsed && (
            <span className={tab.badge.className}>{tab.badge.count}</span>
          )}
        </button>
      ))}
    </>
  );
}
