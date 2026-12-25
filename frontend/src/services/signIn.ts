import api from './api';

export interface User {
  id: number;
  email: string;
  full_name: string | null;
  is_active: boolean;
  is_superuser: boolean;
}

export async function fetchUser(token: string): Promise<User> {
  const response = await api.get('/api/users/me/dashboard', {
    ownAuth: true,
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.data.user;
}

export async function signIn(email: string, password: string): Promise<{ token: string; user: User }> {
  // OAuth2 expects 'username' for email
  const form = new URLSearchParams({ username: email, password });
  const response = await api.post('/auth/login', form, {
    ownAuth: true,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  const token: string = response.data.access_token;
  return { token, user: await fetchUser(token) };
}

/** Ends every session of the user on the server. */
export async function signOut(token: string): Promise<void> {
  await api.post('/auth/logout', null, { ownAuth: true, headers: { Authorization: `Bearer ${token}` } });
}
