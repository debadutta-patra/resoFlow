/**
 * @vitest-environment jsdom
 */
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, type AxiosAdapter } from 'axios';
import api from '../services/api';
import { setSessionActive } from '../services/session';
import { SignInAgain } from '../components/SignInAgain';
import { AuthProvider, useAuth } from './AuthContext';

const USER = { id: 1, email: 'a@b.c', full_name: null, is_active: true, is_superuser: false };

/** A server that accepts one token at a time and hands out `fresh` for the right password. */
let accepted: string;
let sent: { method?: string; url?: string; auth: unknown; data: unknown; status: number }[];

const adapter: AxiosAdapter = async (config) => {
  const auth = config.headers.Authorization;
  let status = auth === `Bearer ${accepted}` ? 200 : 401;
  let data: unknown = { user: USER };
  if (config.url === '/auth/login') {
    const ok = new URLSearchParams(config.data).get('password') === 'right';
    status = ok ? 200 : 400;
    data = ok ? { access_token: 'fresh' } : { detail: 'Incorrect email or password' };
    if (ok) accepted = 'fresh';
  }
  sent.push({ method: config.method, url: config.url, auth, data: config.data, status });
  const response = { data, status, statusText: '', headers: {}, config };
  if (status !== 200) throw new AxiosError(String(status), undefined, config, null, response);
  return response;
};
const requests = (url: string) => sent.filter((r) => r.url === url);

const Page = () => {
  const { user, logout, isLoading } = useAuth();
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState('');
  if (isLoading) return null;
  if (!user) return <p>Signed out</p>;
  const save = () => api.put('/save', { text }).then(() => setOutcome('saved'), () => setOutcome('failed'));
  return (
    <>
      <input aria-label="Notes" value={text} onChange={(e) => setText(e.target.value)} />
      <button onClick={save}>Save</button>
      <button onClick={logout}>Sign out</button>
      <output>{outcome}</output>
    </>
  );
};

const open = async () => {
  localStorage.setItem('token', 'old');
  const root = document.createElement('div');
  root.id = 'root';
  document.body.appendChild(root);
  render(<AuthProvider><Page /><SignInAgain /></AuthProvider>, { container: root });
  await screen.findByText('Save');
};

const enterPassword = (password: string) => {
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
};

describe('a session that ends while a page is open', () => {
  beforeEach(() => {
    sent = [];
    accepted = 'old';
    api.defaults.adapter = adapter;
  });
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    localStorage.clear();
    setSessionActive(false);
  });

  it('keeps the edits, asks for the password and then finishes the save', async () => {
    await open();
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'my edits' } });
    accepted = 'none';
    fireEvent.click(screen.getByText('Save'));

    const dialog = await screen.findByRole('dialog', { name: 'Sign in again' });
    expect(document.activeElement).toBe(screen.getByLabelText('Password'));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect((dialog as HTMLDialogElement).open).toBe(true);
    expect((screen.getByLabelText('Email address') as HTMLInputElement).value).toBe(USER.email);

    enterPassword('wrong');
    expect((await screen.findByRole('alert')).textContent).toBe('Incorrect email or password');
    enterPassword('right');

    await screen.findByText('saved');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((screen.getByLabelText('Notes') as HTMLInputElement).value).toBe('my edits');
    expect(localStorage.getItem('token')).toBe('fresh');
    expect(requests('/save').map((r) => [r.auth, r.status])).toEqual([['Bearer old', 401], ['Bearer fresh', 200]]);
    expect(JSON.parse(requests('/save')[1].data as string)).toEqual({ text: 'my edits' });
  });

  it('does not pile up the requests of a page that keeps polling', async () => {
    await open();
    accepted = 'none';
    const polls = [api.get('/logs')];
    await screen.findByRole('dialog');
    for (let i = 0; i < 5; i++) polls.push(api.get('/logs'));
    const results = Promise.allSettled(polls);
    enterPassword('right');
    expect((await results).map((r) => r.status)).toEqual(['fulfilled', ...Array(5).fill('rejected')]);
    expect(requests('/logs').map((r) => r.status)).toEqual([401, 200]);
    // Polling goes on afterwards.
    await expect(api.get('/logs')).resolves.toBeTruthy();
  });

  it('can be left by signing out', async () => {
    await open();
    accepted = 'none';
    const save = api.put('/save', {});
    const failed = expect(save).rejects.toMatchObject({ response: { status: 401 } });
    fireEvent.click(await screen.findByText('Sign out and discard unsaved changes'));
    await screen.findByText('Signed out');
    await failed;
    expect(screen.queryByRole('dialog')).toBeNull();
    // Requests from the sign-in page are refused as before, not held.
    await expect(api.get('/other')).rejects.toMatchObject({ response: { status: 401 } });
  });

  it('uses the sign-in of another tab without asking', async () => {
    await open();
    accepted = 'fresh';
    const old = api.defaults.adapter as AxiosAdapter;
    api.defaults.adapter = (config) => {
      localStorage.setItem('token', 'fresh'); // the other tab signs in while this one asks
      return old(config);
    };
    await expect(api.put('/save', {})).resolves.toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('gives up on a request that is refused with the new sign-in as well', async () => {
    await open();
    accepted = 'none';
    const save = api.put('/save', {});
    const failed = expect(save).rejects.toMatchObject({ response: { status: 401 } });
    await screen.findByRole('dialog');
    await act(async () => setSessionActive(true)); // signed in, but the server refuses that too
    await failed;
    expect(requests('/save')).toHaveLength(2);
  });

  it('goes to the sign-in page when it had ended before the page was opened', async () => {
    accepted = 'none';
    localStorage.setItem('token', 'old');
    render(<AuthProvider><Page /><SignInAgain /></AuthProvider>);
    await screen.findByText('Signed out');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('is ended on the server when signing out', async () => {
    await open();
    fireEvent.click(screen.getByText('Sign out'));
    await screen.findByText('Signed out');
    await waitFor(() => expect(requests('/auth/logout')).toMatchObject([{ auth: 'Bearer old', status: 200 }]));
  });
});
