import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { userRoleToDbRole, type DbRole } from '../services/supabaseClient.ts';
import type { ActorRoleLabel } from '../types/inventory.ts';
import type { UserRole, ViewId } from '../types/ui.ts';
import { useAuth } from './AuthContext.tsx';

const ROLE_STORAGE_KEY = 'lajustok_role_v1';

export interface RolePermissions {
  readonly id: UserRole;
  readonly dbRole: DbRole;
  readonly label: ActorRoleLabel;
  readonly displayMode: string;
  readonly actorName: string;
  readonly switchToast: string;
  readonly allowedViews: readonly ViewId[];
  readonly defaultView: ViewId;
  readonly canViewFinancials: boolean;
  readonly canViewCogs: boolean;
  readonly canManageCatalog: boolean;
  readonly canAccessBackup: boolean;
  readonly canResetDemo: boolean;
}

export const ROLE_MATRIX: Record<UserRole, RolePermissions> = {
  ADMIN: {
    id: 'ADMIN',
    dbRole: 'pemilik',
    label: 'Pemilik',
    displayMode: 'Mode: Pemilik',
    actorName: 'Pemilik (Demo)',
    switchToast: 'Beralih ke Mode Pemilik — Akses penuh seluruh modul & metrik finansial.',
    allowedViews: ['dashboard', 'katalog', 'stok-masuk', 'kasir', 'kartu-stok'],
    defaultView: 'dashboard',
    canViewFinancials: true,
    canViewCogs: true,
    canManageCatalog: true,
    canAccessBackup: true,
    canResetDemo: true,
  },
  KASIR: {
    id: 'KASIR',
    dbRole: 'kasir',
    label: 'Kasir',
    displayMode: 'Mode: Kasir',
    actorName: 'Kasir (Demo)',
    switchToast: 'Beralih ke Mode Kasir — HPP/Laba Kotor, Stok Masuk & Reset Demo disembunyikan.',
    allowedViews: ['dashboard', 'katalog', 'kasir'],
    defaultView: 'kasir',
    canViewFinancials: true,
    canViewCogs: false,
    canManageCatalog: false,
    canAccessBackup: false,
    canResetDemo: false,
  },
  GUDANG: {
    id: 'GUDANG',
    dbRole: 'gudang',
    label: 'Gudang',
    displayMode: 'Mode: Staf Gudang',
    actorName: 'Staf Gudang (Demo)',
    switchToast: 'Beralih ke Mode Gudang — Akses Kasir & data finansial disembunyikan.',
    allowedViews: ['dashboard', 'katalog', 'stok-masuk', 'kartu-stok'],
    defaultView: 'dashboard',
    canViewFinancials: false,
    canViewCogs: false,
    canManageCatalog: true,
    canAccessBackup: false,
    canResetDemo: false,
  },
};

function loadStoredRole(): UserRole {
  if (typeof window === 'undefined') {
    return 'ADMIN';
  }
  try {
    const raw = window.localStorage.getItem(ROLE_STORAGE_KEY);
    if (raw === 'ADMIN' || raw === 'KASIR' || raw === 'GUDANG') {
      return raw;
    }
  } catch {
    // Abaikan jika localStorage dibatasi browser
  }
  return 'ADMIN';
}

interface RoleApi {
  readonly role: UserRole;
  readonly dbRole: DbRole;
  readonly isRoleLockedByAuth: boolean;
  readonly permissions: RolePermissions;
  readonly setRole: (next: UserRole) => void;
  readonly canAccessView: (view: ViewId) => boolean;
}

const RoleContext = createContext<RoleApi | null>(null);

export function useRole(): RoleApi {
  const ctx = useContext(RoleContext);
  if (!ctx) {
    throw new Error('useRole harus dipakai di dalam <RoleProvider>.');
  }
  return ctx;
}

export function RoleProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const [sandboxRole, setSandboxRole] = useState<UserRole>(loadStoredRole);

  const isRoleLockedByAuth = auth.status === 'authenticated' && auth.user !== null;
  const effectiveRole: UserRole =
    isRoleLockedByAuth && auth.user ? auth.user.appRole : sandboxRole;
  const dbRole: DbRole =
    isRoleLockedByAuth && auth.user ? auth.user.dbRole : userRoleToDbRole(effectiveRole);

  const setRole = useCallback(
    (next: UserRole) => {
      // Ketika autentikasi produksi aktif, peran dikunci oleh tabel `public.profiles` Supabase RLS.
      if (isRoleLockedByAuth) {
        return;
      }
      setSandboxRole(next);
      try {
        window.localStorage.setItem(ROLE_STORAGE_KEY, next);
      } catch {
        // Abaikan jika mode privat/kuota penuh
      }
    },
    [isRoleLockedByAuth],
  );

  const permissions = useMemo<RolePermissions>(() => {
    const base = ROLE_MATRIX[effectiveRole];
    if (isRoleLockedByAuth && auth.user) {
      return {
        ...base,
        displayMode: `Akun: ${base.label}`,
        actorName: `${auth.user.fullName} (${base.label})`,
      };
    }
    return base;
  }, [effectiveRole, isRoleLockedByAuth, auth.user]);

  const canAccessView = useCallback(
    (view: ViewId) => permissions.allowedViews.includes(view),
    [permissions],
  );

  const api = useMemo<RoleApi>(
    () => ({
      role: effectiveRole,
      dbRole,
      isRoleLockedByAuth,
      permissions,
      setRole,
      canAccessView,
    }),
    [effectiveRole, dbRole, isRoleLockedByAuth, permissions, setRole, canAccessView],
  );

  return <RoleContext value={api}>{children}</RoleContext>;
}
