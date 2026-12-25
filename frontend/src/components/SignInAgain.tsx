import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { LogIn } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { signIn } from '../services/signIn';

const errorText = (err: unknown): string => {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof detail === 'string' ? detail : 'Could not sign in. Check the connection and try again.';
};

const Dialog: React.FC<{ email: string }> = ({ email }) => {
  const { login, logout } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // The page behind stays as it is, but out of reach of the mouse and the keyboard.
  useEffect(() => {
    const page = document.getElementById('root');
    const focused = document.activeElement;
    page?.setAttribute('inert', '');
    document.getElementById('sign-in-again-password')?.focus();
    return () => {
      page?.removeAttribute('inert');
      if (focused instanceof HTMLElement) focused.focus();
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { token, user } = await signIn(email, password);
      login(token, user); // closes this dialog and sends the waiting requests
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-in-again-title"
        aria-describedby="sign-in-again-text"
        className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md p-6"
      >
        <h3 id="sign-in-again-title" className="text-lg font-bold text-slate-900 dark:text-white flex items-center">
          <LogIn className="w-5 h-5 mr-2" />
          Sign in again
        </h3>
        <p id="sign-in-again-text" className="mt-2 text-sm text-slate-900 dark:text-slate-200">
          Your session has ended. Sign in to go on where you were; unsaved changes on this page are kept.
        </p>
        <form onSubmit={submit} className="mt-4 space-y-4">
          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-500">
              {error}
            </p>
          )}
          {/* Read-only: the open page belongs to this account. Named for password managers. */}
          <div>
            <label htmlFor="sign-in-again-email" className="block mb-1 text-sm font-medium text-slate-900 dark:text-slate-200">
              Email address
            </label>
            <input
              id="sign-in-again-email"
              type="email"
              autoComplete="username"
              readOnly
              value={email}
              className="block w-full px-3 py-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-md text-sm text-slate-900 dark:text-slate-200 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="sign-in-again-password" className="block mb-1 text-sm font-medium text-slate-900 dark:text-slate-200">
              Password
            </label>
            <input
              id="sign-in-again-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="block w-full px-3 py-2 bg-white dark:bg-slate-900/50 border border-slate-300 dark:border-slate-600 rounded-md text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 dark:focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2 rounded-md text-sm font-medium text-white bg-blue-600 dark:bg-indigo-600 hover:bg-blue-700 dark:hover:bg-indigo-500 disabled:opacity-50"
          >
            {busy ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
        <button
          type="button"
          onClick={logout}
          disabled={busy}
          className="mt-3 w-full py-1 text-sm text-slate-900 dark:text-slate-200 hover:underline disabled:opacity-50"
        >
          Sign out and discard unsaved changes
        </button>
      </div>
    </div>,
    document.body
  );
};

/** Shown over the page when the server stops accepting the sign-in, so that no edit is lost. */
export const SignInAgain: React.FC = () => {
  const { signInNeeded, user } = useAuth();
  return signInNeeded && user ? <Dialog email={user.email} /> : null;
};
