// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ChangePasswordModal from './ChangePasswordModal';

const { post, login } = vi.hoisted(() => ({ post: vi.fn(), login: vi.fn() }));
vi.mock('../services/api', () => ({ default: { post } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ login }) }));

const fill = (current: string, next: string, repeat = next) => {
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: current } });
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: next } });
  fireEvent.change(screen.getByLabelText('Repeat new password'), { target: { value: repeat } });
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
};

beforeEach(() => {
  post.mockReset();
  login.mockReset();
  render(<ChangePasswordModal onClose={() => {}} />);
});
afterEach(cleanup);

describe('ChangePasswordModal', () => {
  it('stores the new token, since the old one is revoked', async () => {
    post.mockResolvedValue({ data: { access_token: 'fresh' } });
    fill('old-password', 'new-password');
    expect((await screen.findByRole('status')).textContent).toContain('Password changed');
    expect(post).toHaveBeenCalledWith('/auth/change-password', {
      current_password: 'old-password',
      new_password: 'new-password',
    });
    expect(login).toHaveBeenCalledWith('fresh');
  });

  it('does not send a mismatched or short password', async () => {
    fill('old-password', 'new-password', 'other-password');
    expect((await screen.findByRole('alert')).textContent).toContain('do not match');
    fill('old-password', 'short');
    expect((await screen.findByRole('alert')).textContent).toContain('at least 8');
    expect(post).not.toHaveBeenCalled();
  });

  it('shows why the server refused', async () => {
    post.mockRejectedValue({ response: { data: { detail: 'Current password is incorrect' } } });
    fill('bad', 'new-password');
    expect((await screen.findByRole('alert')).textContent).toBe('Current password is incorrect');
    expect(login).not.toHaveBeenCalled();
  });
});
