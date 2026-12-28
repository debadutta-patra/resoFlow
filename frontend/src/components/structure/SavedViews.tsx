/**
 * Named saved views.
 *
 * A saved view is a full copy of the ViewSpec — metric, colours,
 * representation, scene and camera — stored in the project's settings JSON.
 * Applying one restores the whole view.
 */

import React, { useState } from 'react';
import type { SavedView } from '../../lib/viewSpec';
import { describeView } from '../../lib/viewSpec';
import { isComposing } from '../../lib/composing';

interface SavedViewsProps {
  savedViews: SavedView[];
  /** The stored views are unknown, so an empty list does not mean there are none. */
  loadFailed?: boolean;
  onSave: (name: string) => void;
  onApply: (id: string) => void;
  onDelete: (id: string) => void;
  onReset: () => void;
}

export const SavedViews: React.FC<SavedViewsProps> = ({
  savedViews,
  loadFailed = false,
  onSave,
  onApply,
  onDelete,
  onReset,
}) => {
  const [name, setName] = useState('');

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave(trimmed);
    setName('');
  };

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Saved views</h3>
        <button
          onClick={onReset}
          className="text-xs text-slate-900 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white underline"
          title="Restore every viewer setting to its default"
        >
          Reset view
        </button>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !isComposing(e)) handleSave();
          }}
          placeholder="Name this view"
          className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-indigo-500"
        />
        <button
          onClick={handleSave}
          disabled={!name.trim()}
          className="px-3 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Save
        </button>
      </div>

      {savedViews.length === 0 ? (
        <p className="text-xs text-slate-900 dark:text-slate-200">
          {loadFailed
            ? 'The saved views could not be loaded.'
            : 'No saved views yet. A saved view keeps the metric, colours, representation and camera together.'}
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 dark:divide-slate-700">
          {savedViews.map(view => (
            <li key={view.id} className="py-2 flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-900 dark:text-white truncate">{view.name}</p>
                <p className="text-xs text-slate-900 dark:text-slate-200 truncate">
                  {describeView(view.spec)}
                </p>
              </div>
              <button
                onClick={() => onApply(view.id)}
                className="px-2 py-1 text-xs font-medium text-indigo-800 dark:text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 rounded"
              >
                Apply
              </button>
              <button
                onClick={() => onDelete(view.id)}
                className="px-2 py-1 text-xs font-medium text-red-700 dark:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                aria-label={`Delete ${view.name}`}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default SavedViews;
