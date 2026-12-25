// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refused } from '../testing/fakeServer';

const auth = vi.hoisted(() => ({ login: vi.fn(), signIn: vi.fn() }));
vi.mock('../services/signIn', () => ({ signIn: auth.signIn }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ login: auth.login }) }));
vi.mock('../components/ThemeToggle', () => ({ ThemeToggle: () => null }));

import Login from './Login';

function submit() {
  fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'ada@example.org' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'test-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

beforeEach(() => {
  auth.login.mockReset();
  auth.signIn.mockReset();
  render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/dashboard" element={<p>Dashboard page</p>} />
      </Routes>
    </MemoryRouter>,
  );
});
afterEach(cleanup);

describe('sign-in page', () => {
  it('signs in and opens the dashboard', async () => {
    const user = { id: 1, email: 'ada@example.org' };
    auth.signIn.mockResolvedValue({ token: 'token-1', user });
    submit();
    expect(await screen.findByText('Dashboard page')).toBeTruthy();
    expect(auth.signIn).toHaveBeenCalledWith('ada@example.org', 'test-password');
    expect(auth.login).toHaveBeenCalledWith('token-1', user);
  });

  it('says why it was refused, keeps the page and lets the person try again', async () => {
    auth.signIn.mockRejectedValue(refused('Incorrect email or password', 401));
    submit();
    expect(await screen.findByText('Incorrect email or password')).toBeTruthy();
    expect(auth.login).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Sign in' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('has its own words when the server cannot be reached', async () => {
    auth.signIn.mockRejectedValue(new Error('Network Error'));
    submit();
    expect(await screen.findByText(/Failed to login/)).toBeTruthy();
  });
});
