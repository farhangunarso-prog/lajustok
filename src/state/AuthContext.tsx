import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  PRODUCTION_AUTH_IMPLEMENTED,
  canAutoLoginDemo,
  dbRoleToUserRole,
  getDemoPresetByRole,
  getSupabaseClient,
  isSupabaseConfigured,
  normalizeDbRole,
  type AuthUserProfile,
  type DbRole,
} from '../services/supabaseClient.ts';
import type { StorageMode } from '../services/inventoryRepository.ts';

const SANDBOX_OVERRIDE_KEY = 'lajustok_sandbox_override_v1';
export const MANUAL_LOGOUT_KEY = 'lajustok_manual_logout';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'sandbox';

export interface AuthActionResult {
  readonly ok: boolean;
  readonly message?: string;
}

export interface AuthApi {
  readonly productionAuthImplemented: typeof PRODUCTION_AUTH_IMPLEMENTED;
  readonly supabaseConfigured: boolean;
  readonly cloudDemoSwitchEnabled: boolean;
  readonly status: AuthStatus;
  readonly storageMode: StorageMode;
  readonly user: AuthUserProfile | null;
  readonly loginPreviewOpen: boolean;
  readonly isSwitchingAccount: boolean;
  signIn: (email: string, password: string) => Promise<AuthActionResult>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    dbRole: DbRole,
  ) => Promise<AuthActionResult>;
  switchCloudDemoAccount: (dbRole: DbRole) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  enterLocalSandbox: () => void;
  exitLocalSandboxToLogin: () => void;
  openLoginPreview: () => void;
  closeLoginPreview: () => void;
}

const AuthContext = createContext<AuthApi | null>(null);

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus dipakai di dalam <AuthProvider>.');
  }
  return ctx;
}

function translateAuthError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi tidak cocok. Periksa kembali akun Anda.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email belum dikonfirmasi. Periksa kotak masuk email Anda atau matikan konfirmasi email di Supabase Auth untuk akun demo.';
  }
  if (lower.includes('user already registered')) {
    return 'Email ini sudah terdaftar. Silakan langsung masuk melalui tab Masuk.';
  }
  if (lower.includes('password should be at least')) {
    return 'Kata sandi minimal harus terdiri dari 6 karakter.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Terlalu banyak percobaan dalam waktu singkat. Tunggu beberapa saat lalu coba lagi.';
  }
  return `Autentikasi gagal: ${rawMessage}`;
}

function readSessionFlag(key: string): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeSessionFlag(key: string, enabled: boolean): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (enabled) {
      window.sessionStorage.setItem(key, '1');
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Abaikan bila sessionStorage dibatasi browser.
  }
}

async function resolveProfileFromSupabase(supaUser: User): Promise<AuthUserProfile> {
  const fallbackMetaRole = normalizeDbRole(supaUser.user_metadata?.role);
  const fallbackName =
    typeof supaUser.user_metadata?.full_name === 'string' &&
    supaUser.user_metadata.full_name.trim().length > 0
      ? supaUser.user_metadata.full_name.trim()
      : (supaUser.email?.split('@')[0] ?? 'Pengguna');

  const client = await getSupabaseClient();
  if (!client) {
    return {
      id: supaUser.id,
      email: supaUser.email ?? 'user@lajustok.id',
      fullName: fallbackName,
      dbRole: fallbackMetaRole,
      appRole: dbRoleToUserRole(fallbackMetaRole),
    };
  }

  const { data } = await client
    .from('profiles')
    .select('email, full_name, role')
    .eq('id', supaUser.id)
    .maybeSingle();

  const row = (data ?? null) as Record<string, unknown> | null;
  const verifiedDbRole = row ? normalizeDbRole(row.role) : fallbackMetaRole;
  const verifiedName =
    row && typeof row.full_name === 'string' && row.full_name.trim().length > 0
      ? row.full_name.trim()
      : fallbackName;

  return {
    id: supaUser.id,
    email: supaUser.email ?? (row && typeof row.email === 'string' ? row.email : 'user@lajustok.id'),
    fullName: verifiedName,
    dbRole: verifiedDbRole,
    appRole: dbRoleToUserRole(verifiedDbRole),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const supabaseConfigured = useMemo(() => isSupabaseConfigured(), []);
  const cloudDemoSwitchEnabled = useMemo(() => canAutoLoginDemo(undefined, false), []);
  const [sandboxOverride, setSandboxOverride] = useState<boolean>(() =>
    readSessionFlag(SANDBOX_OVERRIDE_KEY),
  );
  const [status, setStatus] = useState<AuthStatus>(() => {
    if (!supabaseConfigured || readSessionFlag(SANDBOX_OVERRIDE_KEY)) {
      return 'sandbox';
    }
    return 'loading';
  });
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [loginPreviewOpen, setLoginPreviewOpen] = useState(false);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);

  useEffect(() => {
    if (!supabaseConfigured || sandboxOverride) {
      setStatus('sandbox');
      return undefined;
    }

    let active = true;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      const client = await getSupabaseClient();
      if (!client || !active) {
        if (active) setStatus('sandbox');
        return;
      }

      const { data } = await client.auth.getSession();
      if (!active) return;

      if (data.session?.user) {
        const profile = await resolveProfileFromSupabase(data.session.user);
        if (active) {
          setUser(profile);
          setStatus('authenticated');
        }
      } else {
        const manualLogout = readSessionFlag(MANUAL_LOGOUT_KEY);
        if (manualLogout) {
          // Pengguna secara eksplisit menekan "Keluar / Login Manual"
          setUser(null);
          setStatus('unauthenticated');
        } else if (canAutoLoginDemo(undefined, false)) {
          // Zero-Friction Auto-Login Cloud Demo: langsung masuk dengan JWT + RLS Pemilik
          const ownerPreset = getDemoPresetByRole('pemilik');
          try {
            const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({
              email: ownerPreset.email,
              password: ownerPreset.password,
            });
            if (!active) return;
            if (!signInErr && signInData.user) {
              const profile = await resolveProfileFromSupabase(signInData.user);
              if (active) {
                setUser(profile);
                setStatus('authenticated');
              }
            } else {
              // Fallback otomatis ke Sandbox Lokal bila offline / akun demo belum dibuat di Supabase
              setUser(null);
              setStatus('sandbox');
            }
          } catch {
            if (active) {
              setUser(null);
              setStatus('sandbox');
            }
          }
        } else {
          // Env Cloud aktif tapi VITE_DEMO_PASSWORD belum diisi -> masuk Sandbox Lokal agar juri tidak terblokir
          setUser(null);
          setStatus('sandbox');
        }
      }

      const { data: sub } = client.auth.onAuthStateChange((_event, nextSession) => {
        if (!active) return;
        if (nextSession?.user) {
          void resolveProfileFromSupabase(nextSession.user).then((profile) => {
            if (!active) return;
            writeSessionFlag(SANDBOX_OVERRIDE_KEY, false);
            writeSessionFlag(MANUAL_LOGOUT_KEY, false);
            setSandboxOverride(false);
            setLoginPreviewOpen(false);
            setUser(profile);
            setStatus('authenticated');
          });
        } else if (readSessionFlag(MANUAL_LOGOUT_KEY)) {
          setUser(null);
          setStatus('unauthenticated');
        }
      });

      unsubscribe = () => sub.subscription.unsubscribe();
    })();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [supabaseConfigured, sandboxOverride]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      if (!supabaseConfigured) {
        return {
          ok: false,
          message:
            'Variabel lingkungan VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY belum diatur. Gunakan Mode Sandbox Lokal atau tambahkan kredensial Supabase.',
        };
      }
      const client = await getSupabaseClient();
      if (!client) {
        return { ok: false, message: 'Klien Supabase tidak dapat diinisialisasi.' };
      }

      const { data, error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error || !data.user) {
        return {
          ok: false,
          message: translateAuthError(error?.message ?? 'Sesi pengguna tidak ditemukan.'),
        };
      }

      const profile = await resolveProfileFromSupabase(data.user);
      writeSessionFlag(SANDBOX_OVERRIDE_KEY, false);
      writeSessionFlag(MANUAL_LOGOUT_KEY, false);
      setSandboxOverride(false);
      setLoginPreviewOpen(false);
      setUser(profile);
      setStatus('authenticated');
      return { ok: true };
    },
    [supabaseConfigured],
  );

  const switchCloudDemoAccount = useCallback(
    async (dbRole: DbRole): Promise<AuthActionResult> => {
      if (!supabaseConfigured) {
        return { ok: false, message: 'Supabase belum dikonfigurasi.' };
      }
      const preset = getDemoPresetByRole(dbRole);
      if (!preset.password) {
        return {
          ok: false,
          message: 'VITE_DEMO_PASSWORD belum disetel. Gunakan "Login / Daftar Akun Lain".',
        };
      }
      setIsSwitchingAccount(true);
      try {
        return await signIn(preset.email, preset.password);
      } finally {
        setIsSwitchingAccount(false);
      }
    },
    [supabaseConfigured, signIn],
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      fullName: string,
      dbRole: DbRole,
    ): Promise<AuthActionResult> => {
      if (!supabaseConfigured) {
        return {
          ok: false,
          message:
            'Variabel lingkungan VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY belum diatur. Gunakan Mode Sandbox Lokal untuk mencoba aplikasi tanpa server.',
        };
      }
      const client = await getSupabaseClient();
      if (!client) {
        return { ok: false, message: 'Klien Supabase tidak dapat diinisialisasi.' };
      }

      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            role: dbRole,
          },
        },
      });

      if (error) {
        return { ok: false, message: translateAuthError(error.message) };
      }

      if (data.session?.user) {
        const profile = await resolveProfileFromSupabase(data.session.user);
        writeSessionFlag(SANDBOX_OVERRIDE_KEY, false);
        writeSessionFlag(MANUAL_LOGOUT_KEY, false);
        setSandboxOverride(false);
        setLoginPreviewOpen(false);
        setUser(profile);
        setStatus('authenticated');
        return { ok: true, message: 'Akun berhasil dibuat dan langsung masuk.' };
      }

      return {
        ok: true,
        message:
          'Pendaftaran berhasil! Silakan konfirmasi email Anda (jika verifikasi email aktif di Supabase), lalu masuk di tab Masuk.',
      };
    },
    [supabaseConfigured],
  );

  const signOut = useCallback(async () => {
    writeSessionFlag(MANUAL_LOGOUT_KEY, true);
    writeSessionFlag(SANDBOX_OVERRIDE_KEY, false);
    setSandboxOverride(false);
    const client = await getSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    setUser(null);
    setLoginPreviewOpen(false);
    setStatus(supabaseConfigured ? 'unauthenticated' : 'sandbox');
  }, [supabaseConfigured]);

  const enterLocalSandbox = useCallback(() => {
    writeSessionFlag(SANDBOX_OVERRIDE_KEY, true);
    setSandboxOverride(true);
    setLoginPreviewOpen(false);
    setUser(null);
    setStatus('sandbox');
  }, []);

  const exitLocalSandboxToLogin = useCallback(() => {
    setLoginPreviewOpen(true);
  }, []);

  const openLoginPreview = useCallback(() => setLoginPreviewOpen(true), []);
  const closeLoginPreview = useCallback(() => setLoginPreviewOpen(false), []);

  const storageMode: StorageMode = status === 'authenticated' ? 'supabase' : 'local';

  const api = useMemo<AuthApi>(
    () => ({
      productionAuthImplemented: PRODUCTION_AUTH_IMPLEMENTED,
      supabaseConfigured,
      cloudDemoSwitchEnabled,
      status,
      storageMode,
      user,
      loginPreviewOpen,
      isSwitchingAccount,
      signIn,
      signUp,
      switchCloudDemoAccount,
      signOut,
      enterLocalSandbox,
      exitLocalSandboxToLogin,
      openLoginPreview,
      closeLoginPreview,
    }),
    [
      supabaseConfigured,
      cloudDemoSwitchEnabled,
      status,
      storageMode,
      user,
      loginPreviewOpen,
      isSwitchingAccount,
      signIn,
      signUp,
      switchCloudDemoAccount,
      signOut,
      enterLocalSandbox,
      exitLocalSandboxToLogin,
      openLoginPreview,
      closeLoginPreview,
    ],
  );

  return <AuthContext value={api}>{children}</AuthContext>;
}
