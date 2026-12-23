import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { StorageMode } from '../services/inventoryRepository.ts';
import type { AuthUserProfile } from '../services/supabaseClient.ts';

export type AuthStatus = 'sandbox';

export interface AuthApi {
  readonly supabaseConfigured: false;
  readonly status: AuthStatus;
  readonly storageMode: StorageMode;
  readonly user: AuthUserProfile | null;
}

const DEMO_AUTH_VALUE: AuthApi = {
  supabaseConfigured: false,
  status: 'sandbox',
  storageMode: 'local',
  user: null,
};

const AuthContext = createContext<AuthApi>(DEMO_AUTH_VALUE);

export function useAuth(): AuthApi {
  return useContext(AuthContext);
}

/**
 * Provider Demo Mode murni untuk versi kompetisi AXIS 2026:
 * langsung membuka Dashboard tanpa login, registrasi, atau sesi Supabase Auth.
 * Pergantian persona dilakukan melalui simulasi Role Switcher di `RoleContext`.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const api = useMemo<AuthApi>(() => DEMO_AUTH_VALUE, []);
  return <AuthContext value={api}>{children}</AuthContext>;
}
