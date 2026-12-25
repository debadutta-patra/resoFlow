// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invalid, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('../components/ThemeToggle', () => ({ ThemeToggle: () => null }));

import Register from './Register';

function submit(password: string, repeated = password) {
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type('Full Name', 'Ada Example');
  type('Email Address', 'ada@example.org');
  type('Password', password);
  type('Confirm Password', repeated);
  fireEvent.click(screen.getByRole('button', { name: 'Register' }));
}

beforeEach(() => {
  server.post.mockReset().mockResolvedValue({ data: {} });
  render(<Register />, { wrapper: MemoryRouter });
});
afterEach(cleanup);

describe('register page', () => {
  it('creates the account and says that an administrator has to approve it', async () => {
    submit('test-password');
    expect(await screen.findByText(/pending administrative approval/)).toBeTruthy();
    expect(server.post).toHaveBeenCalledWith('/auth/register', {
      email: 'ada@example.org',
      full_name: 'Ada Example',
      password: 'test-password',
    });
  });

  it('sends nothing while the two passwords differ', async () => {
    submit('test-password', 'test-passwort');
    expect(await screen.findByText('Passwords do not match')).toBeTruthy();
    expect(server.post).not.toHaveBeenCalled();
  });

  it('shows why the server refused the account', async () => {
    server.post.mockRejectedValue(refused('Email already registered', 400));
    submit('test-password');
    expect(await screen.findByText('Email already registered')).toBeTruthy();
  });

  it('explains a password that is too short', async () => {
    server.post.mockRejectedValue(invalid('password', 'Password must be at least 8 characters long.'));
    submit('short');
    expect(await screen.findByText(/Password must be at least 8 characters long\./)).toBeTruthy();
  });
});
