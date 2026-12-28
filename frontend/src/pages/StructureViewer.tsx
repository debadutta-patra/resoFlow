/**
 * Structure Viewer Page - Main page component for /projects/:projectUuid/structure
 */

import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { usePageTitle } from '../hooks/usePageTitle';
import { ArrowLeft } from 'lucide-react';
import { IconTile, ProteinStructureIcon } from '../components/icons';
import { useAuth } from '../context/AuthContext';
import StructureViewer from '../components/structure/StructureViewer';

const StructureViewerPage: React.FC = () => {
  const { projectUuid } = useParams<{ projectUuid: string }>();
  usePageTitle('Structure Viewer');
  const navigate = useNavigate();
  useAuth();

  const handleBack = () => {
    navigate(`/projects/${projectUuid}`);
  };

  return (
    // Mobile header is h-14 (3.5rem); desktop uses the left sidebar only (full dvh).
    <div className="flex flex-col bg-slate-50 dark:bg-slate-900 h-[calc(100dvh-3.5rem)] md:h-dvh">
      {/* Top Bar */}
      <div className="flex-none bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
        <div className="mx-auto px-4 sm:px-6">
          <div className="flex items-center h-12">
            <button
              onClick={handleBack}
              className="p-1.5 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors mr-3"
              aria-label="Back to project"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2.5 min-w-0">
              <IconTile icon={ProteinStructureIcon} size="sm" />
              <div className="flex items-baseline gap-3 min-w-0">
                <h1 className="text-base font-bold text-slate-900 dark:text-white">Structure Viewer</h1>
                <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">Map NMR metrics onto protein structures</p>
              </div>
            </div>
          </div>
        </div>
      </div>
      
      {/* Main Content */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="mx-auto px-4 sm:px-6 lg:px-8 py-3 flex-1 w-full min-h-0">
          <StructureViewer projectUuid={projectUuid!} />
        </div>
      </div>
    </div>
  );
};

export default StructureViewerPage;