export interface AuthStatus {
  mustChange: boolean;
  initialPassword: string | null;
}

export interface LoginResponse {
  ok: boolean;
  mustChange: boolean;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface MeResponse {
  ok: boolean;
  mustChange: boolean;
}
