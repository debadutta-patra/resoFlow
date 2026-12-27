import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Atom,
  Box,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Folder,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useUserRuns } from '../context/RunsContext';
import api from '../services/api';
import { ThemeToggle } from './ThemeToggle';
import HelpLink from './HelpLink';
import ChangePasswordModal from './ChangePasswordModal';
import { RunsPanel } from './dashboard/RunsPanel';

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
  const [activeDropdown, setActiveDropdown] = useState<'spectra' | 'analyses' | null>(null);

  const flyoutRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const projectMatch = location.pathname.match(/\/projects\/([a-zA-Z0-9-]+)/);
  const projectUuid = projectMatch ? projectMatch[1] : null;
  const spectrumMatch = location.pathname.match(/\/spectra\/([a-zA-Z0-9-]+)/);
  const activeSpectrumUuid = spectrumMatch ? spectrumMatch[1] : null;
  const analysisMatch = location.pathname.match(/\/analysis\/([a-zA-Z0-9-]+)/);
  const activeAnalysisUuid = analysisMatch ? analysisMatch[1] : null;

  // Reset manual override when switching between overview pages and dense workbenches
  useEffect(() => {
    setManualCollapsed(null);
    setMobileMenuOpen(false);
    setActiveDropdown(null);
  }, [workbench]);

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
      const target = event.target as Node;
      if (flyoutRef.current && !flyoutRef.current.contains(target)) {
        setIsPanelOpen(false);
      }
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setActiveDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [setIsPanelOpen]);

  const activeSpectrum = project?.spectra?.find((s) => s.spectrum_uuid === activeSpectrumUuid);
  const activeAnalysis = project?.analyses?.find((a) => a.analysis_uuid === activeAnalysisUuid);

  const isExact = (path: string) => location.pathname === path;
  const isInSpectra = location.pathname.includes('/spectra/');
  const isInAnalyses = location.pathname.includes('/analysis/');
  const isInStructure = location.pathname.includes('/structure');
  const isInProcessing = location.pathname.includes('/processing');

  const railNavItem = (active: boolean) =>
    `flex items-center gap-2.5 rounded-lg text-xs font-medium transition-colors ${
      collapsed ? 'justify-center p-2.5' : 'px-2.5 py-2'
    } ${
      active
        ? 'bg-blue-50 text-blue-700 dark:bg-indigo-900/50 dark:text-indigo-400'
        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
    }`;

  const renderSidebarContent = (isMobile = false) => {
    const showLabels = isMobile || !collapsed;
    return (
      <div className="flex flex-col h-full justify-between">
        <div className="space-y-5">
          {/* Brand Header */}
          <div className={`flex items-center ${showLabels ? 'justify-between px-1.5' : 'justify-center'}`}>
            <button
              type="button"
              onClick={() => {
                navigate('/dashboard');
                setMobileMenuOpen(false);
              }}
              className="flex items-center gap-2.5 group text-left"
              title="resoFlow Dashboard"
            >
              <div className="w-8 h-8 rounded-lg bg-blue-600 dark:bg-indigo-600 flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform shrink-0">
                <Atom className="text-white w-4 h-4" />
              </div>
              {showLabels && (
                <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                  resoFlow
                </span>
              )}
            </button>
            {isMobile && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1" aria-label="Primary navigation">
            <Link
              to="/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              title="Dashboard"
              className={railNavItem(isExact('/dashboard'))}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              {showLabels && <span>Dashboard</span>}
            </Link>

            {user?.is_superuser && (
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                title="Admin Console"
                className={railNavItem(isExact('/admin'))}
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
                <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate" title={project?.name}>
                  {project?.name || 'Active Project'}
                </div>
              )}

              <Link
                to={`/projects/${projectUuid}`}
                onClick={() => setMobileMenuOpen(false)}
                title={project?.name ? `${project.name} Overview` : 'Project Overview'}
                className={railNavItem(isExact(`/projects/${projectUuid}`))}
              >
                <Folder className="w-4 h-4 shrink-0" />
                {showLabels && <span className="truncate">Overview</span>}
              </Link>

              <Link
                to={
                  project?.spectra && project.spectra.length > 0
                    ? `/projects/${projectUuid}/spectra/${activeSpectrumUuid || project.spectra[0].spectrum_uuid}`
                    : `/projects/${projectUuid}?tab=spectra`
                }
                onClick={() => setMobileMenuOpen(false)}
                title="Spectra"
                className={railNavItem(isInSpectra)}
              >
                <Layers className="w-4 h-4 shrink-0" />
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
                to={
                  project?.analyses && project.analyses.length > 0
                    ? `/projects/${projectUuid}/analysis/${activeAnalysisUuid || project.analyses[0].analysis_uuid}`
                    : `/projects/${projectUuid}?tab=analysis`
                }
                onClick={() => setMobileMenuOpen(false)}
                title="Analyses"
                className={railNavItem(isInAnalyses)}
              >
                <Activity className="w-4 h-4 shrink-0" />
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
                className={railNavItem(isInStructure)}
              >
                <Box className="w-4 h-4 shrink-0" />
                {showLabels && <span className="truncate">Structure</span>}
              </Link>

              <Link
                to={`/projects/${projectUuid}/processing`}
                onClick={() => setMobileMenuOpen(false)}
                title="Raw Data Processing"
                className={railNavItem(isInProcessing)}
              >
                <Cpu className="w-4 h-4 shrink-0" />
                {showLabels && <span className="truncate">Processing</span>}
              </Link>
            </div>
          )}
        </div>

        {/* User Footer */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className={`flex items-center ${showLabels ? 'gap-2.5 px-1.5' : 'justify-center'}`}>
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
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                  {user?.is_superuser ? 'Administrator' : 'Researcher'}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-50 flex transition-colors duration-200">
      {/* Desktop Collapsible Left Sidebar */}
      <aside
        className={`hidden md:flex flex-col shrink-0 bg-slate-100 dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen p-3 transition-[width] duration-200 z-40 ${
          collapsed ? 'w-14' : 'w-56'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-slate-100 dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 p-4 h-full z-10 shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Right Main Column: Single Slim Top Bar + Page Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 sticky top-0 z-40 px-4 sm:px-6 flex items-center justify-between gap-3">
          {/* Left: Collapse Toggle + Breadcrumb & Quick Project Switchers */}
          <div className="flex items-center gap-2 min-w-0" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setManualCollapsed(!collapsed)}
              className="hidden md:inline-flex p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>

            {/* Breadcrumbs */}
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs sm:text-sm min-w-0">
              {projectUuid && project ? (
                <>
                  <Link
                    to="/dashboard"
                    className="hidden sm:inline text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0"
                  >
                    Projects
                  </Link>
                  <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <Link
                    to={`/projects/${projectUuid}`}
                    className={`font-semibold font-mono truncate max-w-[140px] sm:max-w-[220px] transition-colors ${
                      isExact(`/projects/${projectUuid}`)
                        ? 'text-slate-900 dark:text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-indigo-400'
                    }`}
                    title={project.name}
                  >
                    {project.name}
                  </Link>

                  {/* Quick Switcher Dropdowns when inside a project */}
                  <div className="hidden lg:flex items-center gap-1 ml-2 pl-2 border-l border-slate-200 dark:border-slate-700">
                    {/* Spectra quick-switch */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setActiveDropdown(activeDropdown === 'spectra' ? null : 'spectra')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                          isInSpectra || activeDropdown === 'spectra'
                            ? 'bg-blue-50 dark:bg-indigo-900/50 text-blue-700 dark:text-indigo-400'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span className="max-w-[120px] truncate">{activeSpectrum?.name || 'Spectra'}</span>
                        <ChevronDown className="w-3 h-3 opacity-70" />
                      </button>
                      {activeDropdown === 'spectra' && (
                        <div className="absolute left-0 mt-1.5 w-64 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                          {project.spectra && project.spectra.length > 0 ? (
                            project.spectra.map((s) => (
                              <button
                                key={s.spectrum_uuid}
                                type="button"
                                onClick={() => {
                                  navigate(`/projects/${projectUuid}/spectra/${s.spectrum_uuid}`);
                                  setActiveDropdown(null);
                                }}
                                className={`w-full text-left px-3.5 py-2 text-xs flex items-center justify-between gap-2 transition-colors ${
                                  activeSpectrumUuid === s.spectrum_uuid
                                    ? 'bg-blue-50 dark:bg-indigo-900/40 text-blue-700 dark:text-indigo-300 font-semibold'
                                    : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                                }`}
                              >
                                <span className="truncate font-mono">{s.name}</span>
                                {s.is_fitted && (
                                  <span className="text-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded-full font-semibold shrink-0">
                                    Fitted
                                  </span>
                                )}
                              </button>
                            ))
                          ) : (
                            <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 text-center">
                              No spectra available
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Analyses quick-switch */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setActiveDropdown(activeDropdown === 'analyses' ? null : 'analyses')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                          isInAnalyses || activeDropdown === 'analyses'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Activity className="w-3.5 h-3.5" />
                        <span className="max-w-[120px] truncate">{activeAnalysis?.name || 'Analyses'}</span>
                        <ChevronDown className="w-3 h-3 opacity-70" />
                      </button>
                      {activeDropdown === 'analyses' && (
                        <div className="absolute left-0 mt-1.5 w-64 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                          {project.analyses && project.analyses.length > 0 ? (
                            project.analyses.map((a) => (
                              <button
                                key={a.analysis_uuid}
                                type="button"
                                onClick={() => {
                                  navigate(`/projects/${projectUuid}/analysis/${a.analysis_uuid}`);
                                  setActiveDropdown(null);
                                }}
                                className={`w-full text-left px-3.5 py-2 text-xs flex items-center justify-between gap-2 transition-colors ${
                                  activeAnalysisUuid === a.analysis_uuid
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 font-semibold'
                                    : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                                }`}
                              >
                                <span className="truncate">{a.name}</span>
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full uppercase shrink-0 ${
                                    a.status === 'COMPLETED'
                                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                                      : a.status === 'FAILED'
                                        ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400'
                                        : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400'
                                  }`}
                                >
                                  {a.status}
                                </span>
                              </button>
                            ))
                          ) : (
                            <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 text-center">
                              No analyses available
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : isExact('/admin') ? (
                <span className="font-semibold text-slate-900 dark:text-white">Platform Administration</span>
              ) : (
                <span className="font-semibold text-slate-900 dark:text-white">Workspace Dashboard</span>
              )}
            </nav>
          </div>

          {/* Right: Runs Pill, Single Help Link, Theme Toggle, Password, Sign Out */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative" ref={flyoutRef}>
              <button
                type="button"
                onClick={togglePanel}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all border ${
                  activeCount > 0
                    ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-400 ring-2 ring-blue-500/20'
                    : queuedCount > 0
                      ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-400'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
                title="View active and recent runs"
              >
                {activeCount > 0 ? (
                  <>
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-600" />
                    </span>
                    <Zap className="w-3.5 h-3.5" />
                    <span>{activeCount} Running</span>
                  </>
                ) : queuedCount > 0 ? (
                  <>
                    <Clock className="w-3.5 h-3.5" />
                    <span>{queuedCount} Queued</span>
                  </>
                ) : (
                  <>
                    <Activity className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Runs</span>
                  </>
                )}
              </button>

              {isPanelOpen && (
                <div className="absolute right-0 mt-2 w-[420px] sm:w-[480px] max-w-[92vw] z-50 shadow-2xl rounded-xl">
                  <RunsPanel isFlyout={true} onClose={() => setIsPanelOpen(false)} />
                </div>
              )}
            </div>

            <HelpLink className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors" />
            <ThemeToggle />

            <button
              type="button"
              onClick={() => setIsPasswordOpen(true)}
              title="Change password"
              aria-label="Change password"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <KeyRound className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={logout}
              title="Sign Out"
              aria-label="Sign Out"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0">{children}</main>
      </div>

      {isPasswordOpen && <ChangePasswordModal onClose={() => setIsPasswordOpen(false)} />}
    </div>
  );
};

export default Layout;
