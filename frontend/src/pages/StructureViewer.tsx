/**
 * Structure Viewer Page - Main page component for /projects/:projectUuid/structure
 */

import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import StructureViewer from '../components/structure/StructureViewer';

const StructureViewerPage: React.FC = () => {
  const { projectUuid } = useParams<{ projectUuid: string }>();
  const navigate = useNavigate();
  useAuth();

  const handleBack = () => {
    navigate(`/projects/${projectUuid}`);
  };

  return (
    <div className="h-screen flex flex-col bg-slate-50 dark:bg-slate-900">
      {/* Top Bar */}
      <div className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 sticky top-0 z-40">
        <div className="mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center h-16">
            <button
              onClick={handleBack}
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors mr-4"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex-1">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Structure Viewer</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">Map NMR metrics onto protein structures</p>
            </div>
          </div>
        </div>
      </div>
      
      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="mx-auto px-4 sm:px-6 lg:px-8 py-6 flex-1 w-full">
          <StructureViewer projectUuid={projectUuid!} />
        </div>
      </div>
    </div>
  );
};

export default StructureViewerPage;