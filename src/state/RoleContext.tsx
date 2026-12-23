import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ActorRoleLabel } from '../types/inventory.ts';
import type { UserRole, ViewId } from '../types/ui.ts';

const ROLE_STORAGE_KEY = 'lajustok_role_v1';

export interface RolePermissions {
  readonly id: UserRole;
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
  const [role, setRoleState] = useState<UserRole>(loadStoredRole);

  const setRole = useCallback((next: UserRole) => {
    setRoleState(next);
    try {
      window.localStorage.setItem(ROLE_STORAGE_KEY, next);
    } catch {
      // Abaikan jika mode privat/kuota penuh
    }
  }, []);

  const permissions = ROLE_MATRIX[role];

  const canAccessView = useCallback(
    (view: ViewId) => permissions.allowedViews.includes(view),
    [permissions],
  );

  const api = useMemo<RoleApi>(
    () => ({ role, permissions, setRole, canAccessView }),
    [role, permissions, setRole, canAccessView],
  );

  return <RoleContext value={api}>{children}</RoleContext>;
}
