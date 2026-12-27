// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, invalid, refused } from '../testing/fakeServer';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, full_name: 'Ada Admin' }, logout: vi.fn() }) }));
vi.mock('../components/ThemeToggle', () => ({ ThemeToggle: () => null }));

import AdminDashboard from './AdminDashboard';

const account = (id: number, email: string, over = {}) => ({
  id, email, full_name: null, is_active: true, is_superuser: false, external_principal: null, ...over,
});
const grant = (over = {}) => ({
  grant_uuid: 'g1', user_email: 'ben@example.org', root_path: '/home/ben', root_kind: 'workspace',
  can_browse: true, can_read: true, is_active: true, revoked_at: null, ...over,
});

let users: ReturnType<typeof account>[];
let grants: unknown[];
let groups: unknown[];

async function open(tab?: 'Path Grants' | 'Groups' | 'Audit Log') {
  render(<AdminDashboard />, { wrapper: MemoryRouter });
  await screen.findByText('ben@example.org');
  if (tab) fireEvent.click(screen.getByRole('button', { name: tab }));
}
const row = (text: string) => within(screen.getByText(text).closest('tr')!);
const button = (inRow: ReturnType<typeof row>, name: string) => inRow.queryByRole('button', { name });

beforeEach(() => {
  users = [account(1, 'ada@example.org', { is_superuser: true }), account(2, 'ben@example.org', { is_active: false })];
  grants = [grant()];
  groups = [{ id: 5, name: 'nmr-lab', description: '', members: [{ id: 1, email: 'ada@example.org' }] }];
  server.get.mockReset().mockImplementation(
    answers({
      '/admin/users': () => users,
      '/admin/grants': () => grants,
      '/admin/groups': () => groups,
      '/audit/paths': [
        { id: 1, event_type: 'path_access', decision: 'deny', path: '/etc/shadow', reason: 'outside of all grants' },
      ],
    }),
  );
  for (const method of ['post', 'put', 'patch', 'delete'] as const) server[method].mockReset().mockResolvedValue({ data: {} });
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('admin page: users', () => {
  it('activates a waiting account', async () => {
    await open();
    fireEvent.click(button(row('ben@example.org'), 'Activate')!);
    await waitFor(() => expect(button(row('ben@example.org'), 'Deactivate')).toBeTruthy());
    expect(server.put).toHaveBeenCalledWith('/api/admin/users/2/status', { is_active: true });
  });

  it('leaves the role as it was when the server refuses to change it', async () => {
    server.put.mockRejectedValue(refused('The last administrator cannot be removed.', 400));
    await open();
    fireEvent.click(button(row('ben@example.org'), 'Make Admin')!);
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith('The last administrator cannot be removed.'));
    expect(button(row('ben@example.org'), 'Make Admin')).toBeTruthy();
  });

  it('does not let administrators lock themselves out', async () => {
    await open();
    for (const name of ['Revoke Admin', 'Deactivate', 'Delete']) expect(button(row('ada@example.org'), name)).toBeNull();
    expect(button(row('ada@example.org'), 'Password')).toBeTruthy();
  });

  it('deletes an account only after a question', async () => {
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await open();
    fireEvent.click(button(row('ben@example.org'), 'Delete')!);
    expect(server.delete).not.toHaveBeenCalled();
    fireEvent.click(button(row('ben@example.org'), 'Delete')!);
    await waitFor(() => expect(screen.queryByText('ben@example.org')).toBeNull());
    expect(server.delete).toHaveBeenCalledWith('/api/admin/users/2');
  });

  it('sets a new password, or explains why it is not accepted', async () => {
    vi.spyOn(window, 'prompt').mockReturnValueOnce('short').mockReturnValueOnce('test-password');
    server.put.mockRejectedValueOnce(invalid('new_password', 'Password must be at least 8 characters long.'));
    await open();
    fireEvent.click(button(row('ben@example.org'), 'Password')!);
    await waitFor(() =>
      expect(window.alert).toHaveBeenLastCalledWith(expect.stringContaining('Password must be at least 8 characters long.')),
    );
    fireEvent.click(button(row('ben@example.org'), 'Password')!);
    await waitFor(() => expect(window.alert).toHaveBeenLastCalledWith('Password changed successfully.'));
    expect(server.put).toHaveBeenLastCalledWith('/api/admin/users/2/password', { new_password: 'test-password' });
  });

  it('finds accounts by name or e-mail', async () => {
    await open();
    fireEvent.change(screen.getByPlaceholderText(/Search users/), { target: { value: 'BEN' } });
    expect(screen.queryByText('ada@example.org')).toBeNull();
    expect(screen.getByText('ben@example.org')).toBeTruthy();
  });
});

describe('admin page: folders', () => {
  const choose = (current: string, value: string) => fireEvent.change(screen.getByDisplayValue(current), { target: { value } });

  it('grants a folder with the ticked rights only', async () => {
    grants = [];
    await open('Path Grants');
    expect(screen.getByText('No path grants configured yet.')).toBeTruthy();
    choose('Select user...', '2');
    fireEvent.change(screen.getByPlaceholderText('/home/alice/resoflow_workspace'), { target: { value: ' /home/ben ' } });
    fireEvent.click(screen.getByLabelText('Delete'));
    grants = [grant()];
    fireEvent.click(screen.getByRole('button', { name: 'Create Grant' }));
    expect(await screen.findByText('/home/ben')).toBeTruthy();
    expect(server.post).toHaveBeenCalledWith('/api/admin/grants', {
      user_id: 2,
      group_id: null,
      root_path: '/home/ben',
      display_name: null,
      root_kind: 'workspace',
      can_browse: true,
      can_read: true,
      can_create: true,
      can_write: true,
      can_delete: false,
      allow_project_root: true,
      is_default_workspace: false,
    });
  });

  it('makes a public folder read-only', async () => {
    await open('Path Grants');
    choose('User', 'group');
    choose('Select group...', '5');
    choose('workspace', 'public');
    fireEvent.change(screen.getByPlaceholderText('/home/alice/resoflow_workspace'), { target: { value: '/srv/public' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Grant' }));
    await waitFor(() =>
      expect(server.post).toHaveBeenCalledWith(
        '/api/admin/grants',
        expect.objectContaining({
          user_id: null, group_id: 5, root_kind: 'public',
          can_browse: true, can_read: true, can_create: false, can_write: false, can_delete: false, allow_project_root: false,
        }),
      ),
    );
  });

  it('explains a folder that is not accepted', async () => {
    server.post.mockRejectedValue(invalid('root_path', 'The path must be absolute.'));
    await open('Path Grants');
    choose('Select user...', '2');
    fireEvent.change(screen.getByPlaceholderText('/home/alice/resoflow_workspace'), { target: { value: 'ben' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Grant' }));
    expect(await screen.findByText(/The path must be absolute\./)).toBeTruthy();
  });

  it('revokes a grant after a question', async () => {
    await open('Path Grants');
    grants = [grant({ is_active: false })];
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText('Revoked')).toBeTruthy();
    expect(window.confirm).toHaveBeenCalled();
    expect(server.delete).toHaveBeenCalledWith('/api/admin/grants/g1');
  });
});

describe('admin page: groups and audit log', () => {
  it('adds and removes members', async () => {
    await open('Groups');
    fireEvent.change(screen.getByDisplayValue('Add user...'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(server.post).toHaveBeenCalledWith('/api/admin/groups/5/members/2'));
    fireEvent.click(screen.getByTitle('Remove from group'));
    await waitFor(() => expect(server.delete).toHaveBeenCalledWith('/api/admin/groups/5/members/1'));
  });

  it('shows refused access and filters by decision', async () => {
    await open('Audit Log');
    expect(await screen.findByText('/etc/shadow')).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue('All decisions'), { target: { value: 'deny' } });
    await waitFor(() =>
      expect(server.get).toHaveBeenLastCalledWith('/api/admin/audit/paths', { params: { decision: 'deny', limit: 150 } }),
    );
  });


  it('opens from its link', async () => {
    window.history.replaceState(null, '', '/admin?tab=audit');
    render(<AdminDashboard />, { wrapper: MemoryRouter });
    expect(await screen.findByText('/etc/shadow')).toBeTruthy();
  });
});
