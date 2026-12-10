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
    // Layout above this page renders two sticky navbars (Navbar h-16 +
    // ProjectNavbar h-12 = 7rem). Using h-screen here overflowed the viewport by
    // exactly that much, and the overflow-hidden chain below then hid the chart
    // and the whole control column with no way to scroll to them.
    <div
      className="flex flex-col bg-slate-50 dark:bg-slate-900"
      style={{ height: 'calc(100dvh - 7rem)' }}
    >
      {/* Top Bar */}
      <div className="flex-none bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
        <div className="mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center h-14">
            <button
              onClick={handleBack}
              className="p-2 text-slate-900 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors mr-4"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex-1">
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">Structure Viewer</h1>
              <p className="text-xs text-slate-900 dark:text-slate-200">Map NMR metrics onto protein structures</p>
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