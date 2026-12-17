import { apiFetch, getToken, setToken, clearToken } from './api';

export interface CurrentUser {
  username: string;
  role: string;
  isGuest: boolean;
  // Effective feature permissions from the backend (admins get all).
  permissions: string[];
}

export function isLoggedIn(): boolean {
  return !!getToken();
}

export function logout(): void {
  clearToken();
}

export async function login(username: string, password: string): Promise<void> {
  const { token } = await apiFetch<{ token: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setToken(token);
}

// Everyone who clicks "Continue as guest" shares one single "guest"
// account (see backend authentication.controller.ts) — no password needed.
export async function guestLogin(): Promise<void> {
  const { token } = await apiFetch<{ token: string }>('/auth/guest', { method: 'POST' });
  setToken(token);
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await apiFetch('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function fetchMe(): Promise<CurrentUser> {
  return apiFetch<CurrentUser>('/user/me');
}

// Admin-only — backend rejects this with 403 for non-admins.
export async function createUser(username: string, password: string): Promise<void> {
  await apiFetch('/user', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export interface AdminUser {
  id: string;
  username: string;
  role: string;
  permissions: string[];
}

// Admin-only: accounts with their granted permissions.
export async function listUsersWithPermissions(): Promise<AdminUser[]> {
  return apiFetch<AdminUser[]>('/user/admin');
}

export async function setUserPermissions(id: string, permissions: string[]): Promise<AdminUser> {
  return apiFetch<AdminUser>(`/user/${encodeURIComponent(id)}/permissions`, {
    method: 'PUT',
    body: JSON.stringify({ permissions }),
  });
}
