import type { AuthStatus, LoginResponse, MeResponse } from "@dbhub/types";

export type { AuthStatus } from "@dbhub/types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, credentials: "include", ...init });
  if (!r.ok) {
    const body = await r.json().catch(() => ({} as any));
    throw new Error((body as any).error ?? `request failed: ${r.status}`);
  }
  return r.json();
}

export const authApi = {
  status: () => req<AuthStatus>("/api/auth/status"),
  me: () => req<MeResponse>("/api/auth/me"),
  login: (password: string) => req<LoginResponse>("/api/auth/login", { method: "POST", body: JSON.stringify({ password }) }),
  logout: () => req<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  changePassword: (currentPassword: string, newPassword: string) =>
    req<{ ok: boolean; mustChange: boolean }>("/api/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) }),
};
