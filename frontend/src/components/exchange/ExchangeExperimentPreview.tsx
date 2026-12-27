import React from 'react';
import { X } from 'lucide-react';
import ModalDialog from '../ModalDialog';

interface ExchangeExperimentPreviewProps {
  previewFilePath: string;
  setPreviewFilePath: React.Dispatch<React.SetStateAction<string | null>>;
  previewContent: string;
}

/** A generated experiment file, shown over the page. */
export const ExchangeExperimentPreview: React.FC<ExchangeExperimentPreviewProps> = ({
  previewFilePath, setPreviewFilePath, previewContent,
}) => {
  return (
    <ModalDialog
      aria-label={`Preview of ${previewFilePath}`}
      onClose={() => setPreviewFilePath(null)}
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl max-h-[80vh] flex flex-col shadow-2xl overflow-hidden"
    >
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-200 truncate">{previewFilePath}</span>
        <button onClick={() => setPreviewFilePath(null)} aria-label="Close" className="p-1 text-slate-900 dark:text-slate-200 hover:text-slate-600">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="p-4 flex-1 overflow-auto bg-slate-950 font-mono text-xs text-slate-200">
        <pre className="whitespace-pre-wrap">{previewContent}</pre>
      </div>
    </ModalDialog>
  );
};
