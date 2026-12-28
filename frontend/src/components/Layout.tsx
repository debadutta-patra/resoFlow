import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Clock,
  Folder,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  FidProcessingIcon,
  FitResultsIcon,
  NmrSpectraIcon,
  ProteinStructureIcon,
  ResoFlowLogo,
} from './icons';
import { useAuth } from '../context/AuthContext';
import { useUserRuns } from '../context/RunsContext';
import api from '../services/api';
import { ThemeToggle } from './ThemeToggle';
import HelpLink from './HelpLink';
import ChangePasswordModal from './ChangePasswordModal';
import { RunsPanel } from './dashboard/RunsPanel';
import ModalDialog from './ModalDialog';

interface LayoutProps {
  children: React.ReactNode;
}

interface ProjectNavContext {
  project_uuid: string;
  name: string;
  spectra?: Array<{ spectrum_uuid: string; name: string; is_fitted?: boolean }>;
  analyses?: Array<{ analysis_uuid: string; name: string; status: string; analysis_type?: string }>;
}

const isWorkbenchRoute = (pathname: string): boolean =>
  pathname.includes('/spectra/') ||
  pathname.includes('/analysis/') ||
  pathname.includes('/structure') ||
  /\/processing\/[^/]+/.test(pathname);

const Layout: React.FC<LayoutProps> = ({ children }) => {
  const { user, logout } = useAuth();
  const { activeCount, queuedCount, isPanelOpen, setIsPanelOpen, togglePanel } = useUserRuns();
  const location = useLocation();
  const navigate = useNavigate();

  const workbench = isWorkbenchRoute(location.pathname);
  const [manualCollapsed, setManualCollapsed] = useState<boolean | null>(null);
  const collapsed = manualCollapsed !== null ? manualCollapsed : workbench;

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  const [project, setProject] = useState<ProjectNavContext | null>(null);

  const flyoutRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  const projectMatch = location.pathname.match(/\/projects\/([a-zA-Z0-9-]+)/);
  const projectUuid = projectMatch ? projectMatch[1] : null;

  useEffect(() => {
    setManualCollapsed(null);
    setMobileMenuOpen(false);
  }, [workbench]);

  // Wider than the menu is for (`md`), for instance after turning a tablet: the sidebar takes over.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const wide = window.matchMedia('(min-width: 768px)');
    const close = () => setMobileMenuOpen(false);
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!projectUuid) {
      setProject(null);
      return;
    }
    let cancelled = false;
    api
      .get(`/api/projects/${projectUuid}`)
      .then((res) => {
        if (!cancelled) setProject(res.data);
      })
      .catch(() => {
        // Keep previous project context on transient failure
      });
    return () => {
      cancelled = true;
    };
  }, [projectUuid, location.pathname]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (flyoutRef.current && !flyoutRef.current.contains(event.target as Node)) {
        setIsPanelOpen(false);
      }
    };
    if (isPanelOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isPanelOpen, setIsPanelOpen]);

  const isExact = (path: string) => location.pathname === path;
  const projectTab = new URLSearchParams(location.search).get('tab');
  const isProjectRoot = projectUuid ? isExact(`/projects/${projectUuid}`) : false;
  const isOverviewActive = isProjectRoot && projectTab !== 'spectra' && projectTab !== 'analysis';
  const isInSpectra = location.pathname.includes('/spectra/') || (isProjectRoot && projectTab === 'spectra');
  const isInAnalyses = location.pathname.includes('/analysis/') || (isProjectRoot && projectTab === 'analysis');
  const isInStructure = location.pathname.includes('/structure');
  const isInProcessing = location.pathname.includes('/processing');

  const railNavItem = (active: boolean, isMobile = false) =>
    `flex items-center gap-2.5 rounded-lg text-xs font-medium transition-colors w-full ${
      !isMobile && collapsed ? 'justify-center p-2.5' : 'px-2.5 py-2'
    } ${
      active
        ? 'bg-blue-50 text-blue-700 dark:bg-indigo-900/50 dark:text-indigo-400'
        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
    }`;

  const renderSidebarContent = (isMobile = false) => {
    const showLabels = isMobile || !collapsed;
    return (
      <div className="flex flex-col h-full justify-between">
        <div className="space-y-4">
          {/* Brand Header + Collapse Control */}
          <div className={`flex items-center ${showLabels ? 'justify-between px-1' : 'flex-col gap-2'}`}>
            <button
              type="button"
              onClick={() => {
                navigate('/dashboard');
                setMobileMenuOpen(false);
              }}
              className="flex items-center gap-2.5 group text-left"
              title="resoFlow Dashboard"
            >
              <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center p-1 shadow-sm group-hover:scale-105 transition-transform shrink-0">
                <ResoFlowLogo className="w-full h-full" />
              </div>
              {showLabels && (
                <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                  resoFlow
                </span>
              )}
            </button>

            {isMobile ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setManualCollapsed(!collapsed)}
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0"
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
              </button>
            )}
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1" aria-label="Primary">
            <Link
              to="/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              title="Dashboard"
              className={railNavItem(isExact('/dashboard'), isMobile)}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              {showLabels && <span>Dashboard</span>}
            </Link>

            {/* Live Runs Queue Trigger */}
            <button
              type="button"
              onClick={() => {
                togglePanel();
                if (isMobile) setMobileMenuOpen(false);
              }}
              title="View active and recent runs"
              className={railNavItem(isPanelOpen, isMobile)}
            >
              <span className="relative flex items-center justify-center shrink-0">
                {activeCount > 0 ? (
                  <>
                    <Zap className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-600" />
                    </span>
                  </>
                ) : queuedCount > 0 ? (
                  <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                ) : (
                  <Activity className="w-4 h-4" />
                )}
              </span>
              {showLabels && (
                <span className="flex-1 flex items-center justify-between min-w-0">
                  <span className="truncate">
                    {activeCount > 0 ? `${activeCount} Running` : queuedCount > 0 ? `${queuedCount} Queued` : 'Runs'}
                  </span>
                  {(activeCount > 0 || queuedCount > 0) && (
                    <span
                      className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
                        activeCount > 0
                          ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400'
                          : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-400'
                      }`}
                    >
                      {activeCount > 0 ? activeCount : queuedCount}
                    </span>
                  )}
                </span>
              )}
            </button>

            {user?.is_superuser && (
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                title="Admin Console"
                className={railNavItem(isExact('/admin'), isMobile)}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                {showLabels && <span>Admin</span>}
              </Link>
            )}
          </nav>

          {/* Active Project Contextual Navigation */}
          {projectUuid && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
              {showLabels && (
                <div
                  className="px-2.5 pb-1 text-[11px] font-semibold font-mono uppercase tracking-wider text-slate-600 dark:text-slate-400 truncate"
                  title={project?.name}
                >
                  {project?.name || 'Active Project'}
                </div>
              )}

              <Link
                to={`/projects/${projectUuid}`}
                onClick={() => setMobileMenuOpen(false)}
                title={project?.name ? `${project.name} Overview` : 'Project Overview'}
                className={railNavItem(isOverviewActive, isMobile)}
              >
                <Folder className="w-4 h-4 shrink-0" />
                {showLabels && <span className="truncate">Overview</span>}
              </Link>

              <Link
                to={`/projects/${projectUuid}?tab=spectra`}
                onClick={() => setMobileMenuOpen(false)}
                title="Spectra"
                className={railNavItem(isInSpectra, isMobile)}
              >
                <NmrSpectraIcon className="w-4 h-4 shrink-0" />
                {showLabels && (
                  <span className="flex-1 flex items-center justify-between min-w-0">
                    <span className="truncate">Spectra</span>
                    {project?.spectra && (
                      <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {project.spectra.length}
                      </span>
                    )}
                  </span>
                )}
              </Link>

              <Link
                to={`/projects/${projectUuid}?tab=analysis`}
                onClick={() => setMobileMenuOpen(false)}
                title="Analyses"
                className={railNavItem(isInAnalyses, isMobile)}
              >
                <FitResultsIcon className="w-4 h-4 shrink-0" />
                {showLabels && (
                  <span className="flex-1 flex items-center justify-between min-w-0">
                    <span className="truncate">Analyses</span>
                    {project?.analyses && (
                      <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {project.analyses.length}
                      </span>
                    )}
                  </span>
                )}
              </Link>

              <Link
                to={`/projects/${projectUuid}/structure`}
                onClick={() => setMobileMenuOpen(false)}
                title="3D Structure Viewer"
                className={railNavItem(isInStructure, isMobile)}
              >
                <ProteinStructureIcon className="w-4 h-4 shrink-0" />
                {showLabels && <span className="truncate">Structure</span>}
              </Link>

              <Link
                to={`/projects/${projectUuid}/processing`}
                onClick={() => setMobileMenuOpen(false)}
                title="Raw Data Processing"
                className={railNavItem(isInProcessing, isMobile)}
              >
                <FidProcessingIcon className="w-4 h-4 shrink-0" />
                {showLabels && <span className="truncate">Processing</span>}
              </Link>
            </div>
          )}
        </div>

        {/* Bottom Utility & Account Footer */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          {/* Help + Theme Row */}
          <div className={`flex items-center ${showLabels ? 'justify-between px-1' : 'flex-col gap-1.5'}`}>
            <HelpLink
              label={showLabels ? 'Help' : undefined}
              iconOnly={!showLabels}
              className={`inline-flex items-center gap-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors ${
                showLabels ? 'px-2 py-1.5' : 'p-2 justify-center'
              }`}
            />
            <ThemeToggle />
          </div>

          {/* Account & Actions */}
          <div
            className={`pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex ${
              showLabels ? 'items-center justify-between gap-2 px-1' : 'flex-col items-center gap-1.5'
            }`}
          >
            <div className={`flex items-center min-w-0 ${showLabels ? 'gap-2 flex-1' : 'justify-center'}`}>
              <div
                className="w-7 h-7 rounded-full bg-blue-100 dark:bg-indigo-900/60 text-blue-700 dark:text-indigo-300 flex items-center justify-center text-xs font-semibold shrink-0"
                title={user?.full_name || user?.email || 'User'}
              >
                {(user?.full_name || user?.email || 'U').charAt(0).toUpperCase()}
              </div>
              {showLabels && (
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {user?.full_name || 'User'}
                  </div>
                  <div className="text-[10px] font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400 truncate">
                    {user?.is_superuser ? 'Administrator' : 'Researcher'}
                  </div>
                </div>
              )}
            </div>

            <div className={`flex items-center ${showLabels ? 'gap-0.5 shrink-0' : 'flex-col gap-1'}`}>
              <button
                type="button"
                onClick={() => setIsPasswordOpen(true)}
                title="Change password"
                aria-label="Change password"
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                <KeyRound className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={logout}
                title="Sign Out"
                aria-label="Sign Out"
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-50 flex flex-col md:flex-row transition-colors duration-200">
      {/* First stop of the Tab key. Focus moves by hand, so the router sees no change of address. */}
      <a
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-white dark:focus:bg-slate-800 focus:text-sm focus:font-semibold focus:text-slate-900 dark:focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Mobile-only Compact Header (< 768px) */}
      <header className="md:hidden h-14 shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 sticky top-0 z-40 px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="p-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="font-bold text-sm tracking-tight text-slate-900 dark:text-white truncate">
            {project?.name || 'resoFlow'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <ThemeToggle />
        </div>
      </header>

      {/* Desktop Collapsible Left Sidebar (sole navigation chrome on desktop!) */}
      <aside
        className={`hidden md:flex flex-col shrink-0 bg-slate-100 dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen p-3 transition-[width] duration-200 z-40 ${
          collapsed ? 'w-14' : 'w-56'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Runs Flyout Popover anchored cleanly beside sidebar */}
      {isPanelOpen && (
        <div
          ref={flyoutRef}
          className={`fixed top-4 z-50 w-[420px] sm:w-[460px] max-w-[calc(100vw-2rem)] shadow-2xl rounded-xl ${
            collapsed ? 'left-4 md:left-[4.25rem]' : 'left-4 md:left-[14.75rem]'
          }`}
        >
          <RunsPanel isFlyout={true} onClose={() => setIsPanelOpen(false)} />
        </div>
      )}

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <ModalDialog
          aria-label="Navigation menu"
          onClose={() => setMobileMenuOpen(false)}
          closeOnBackdrop
          className="!m-0 w-64 max-w-[80vw] h-dvh max-h-none bg-slate-100 dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 p-4 shadow-2xl"
        >
          {renderSidebarContent(true)}
        </ModalDialog>
      )}

      {/* Main Content Area (Full Viewport Height on Desktop!) */}
      <main id="main-content" ref={mainRef} tabIndex={-1} className="flex-1 min-w-0 focus:outline-none">
        {children}
      </main>

      {isPasswordOpen && <ChangePasswordModal onClose={() => setIsPasswordOpen(false)} />}
    </div>
  );
};

export default Layout;
