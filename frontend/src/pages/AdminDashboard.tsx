import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { usePageTitle } from '../hooks/usePageTitle';
import { useStepInLink } from '../hooks/useStepInLink';
import api from '../services/api';
import { apiErrorText } from '../lib/processing';
import {
  Users,
  ShieldAlert,
  ShieldCheck,
  UserX,
  UserCheck,
  Search,
  KeyRound,
  Trash2,
  FolderLock,
  Plus,
  Layers,
  ScrollText,
  UserCog,
} from 'lucide-react';

interface AdminUser {
  id: number;
  email: string;
  full_name: string | null;
  is_active: boolean;
  is_superuser: boolean;
  external_principal?: string | null;
}

interface PathGrant {
  id: number;
  grant_uuid: string;
  user_id: number | null;
  group_id: number | null;
  user_email: string | null;
  group_name: string | null;
  root_path: string;
  display_name: string | null;
  root_kind: string;
  can_browse: boolean;
  can_read: boolean;
  can_create: boolean;
  can_write: boolean;
  can_delete: boolean;
  allow_project_root: boolean;
  is_default_workspace: boolean;
  is_active: boolean;
  revoked_at: string | null;
  notes: string | null;
}

interface PathGroup {
  id: number;
  name: string;
  description: string | null;
  external_group_id: string | null;
  members: Array<{ id: number; email: string; full_name: string | null }>;
}

interface PathAuditEvent {
  id: number;
  created_at: string | null;
  actor_user_id: number | null;
  subject_user_id: number | null;
  event_type: string;
  path: string | null;
  capability: string | null;
  decision: string;
  reason: string | null;
}

const ADMIN_TABS = ['users', 'grants', 'groups', 'audit'] as const;

const ROOT_KINDS = ['workspace', 'home', 'archive', 'shared', 'public', 'scratch'] as const;

const AdminDashboard: React.FC = () => {
  usePageTitle('Administration');
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useStepInLink(ADMIN_TABS, 'users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [grants, setGrants] = useState<PathGrant[]>([]);
  const [groups, setGroups] = useState<PathGroup[]>([]);
  const [auditEvents, setAuditEvents] = useState<PathAuditEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  // New grant form state
  const [grantTargetType, setGrantTargetType] = useState<'user' | 'group'>('user');
  const [grantTargetId, setGrantTargetId] = useState<string>('');
  const [grantRootPath, setGrantRootPath] = useState('');
  const [grantDisplayName, setGrantDisplayName] = useState('');
  const [grantRootKind, setGrantRootKind] = useState<string>('workspace');
  const [grantCaps, setGrantCaps] = useState({
    can_browse: true,
    can_read: true,
    can_create: true,
    can_write: true,
    can_delete: true,
    allow_project_root: true,
    is_default_workspace: false,
  });

  // New group form state
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [memberSelectByGroup, setMemberSelectByGroup] = useState<Record<number, string>>({});

  // Audit filter
  const [auditDecisionFilter, setAuditDecisionFilter] = useState<string>('');

  const fetchUsers = async () => {
    const response = await api.get<AdminUser[]>('/api/admin/users');
    setUsers(response.data);
  };

  const fetchGrants = async () => {
    const response = await api.get<PathGrant[]>('/api/admin/grants', {
      params: { include_inactive: true },
    });
    setGrants(response.data);
  };

  const fetchGroups = async () => {
    const response = await api.get<PathGroup[]>('/api/admin/groups');
    setGroups(response.data);
  };

  const fetchAudit = async (decision?: string) => {
    const response = await api.get<PathAuditEvent[]>('/api/admin/audit/paths', {
      params: decision ? { decision, limit: 150 } : { limit: 150 },
    });
    setAuditEvents(response.data);
  };

  useEffect(() => {
    const loadInitial = async () => {
      try {
        await Promise.all([fetchUsers(), fetchGrants(), fetchGroups()]);
      } catch (err) {
        setError('Failed to load administration data.');
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    };
    loadInitial();
  }, []);

  useEffect(() => {
    if (activeTab === 'audit') {
      fetchAudit(auditDecisionFilter).catch(err => console.error(err));
    }
  }, [activeTab, auditDecisionFilter]);

  const toggleUserStatus = async (targetId: number, field: 'is_active' | 'is_superuser', currentValue: boolean) => {
    try {
      const payload = { [field]: !currentValue };
      await api.put(`/api/admin/users/${targetId}/status`, payload);
      setUsers(users.map(u => (u.id === targetId ? { ...u, ...payload } : u)));
    } catch (err) {
      alert(apiErrorText(err, 'Failed to update user status'));
    }
  };

  const editPrincipal = async (target: AdminUser) => {
    const nextVal = window.prompt(
      `External principal for ${target.email} (leave empty to clear):`,
      target.external_principal || ''
    );
    if (nextVal === null) return;
    try {
      const response = await api.patch<AdminUser>(`/api/admin/users/${target.id}/principal`, {
        external_principal: nextVal.trim() || null,
      });
      setUsers(users.map(u => (u.id === target.id ? response.data : u)));
    } catch (err) {
      alert(apiErrorText(err, 'Failed to update external principal'));
    }
  };

  const deleteUser = async (targetId: number) => {
    if (!window.confirm('Are you sure you want to PERMANENTLY delete this user? This action cannot be undone.')) return;

    try {
      await api.delete(`/api/admin/users/${targetId}`);
      setUsers(users.filter(u => u.id !== targetId));
    } catch (err) {
      alert(apiErrorText(err, 'Failed to delete user'));
    }
  };

  const changePassword = async (targetId: number) => {
    const newPassword = window.prompt('Enter new password for this user:');
    if (!newPassword) return;

    try {
      await api.put(`/api/admin/users/${targetId}/password`, { new_password: newPassword });
      alert('Password changed successfully.');
    } catch (err) {
      alert(apiErrorText(err, 'Failed to change password'));
    }
  };

  const handleCreateGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!grantTargetId || !grantRootPath.trim()) return;
    try {
      await api.post('/api/admin/grants', {
        user_id: grantTargetType === 'user' ? Number(grantTargetId) : null,
        group_id: grantTargetType === 'group' ? Number(grantTargetId) : null,
        root_path: grantRootPath.trim(),
        display_name: grantDisplayName.trim() || null,
        root_kind: grantRootKind,
        ...grantCaps,
      });
      setGrantRootPath('');
      setGrantDisplayName('');
      await fetchGrants();
    } catch (err) {
      setError(apiErrorText(err, 'Failed to create path grant'));
    }
  };

  const handleRevokeGrant = async (grantUuid: string) => {
    if (!window.confirm('Revoke this path grant immediately? Active and queued access to this root will be denied.')) {
      return;
    }
    try {
      await api.delete(`/api/admin/grants/${grantUuid}`);
      await fetchGrants();
    } catch (err) {
      setError(apiErrorText(err, 'Failed to revoke path grant'));
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!newGroupName.trim()) return;
    try {
      await api.post('/api/admin/groups', {
        name: newGroupName.trim(),
        description: newGroupDesc.trim() || null,
      });
      setNewGroupName('');
      setNewGroupDesc('');
      await fetchGroups();
    } catch (err) {
      setError(apiErrorText(err, 'Failed to create group'));
    }
  };

  const handleDeleteGroup = async (groupId: number) => {
    if (!window.confirm('Delete this group and all its associated path grants?')) return;
    try {
      await api.delete(`/api/admin/groups/${groupId}`);
      await Promise.all([fetchGroups(), fetchGrants()]);
    } catch (err) {
      setError(apiErrorText(err, 'Failed to delete group'));
    }
  };

  const handleAddMember = async (groupId: number) => {
    const uid = memberSelectByGroup[groupId];
    if (!uid) return;
    try {
      await api.post(`/api/admin/groups/${groupId}/members/${uid}`);
      setMemberSelectByGroup(prev => ({ ...prev, [groupId]: '' }));
      await fetchGroups();
    } catch (err) {
      setError(apiErrorText(err, 'Failed to add member'));
    }
  };

  const handleRemoveMember = async (groupId: number, userId: number) => {
    try {
      await api.delete(`/api/admin/groups/${groupId}/members/${userId}`);
      await fetchGroups();
    } catch (err) {
      setError(apiErrorText(err, 'Failed to remove member'));
    }
  };

  const filteredUsers = users.filter(
    u =>
      u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.full_name && u.full_name.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (u.external_principal && u.external_principal.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const formatAuditUser = (id: number | null) => {
    if (id === null || id === undefined) return '—';
    const match = users.find((u) => u.id === id);
    return match ? match.email : `#${id}`;
  };

  if (isLoading) {
    return (
      <div className="min-h-[60vh] bg-slate-50 dark:bg-slate-900 flex items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 dark:border-indigo-500"></div>
      </div>
    );
  }

  return (
    <div className="bg-slate-50 dark:bg-slate-900 transition-colors duration-200">
      {/* Main Content (unified single shell header lives in Layout.tsx) */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <div className="flex lg:flex-row flex-col lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Platform Administration</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              Manage accounts, per-user path grants, lab groups, and filesystem audit history.
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-white dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700 shadow-sm overflow-x-auto shrink-0">
            {(
              [
                { id: 'users', label: 'Users', icon: Users },
                { id: 'grants', label: 'Path Grants', icon: FolderLock },
                { id: 'groups', label: 'Groups', icon: Layers },
                { id: 'audit', label: 'Audit Log', icon: ScrollText },
              ] as const
            ).map(tab => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-blue-600 dark:bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-500 p-4 rounded-xl border border-red-200 dark:border-red-500/50 flex items-start justify-between">
            <div className="flex-1">{error}</div>
            <button onClick={() => setError('')} className="ml-4 text-xs underline">
              Dismiss
            </button>
          </div>
        )}

        {/* USERS TAB */}
        {activeTab === 'users' && (
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden transition-colors duration-200">
            <div className="p-4 border-b border-slate-100 dark:border-slate-700/50 bg-slate-50/50 dark:bg-slate-800/50 flex justify-between items-center transition-colors">
              <div className="relative max-w-sm w-full">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Search className="h-4 w-4 text-slate-900 dark:text-slate-200" />
                </div>
                <input
                  type="text"
                  placeholder="Search users by name, email, or principal..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="w-full pl-10 px-4 py-2 bg-white dark:bg-slate-900/50 border border-slate-200 dark:border-slate-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:focus:ring-indigo-500/50 focus:border-indigo-500 transition-all text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500"
                />
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900/60 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 shadow-sm transition-colors tabular-nums">
                <Users className="w-4 h-4 text-blue-600 dark:text-indigo-400" />
                <span className="font-semibold text-slate-900 dark:text-white">{filteredUsers.length}</span>
                <span>{filteredUsers.length === 1 ? 'User' : 'Users'}</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-200 font-medium transition-colors">
                  <tr>
                    <th scope="col" className="px-6 py-4">User</th>
                    <th scope="col" className="px-6 py-4">Principal</th>
                    <th scope="col" className="px-6 py-4">Status</th>
                    <th scope="col" className="px-6 py-4">Role</th>
                    <th scope="col" className="px-6 py-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                  {filteredUsers.map(u => (
                    <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/30 transition-colors group">
                      <td className="px-6 py-4">
                        <div className="flex items-center">
                          <div className="h-10 w-10 rounded-full bg-gradient-to-br from-indigo-100 to-purple-100 dark:from-indigo-900 dark:to-purple-900 flex items-center justify-center text-indigo-800 dark:text-indigo-500 font-semibold ring-2 ring-white dark:ring-slate-800 shadow-sm transition-colors">
                            {u.full_name ? u.full_name.charAt(0).toUpperCase() : u.email.charAt(0).toUpperCase()}
                          </div>
                          <div className="ml-4">
                            <div className="font-medium text-slate-900 dark:text-white">{u.full_name || 'No Name Provided'}</div>
                            <div className="text-slate-900 dark:text-slate-200 max-w-[200px] truncate">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="font-mono text-xs text-slate-900 dark:text-slate-200">
                          {u.external_principal || '—'}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        {u.is_active ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-500 border border-emerald-200/60 dark:border-emerald-500/30 shadow-sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5 animate-pulse"></span>
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500 mr-1.5"></span>
                            Inactive
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        {u.is_superuser ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-50 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-500 border border-indigo-200/60 dark:border-indigo-500/30 shadow-sm">
                            <ShieldCheck className="w-3 h-3 mr-1" />
                            Admin
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-sm">
                            <Users className="w-3 h-3 mr-1" />
                            User
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right space-x-2">
                        <button
                          onClick={() => editPrincipal(u)}
                          className="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-50 dark:bg-slate-900/30 text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-all"
                          title="Set external principal"
                        >
                          <UserCog className="w-3.5 h-3.5 mr-1" /> Principal
                        </button>

                        {u.id !== user?.id && (
                          <button
                            onClick={() => toggleUserStatus(u.id, 'is_superuser', u.is_superuser)}
                            className={`inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                              u.is_superuser
                                ? 'bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200/60 dark:border-amber-500/30'
                                : 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-500 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/60 dark:border-indigo-500/30'
                            }`}
                          >
                            {u.is_superuser ? (
                              <>
                                <ShieldAlert className="w-3.5 h-3.5 mr-1" /> Revoke Admin
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="w-3.5 h-3.5 mr-1" /> Make Admin
                              </>
                            )}
                          </button>
                        )}

                        {u.id !== user?.id && (
                          <button
                            onClick={() => toggleUserStatus(u.id, 'is_active', u.is_active)}
                            className={`inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                              u.is_active
                                ? 'bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-500 hover:bg-red-100 dark:hover:bg-red-900/50 border border-red-200/60 dark:border-red-500/30'
                                : 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-500 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200/60 dark:border-emerald-500/30'
                            }`}
                          >
                            {u.is_active ? (
                              <>
                                <UserX className="w-3.5 h-3.5 mr-1" /> Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5 mr-1" /> Activate
                              </>
                            )}
                          </button>
                        )}

                        <button
                          onClick={() => changePassword(u.id)}
                          className="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-50 dark:bg-slate-900/30 text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 shadow-sm transition-all"
                          title="Change Password"
                        >
                          <KeyRound className="w-3.5 h-3.5 mr-1" /> Password
                        </button>

                        {u.id !== user?.id && (
                          <button
                            onClick={() => deleteUser(u.id)}
                            className="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-50/50 dark:bg-red-950/20 text-red-700 dark:text-red-500 hover:bg-red-100 dark:hover:bg-red-900/40 border border-red-200/50 dark:border-red-900/30 transition-all"
                            title="Delete User"
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-slate-900 dark:text-slate-200">
                        <Users className="w-8 h-8 text-slate-900 dark:text-slate-200 mx-auto mb-3" />
                        <p>No users found matching "{searchTerm}"</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* PATH GRANTS TAB */}
        {activeTab === 'grants' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateGrant}
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 space-y-4"
            >
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-5 h-5 text-indigo-800 dark:text-indigo-500" />
                Grant Filesystem Root
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">
                    Subject Type
                  </label>
                  <select
                    value={grantTargetType}
                    onChange={e => {
                      setGrantTargetType(e.target.value as 'user' | 'group');
                      setGrantTargetId('');
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="user">User</option>
                    <option value="group">Group</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">
                    {grantTargetType === 'user' ? 'User' : 'Group'}
                  </label>
                  <select
                    required
                    value={grantTargetId}
                    onChange={e => setGrantTargetId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="">Select {grantTargetType}...</option>
                    {grantTargetType === 'user'
                      ? users.map(u => (
                          <option key={u.id} value={u.id}>
                            {u.email}
                          </option>
                        ))
                      : groups.map(g => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">
                    Root Kind
                  </label>
                  <select
                    value={grantRootKind}
                    onChange={e => {
                      const nextKind = e.target.value;
                      setGrantRootKind(nextKind);
                      if (nextKind === 'public') {
                        setGrantCaps({
                          can_browse: true,
                          can_read: true,
                          can_create: false,
                          can_write: false,
                          can_delete: false,
                          allow_project_root: false,
                          is_default_workspace: false,
                        });
                      } else if (nextKind === 'scratch') {
                        setGrantCaps(c => ({ ...c, allow_project_root: false, is_default_workspace: false }));
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  >
                    {ROOT_KINDS.map(kind => (
                      <option key={kind} value={kind}>
                        {kind}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">
                    Display Label (optional)
                  </label>
                  <input
                    type="text"
                    value={grantDisplayName}
                    onChange={e => setGrantDisplayName(e.target.value)}
                    placeholder="e.g., My Workspace"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">
                  Canonical Absolute Root Path
                </label>
                <input
                  type="text"
                  required
                  value={grantRootPath}
                  onChange={e => setGrantRootPath(e.target.value)}
                  placeholder="/home/alice/resoflow_workspace"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex flex-wrap gap-4 items-center text-sm text-slate-900 dark:text-slate-200">
                {(
                  [
                    ['can_browse', 'Browse'],
                    ['can_read', 'Read'],
                    ['can_create', 'Create'],
                    ['can_write', 'Write'],
                    ['can_delete', 'Delete'],
                    ['allow_project_root', 'Allow Projects'],
                    ['is_default_workspace', 'Default Workspace'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={grantCaps[key]}
                      disabled={
                        (key === 'is_default_workspace' &&
                          (grantTargetType === 'group' || grantRootKind === 'scratch' || grantRootKind === 'public')) ||
                        (key === 'allow_project_root' && (grantRootKind === 'scratch' || grantRootKind === 'public'))
                      }
                      onChange={e => setGrantCaps(prev => ({ ...prev, [key]: e.target.checked }))}
                    />
                    <span>{label}</span>
                  </label>
                ))}

                <button
                  type="submit"
                  className="ml-auto px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
                >
                  Create Grant
                </button>
              </div>
            </form>

            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 font-semibold uppercase tracking-wider">
                  <tr>
                    <th scope="col" className="px-4 py-3 whitespace-nowrap">Subject</th>
                    <th scope="col" className="px-4 py-3 whitespace-nowrap">Root Path</th>
                    <th scope="col" className="px-4 py-3 whitespace-nowrap">Kind</th>
                    <th scope="col" className="px-4 py-3 whitespace-nowrap">Capabilities</th>
                    <th scope="col" className="px-4 py-3 whitespace-nowrap">State</th>
                    <th scope="col" className="px-4 py-3 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                  {grants.map(g => {
                    const capList = [
                      g.can_browse && 'browse',
                      g.can_read && 'read',
                      g.can_create && 'create',
                      g.can_write && 'write',
                      g.can_delete && 'delete',
                      g.allow_project_root && 'projects',
                    ].filter(Boolean) as string[];
                    return (
                    <tr key={g.grant_uuid} className="text-slate-900 dark:text-slate-200 hover:bg-slate-50/70 dark:hover:bg-slate-700/30 transition-colors">
                      <td className="px-4 py-3 font-medium whitespace-nowrap">
                        {g.user_email ? `User: ${g.user_email}` : `Group: ${g.group_name}`}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs break-all max-w-[260px]" title={g.root_path}>
                        {g.root_path}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[11px]">
                          {g.root_kind}
                          {g.is_default_workspace ? ' (default)' : ''}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1 max-w-[240px]">
                          {capList.map(cap => (
                            <span
                              key={cap}
                              className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-700 dark:text-slate-300"
                            >
                              {cap}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {g.is_active && !g.revoked_at ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            Revoked
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {g.is_active && !g.revoked_at && (
                          <button
                            onClick={() => handleRevokeGrant(g.grant_uuid)}
                            className="px-2.5 py-1 rounded-lg text-xs font-medium bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 transition-colors"
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  );})}
                  {grants.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-6 py-10 text-center text-slate-600 dark:text-slate-300">
                        No path grants configured yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* GROUPS TAB */}
        {activeTab === 'groups' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateGroup}
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 flex flex-wrap gap-4 items-end"
            >
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">Group Name</label>
                <input
                  type="text"
                  required
                  value={newGroupName}
                  onChange={e => setNewGroupName(e.target.value)}
                  placeholder="e.g., nmr-lab-a"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex-1 min-w-[240px]">
                <label className="block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1">Description</label>
                <input
                  type="text"
                  value={newGroupDesc}
                  onChange={e => setNewGroupDesc(e.target.value)}
                  placeholder="Shared group folder access"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
              >
                Create Group
              </button>
            </form>

            {groups.length === 0 ? (
              <div className="bg-white dark:bg-slate-800 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 p-10 text-center">
                <Layers className="w-8 h-8 text-slate-500 dark:text-slate-400 mx-auto mb-2.5" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">No lab groups yet</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-md mx-auto">
                  Create a lab group above to share filesystem roots across multiple researchers.
                </p>
              </div>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {groups.map(g => (
                <div
                  key={g.id}
                  className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-3"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-900 dark:text-white">{g.name}</h3>
                      {g.description && <p className="text-xs text-slate-900 dark:text-slate-200">{g.description}</p>}
                    </div>
                    <button
                      onClick={() => handleDeleteGroup(g.id)}
                      className="text-xs text-red-700 dark:text-red-500 hover:underline"
                    >
                      Delete
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {g.members.map(m => (
                      <span
                        key={m.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-slate-200"
                      >
                        {m.email}
                        <button
                          onClick={() => handleRemoveMember(g.id, m.id)}
                          className="text-red-700 dark:text-red-500 hover:font-bold"
                          title="Remove from group"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    {g.members.length === 0 && (
                      <span className="text-xs text-slate-900 dark:text-slate-200">No members yet</span>
                    )}
                  </div>

                  <div className="flex gap-2 pt-2">
                    <select
                      value={memberSelectByGroup[g.id] || ''}
                      onChange={e => setMemberSelectByGroup(prev => ({ ...prev, [g.id]: e.target.value }))}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="">Add user...</option>
                      {users
                        .filter(u => !g.members.some(m => m.id === u.id))
                        .map(u => (
                          <option key={u.id} value={u.id}>
                            {u.email}
                          </option>
                        ))}
                    </select>
                    <button
                      onClick={() => handleAddMember(g.id)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium"
                    >
                      Add
                    </button>
                  </div>
                </div>
              ))}
            </div>
            )}
          </div>
        )}

        {/* AUDIT LOG TAB */}
        {activeTab === 'audit' && (
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-900 dark:text-white">
                Path Grant & Access Denial Audit Trail
              </span>
              <select
                value={auditDecisionFilter}
                onChange={e => setAuditDecisionFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
              >
                <option value="">All decisions</option>
                <option value="deny">Denials only</option>
                <option value="mutated">Mutations only</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs whitespace-nowrap">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-200 font-medium">
                  <tr>
                    <th scope="col" className="px-4 py-3">Timestamp</th>
                    <th scope="col" className="px-4 py-3">Event</th>
                    <th scope="col" className="px-4 py-3">Decision</th>
                    <th scope="col" className="px-4 py-3">Actor / Subject</th>
                    <th scope="col" className="px-4 py-3">Path</th>
                    <th scope="col" className="px-4 py-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50 text-slate-900 dark:text-slate-200">
                  {auditEvents.map(ev => (
                    <tr key={ev.id}>
                      <td className="px-4 py-2.5 font-mono">
                        {ev.created_at ? new Date(ev.created_at).toLocaleString() : '—'}
                      </td>
                      <td className="px-4 py-2.5">{ev.event_type}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded font-medium ${
                            ev.decision === 'deny'
                              ? 'bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-500'
                              : 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-500'
                          }`}
                        >
                          {ev.decision}
                        </span>
                      </td>
                      <td
                        className="px-4 py-2.5 font-mono"
                        title={`Actor ID: ${ev.actor_user_id ?? '—'}, Subject ID: ${ev.subject_user_id ?? '—'}`}
                      >
                        {formatAuditUser(ev.actor_user_id)} → {formatAuditUser(ev.subject_user_id)}
                      </td>
                      <td className="px-4 py-2.5 font-mono max-w-[320px] truncate">{ev.path || '—'}</td>
                      <td className="px-4 py-2.5">{ev.reason || ev.capability || '—'}</td>
                    </tr>
                  ))}
                  {auditEvents.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-900 dark:text-slate-200">
                        No audit events recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;
