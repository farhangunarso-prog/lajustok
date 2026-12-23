import type { SupabaseClient } from '@supabase/supabase-js';
import type { UserRole } from '../types/ui.ts';

/**
 * Penanda resmi bahwa Mode Produksi (Supabase Auth JWT + PostgreSQL RLS + Dual-Mode Repository)
 * telah diimplementasikan penuh dan aktif di aplikasi LajuStok.
 */
export const PRODUCTION_AUTH_IMPLEMENTED = true as const;

export type DbRole = 'pemilik' | 'kasir' | 'gudang';

export interface AuthUserProfile {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly dbRole: DbRole;
  readonly appRole: UserRole;
}

export interface SupabaseEnvConfig {
  readonly url: string;
  readonly anonKey: string;
}

export interface DemoAccountPreset {
  readonly dbRole: DbRole;
  readonly label: string;
  readonly description: string;
  readonly email: string;
  readonly password: string;
}

const PLACEHOLDER_PATTERNS = [
  'your-project-ref.supabase.co',
  'your-public-anon-jwt-key',
  'example.supabase.co',
] as const;

export function dbRoleToUserRole(dbRole: DbRole): UserRole {
  switch (dbRole) {
    case 'pemilik':
      return 'ADMIN';
    case 'gudang':
      return 'GUDANG';
    case 'kasir':
      return 'KASIR';
  }
}

export function userRoleToDbRole(role: UserRole): DbRole {
  switch (role) {
    case 'ADMIN':
      return 'pemilik';
    case 'GUDANG':
      return 'gudang';
    case 'KASIR':
      return 'kasir';
  }
}

export function normalizeDbRole(raw: unknown): DbRole {
  if (raw === 'pemilik' || raw === 'kasir' || raw === 'gudang') {
    return raw;
  }
  return 'kasir';
}

export function readSupabaseEnv(
  envOverride?: Readonly<Record<string, string | undefined>>,
): SupabaseEnvConfig | null {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const source = envOverride ?? metaEnv;
  const url = (source.VITE_SUPABASE_URL ?? '').trim();
  const anonKey = (source.VITE_SUPABASE_ANON_KEY ?? '').trim();

  if (!url || !anonKey) {
    return null;
  }
  if (!/^https?:\/\/.+/i.test(url)) {
    return null;
  }
  const lowerUrl = url.toLowerCase();
  const lowerKey = anonKey.toLowerCase();
  if (PLACEHOLDER_PATTERNS.some((p) => lowerUrl.includes(p) || lowerKey.includes(p))) {
    return null;
  }

  return { url, anonKey };
}

export function isSupabaseConfigured(
  envOverride?: Readonly<Record<string, string | undefined>>,
): boolean {
  return readSupabaseEnv(envOverride) !== null;
}

export function getDemoAccountPresets(
  envOverride?: Readonly<Record<string, string | undefined>>,
): readonly DemoAccountPreset[] {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const source = envOverride ?? metaEnv;
  const sharedPassword = (source.VITE_DEMO_PASSWORD ?? '').trim();

  return [
    {
      dbRole: 'pemilik',
      label: 'Pemilik',
      description: 'Akses penuh seluruh modul, HPP/margin, backup & laporan',
      email: (source.VITE_DEMO_PEMILIK_EMAIL ?? 'pemilik.demo@lajustok.id').trim(),
      password: sharedPassword,
    },
    {
      dbRole: 'kasir',
      label: 'Kasir',
      description: 'Kasir POS FEFO & retur; HPP, PO & pengaturan dikunci RLS',
      email: (source.VITE_DEMO_KASIR_EMAIL ?? 'kasir.demo@lajustok.id').trim(),
      password: sharedPassword,
    },
    {
      dbRole: 'gudang',
      label: 'Staf Gudang',
      description: 'Katalog, Terima PO, Opname & Kartu Stok; POS dikunci RLS',
      email: (source.VITE_DEMO_GUDANG_EMAIL ?? 'gudang.demo@lajustok.id').trim(),
      password: sharedPassword,
    },
  ];
}

export function getDemoPresetByRole(
  dbRole: DbRole,
  envOverride?: Readonly<Record<string, string | undefined>>,
): DemoAccountPreset {
  const presets = getDemoAccountPresets(envOverride);
  return presets.find((p) => p.dbRole === dbRole) ?? presets[0]!;
}

/**
 * Mengembalikan `true` apabila Auto-Login Cloud Demo boleh dijalankan otomatis:
 * Supabase terkonfigurasi, `VITE_DEMO_PASSWORD` tersedia, dan pengguna belum menekan Keluar manual.
 */
export function canAutoLoginDemo(
  envOverride?: Readonly<Record<string, string | undefined>>,
  manualLogout = false,
): boolean {
  if (manualLogout || !isSupabaseConfigured(envOverride)) {
    return false;
  }
  const ownerPreset = getDemoPresetByRole('pemilik', envOverride);
  return ownerPreset.email.length > 0 && ownerPreset.password.length >= 6;
}

let clientPromise: Promise<SupabaseClient | null> | null = null;

/**
 * Memuat `@supabase/supabase-js` secara dinamis hanya saat konfigurasi Supabase tersedia,
 * menjaga initial JS bundle halaman Dashboard tetap sangat ringan.
 */
export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  const cfg = readSupabaseEnv();
  if (!cfg) {
    return null;
  }
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(cfg.url, cfg.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      }),
    );
  }
  return clientPromise;
}
