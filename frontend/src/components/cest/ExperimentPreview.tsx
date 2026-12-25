import React from 'react';
import { ChevronRight, FileText } from 'lucide-react';
import { btnPrimary } from '../chemex/styles';

interface ExperimentPreviewProps {
  previewFile: { name: string; content: string; };
  setPreviewFile: React.Dispatch<React.SetStateAction<{ name: string; content: string; } | null>>;
}

/** A generated experiment file, shown over the page. */
export const ExperimentPreview: React.FC<ExperimentPreviewProps> = ({ previewFile, setPreviewFile }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in zoom-in duration-200">
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl max-h-[85vh] rounded-2xl shadow-2xl flex flex-col border border-slate-200 dark:border-slate-700 translate-y-0">
        <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center">
              <FileText className="text-blue-700 dark:text-blue-500" size={20} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 leading-none">{previewFile.name}</h3>
              <p className="text-xs text-slate-900 dark:text-slate-200 mt-1">Generated Experiment Preview</p>
            </div>
          </div>
          <button onClick={() => setPreviewFile(null)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-900 dark:text-slate-200 hover:text-slate-600 transition-all">
            <ChevronRight className="rotate-45" size={24} />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-6">
          <pre className="font-mono text-xs leading-relaxed text-slate-900 dark:text-slate-200 whitespace-pre">
            {previewFile.content}
          </pre>
        </div>
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex justify-end">
          <button onClick={() => setPreviewFile(null)} className={btnPrimary}>Close Preview</button>
        </div>
      </div>
    </div>
  );
};
