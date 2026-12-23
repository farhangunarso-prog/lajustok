import { useId, useRef, useState } from 'react';
import {
  ArrowRight,
  Cloud,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  getDemoAccountPresets,
  type DbRole,
  type DemoAccountPreset,
} from '../../services/supabaseClient.ts';
import { useAuth } from '../../state/AuthContext.tsx';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { AmbientBackdrop } from '../ui/MotionPrimitives.tsx';
import { useToast } from '../ui/Toast.tsx';

type AuthMode = 'signin' | 'signup';

const SIGNUP_ROLES: readonly { id: DbRole; label: string; hint: string }[] = [
  { id: 'pemilik', label: 'Pemilik', hint: 'Akses penuh + HPP & backup' },
  { id: 'kasir', label: 'Kasir', hint: 'POS FEFO & retur penjualan' },
  { id: 'gudang', label: 'Staf Gudang', hint: 'Katalog, PO, Opname & Ledger' },
];

export function LoginScreen() {
  const {
    supabaseConfigured,
    signIn,
    signUp,
    enterLocalSandbox,
    closeLoginPreview,
    status,
  } = useAuth();
  const { notify } = useToast();
  const presets = getDemoAccountPresets();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [signupRole, setSignupRole] = useState<DbRole>('pemilik');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const emailId = useId();
  const passwordId = useId();
  const nameId = useId();
  const passwordRef = useRef<HTMLInputElement>(null);

  function validateForm(): string | null {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return 'Masukkan alamat email yang valid (contoh: pemilik.demo@lajustok.id).';
    }
    if (password.length < 6) {
      return 'Kata sandi minimal 6 karakter.';
    }
    if (mode === 'signup' && fullName.trim().length < 2) {
      return 'Nama lengkap wajib diisi minimal 2 karakter.';
    }
    return null;
  }

  function handleQuickFill(preset: DemoAccountPreset) {
    setMode('signin');
    setEmail(preset.email);
    if (preset.password) {
      setPassword(preset.password);
    }
    setErrorMsg(null);
    setInfoMsg(
      preset.password
        ? `Akun demo ${preset.label} siap — klik "Masuk ke Workspace" untuk autentikasi JWT Supabase.`
        : `Email ${preset.label} (${preset.email}) terisi. Masukkan kata sandi akun demo lalu klik Masuk.`,
    );
    passwordRef.current?.focus();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setErrorMsg(null);
    setInfoMsg(null);

    const validationError = validateForm();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        const res = await signIn(email, password);
        if (!res.ok) {
          setErrorMsg(res.message ?? 'Gagal masuk ke Supabase Auth.');
        } else {
          notify('success', 'Autentikasi Supabase berhasil · Peran RLS aktif.');
        }
      } else {
        const res = await signUp(email, password, fullName, signupRole);
        if (!res.ok) {
          setErrorMsg(res.message ?? 'Pendaftaran akun gagal.');
        } else {
          setInfoMsg(res.message ?? 'Akun berhasil dibuat.');
          notify('success', res.message ?? 'Akun berhasil didaftarkan.');
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleEnterSandbox() {
    if (status === 'sandbox' || status === 'authenticated') {
      closeLoginPreview();
      return;
    }
    enterLocalSandbox();
    notify('info', 'Masuk ke Dashboard — Mode Sandbox Lokal aktif tanpa login.');
  }

  return (
    <div className="relative flex min-h-dvh flex-col justify-center bg-[#0B0E17] px-4 py-8 text-slate-100">
      <AmbientBackdrop />

      <main className="mx-auto grid w-full max-w-4xl gap-6 lg:grid-cols-[1.05fr_1fr] lg:items-center">
        {/* Kolom Informasi Arsitektur Produksi & Quick-Fill */}
        <section aria-labelledby="login-brand-heading" className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-indigo-500 to-violet-600 text-white shadow-lg">
              <Sparkles aria-hidden="true" className="size-5" />
            </div>
            <div>
              <p className="text-lg font-bold tracking-tight text-white">LajuStok Enterprise</p>
              <p className="text-xs font-medium text-indigo-200">
                Multi-User FEFO Inventory &amp; POS · Supabase RLS
              </p>
            </div>
          </div>

          <h1 id="login-brand-heading" className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            Autentikasi Multi-Peran dengan Proteksi Row Level Security
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Setiap pengguna diverifikasi menggunakan JWT Supabase Auth dan peran dikunci langsung dari tabel{' '}
            <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-indigo-200">public.profiles</code>{' '}
            beserta RPC transaksi FEFO atomik (<code className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-indigo-200">FOR UPDATE</code>).
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {supabaseConfigured ? (
              <Badge tone="success">
                <Cloud aria-hidden="true" className="mr-1.5 size-3.5" />
                Supabase Cloud &amp; RLS Terhubung
              </Badge>
            ) : (
              <Badge tone="warning">
                <HardDrive aria-hidden="true" className="mr-1.5 size-3.5" />
                Env Cloud Belum Diisi · Sandbox Lokal Siap
              </Badge>
            )}
            <Badge tone="brand">
              <ShieldCheck aria-hidden="true" className="mr-1.5 size-3.5" />
              Immutable Stock Ledger
            </Badge>
          </div>

          {/* Quick-Fill Akun Demo Multi-User */}
          <div className="rounded-2xl border border-white/10 bg-[#131726]/95 p-4">
            <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-200">
              <UserCheck aria-hidden="true" className="size-4 text-indigo-300" />
              Quick-Fill Akun Demo Multi-User (1-Klik)
            </p>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1">
              {presets.map((preset) => (
                <button
                  key={preset.dbRole}
                  type="button"
                  onClick={() => handleQuickFill(preset)}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-left transition-colors hover:border-indigo-400/45 hover:bg-indigo-500/12"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">
                      {preset.label}{' '}
                      <span className="font-normal text-indigo-200">({preset.email})</span>
                    </p>
                    <p className="truncate text-[11px] text-slate-300">{preset.description}</p>
                  </div>
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-indigo-300" />
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Kartu Form Login / Register + Fallback Sandbox Lokal */}
        <section
          aria-labelledby="auth-card-title"
          className="rounded-2xl border border-white/10 bg-[#131726]/98 p-5 shadow-2xl sm:p-6"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 id="auth-card-title" className="flex items-center gap-2 text-base font-bold text-white">
              <Lock aria-hidden="true" className="size-4 text-indigo-300" />
              {mode === 'signin' ? 'Masuk Akun Produksi' : 'Daftar Akun Baru'}
            </h2>
            <div
              role="group"
              aria-label="Pilih mode autentikasi"
              className="inline-flex rounded-xl border border-white/10 bg-[#0B0E17] p-0.5"
            >
              <button
                type="button"
                aria-pressed={mode === 'signin'}
                onClick={() => {
                  setMode('signin');
                  setErrorMsg(null);
                }}
                className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  mode === 'signin' ? 'bg-indigo-500 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                aria-pressed={mode === 'signup'}
                onClick={() => {
                  setMode('signup');
                  setErrorMsg(null);
                }}
                className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  mode === 'signup' ? 'bg-indigo-500 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                Daftar
              </button>
            </div>
          </div>

          <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {mode === 'signup' ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={nameId} className="text-xs font-medium text-slate-200">
                  Nama Lengkap <span className="text-rose-300">*</span>
                </label>
                <input
                  id={nameId}
                  type="text"
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Contoh: Farhan Pratama"
                  className="field-input"
                />
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label htmlFor={emailId} className="text-xs font-medium text-slate-200">
                Email Pengguna <span className="text-rose-300">*</span>
              </label>
              <input
                id={emailId}
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="pemilik.demo@lajustok.id"
                className="field-input"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={passwordId} className="text-xs font-medium text-slate-200">
                Kata Sandi <span className="text-rose-300">*</span>
              </label>
              <input
                id={passwordId}
                ref={passwordRef}
                type="password"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="field-input"
              />
            </div>

            {mode === 'signup' ? (
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1 text-xs font-medium text-slate-200">
                  Peran Akun (<code className="text-indigo-200">public.profiles.role</code>)
                </legend>
                <div className="grid grid-cols-3 gap-1.5">
                  {SIGNUP_ROLES.map((r) => {
                    const active = signupRole === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSignupRole(r.id)}
                        className={`min-h-11 rounded-xl border px-2 py-1.5 text-center text-xs font-medium transition-colors ${
                          active
                            ? 'border-indigo-400/60 bg-indigo-500/28 text-white'
                            : 'border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
                        }`}
                      >
                        <span className="block font-semibold">{r.label}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            {errorMsg ? (
              <p
                role="alert"
                className="rounded-xl border border-rose-400/40 bg-rose-500/14 px-3 py-2 text-xs text-rose-100"
              >
                {errorMsg}
              </p>
            ) : null}

            {infoMsg ? (
              <p
                role="status"
                className="rounded-xl border border-indigo-400/35 bg-indigo-500/14 px-3 py-2 text-xs text-indigo-100"
              >
                {infoMsg}
              </p>
            ) : null}

            <Button variant="primary" type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  Memverifikasi Sesi JWT…
                </>
              ) : (
                <>
                  <KeyRound aria-hidden="true" className="size-4" />
                  {mode === 'signin' ? 'Masuk ke Workspace' : 'Buat Akun & Masuk'}
                </>
              )}
            </Button>
          </form>

          <div className="mt-4 border-t border-white/10 pt-4">
            <Button onClick={handleEnterSandbox} className="w-full justify-center">
              <HardDrive aria-hidden="true" className="size-4 text-cyan-300" />
              {status === 'authenticated'
                ? 'Kembali ke Dashboard (Cloud RLS)'
                : status === 'sandbox'
                  ? 'Kembali ke Dashboard (Sandbox Lokal)'
                  : 'Kembali ke Dashboard (Sandbox Lokal)'}
            </Button>
            <p className="mt-2 text-center text-[11px] text-slate-300">
              Mode Sandbox Lokal memakai data demo deterministik di browser agar evaluasi offline tetap bebas hambatan.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
