import React from 'react';
import { X } from 'lucide-react';
import { btnPrimary } from '../chemex/styles';

interface CpmgExperimentPreviewProps {
  previewFile: { name: string; content: string; };
  setPreviewFile: React.Dispatch<React.SetStateAction<{ name: string; content: string; } | null>>;
}

/** A generated experiment file, shown over the page. */
export const CpmgExperimentPreview: React.FC<CpmgExperimentPreviewProps> = ({
  previewFile, setPreviewFile,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-2xl shadow-2xl flex flex-col border border-slate-200 dark:border-slate-700 max-h-[85vh] overflow-hidden">
        <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono">
            {previewFile.name}
          </h3>
          <button
            onClick={() => setPreviewFile(null)}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-900 dark:text-slate-200 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-6">
          <pre className="font-mono text-xs leading-relaxed text-slate-900 dark:text-slate-200 whitespace-pre">
            {previewFile.content}
          </pre>
        </div>
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex justify-end">
          <button onClick={() => setPreviewFile(null)} className={btnPrimary}>
            Close Preview
          </button>
        </div>
      </div>
    </div>
  );
};
