import React, { useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';

const MIN_LENGTH = 8;

const FIELD =
  'block w-full px-3 py-2 bg-white dark:bg-slate-900/50 border border-slate-300 dark:border-slate-600 rounded-md ' +
  'text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 dark:focus:ring-indigo-500';

/** The API answers a rejected field with a list of errors and everything else with a string. */
const errorText = (err: unknown): string => {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && typeof detail[0]?.msg === 'string') {
    return detail[0].msg.replace(/^Value error, /, '');
  }
  return 'Could not change the password. Please try again.';
};

const ChangePasswordModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { login } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`);
    if (next !== repeat) return setError('The new passwords do not match.');
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post<{ access_token: string }>('/auth/change-password', {
        current_password: current,
        new_password: next,
      });
      // The old token stopped working with the old password.
      login(data.access_token);
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const field = (id: string, label: string, value: string, set: (v: string) => void, autoComplete: string) => (
    <div>
      <label htmlFor={id} className="block mb-1 text-sm font-medium text-slate-900 dark:text-slate-200">
        {label}
      </label>
      <input
        id={id}
        type="password"
        required
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => set(e.target.value)}
        className={FIELD}
      />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md"
      >
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center">
          <h3 id="change-password-title" className="text-lg font-bold text-slate-900 dark:text-white flex items-center">
            <KeyRound className="w-5 h-5 mr-2" />
            Change password
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 p-1 rounded-full transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {done ? (
          <div className="p-6 space-y-5">
            <p role="status" className="text-sm text-slate-900 dark:text-slate-200">
              Password changed. Your other sessions have been signed out.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 rounded-md text-sm font-medium text-white bg-blue-600 dark:bg-indigo-600 hover:bg-blue-700 dark:hover:bg-indigo-500"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="p-6 space-y-4">
            {error && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-500">
                {error}
              </p>
            )}
            {field('current-password', 'Current password', current, setCurrent, 'current-password')}
            {field('new-password', 'New password', next, setNext, 'new-password')}
            {field('repeat-password', 'Repeat new password', repeat, setRepeat, 'new-password')}
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2 rounded-md text-sm font-medium text-white bg-blue-600 dark:bg-indigo-600 hover:bg-blue-700 dark:hover:bg-indigo-500 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Change password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default ChangePasswordModal;
