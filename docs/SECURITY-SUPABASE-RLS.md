# Keamanan Produksi, Supabase Auth & Row Level Security — LajuStok

Dokumen ini menjelaskan implementasi keamanan multi-pengguna produksi pada **LajuStok** (`PRODUCTION_AUTH_IMPLEMENTED = true`), mencakup autentikasi JWT Supabase, matriks **Row Level Security (RLS)** PostgreSQL, fungsi RPC transaksi FEFO atomik, serta langkah penyambungan ke **Cloudflare Pages**.

---

## 1. Status Implementasi Mode Produksi

- **Flag Konstanta:** `PRODUCTION_AUTH_IMPLEMENTED = true` (`src/services/supabaseClient.ts`).
- **Arsitektur Dual-Mode & Zero-Friction Auto-Login (`src/services/inventoryRepository.ts` & `src/state/AuthContext.tsx`):**
  1. **Zero-Friction Auto-Login Cloud Demo (`SupabaseRepository`):** Aktif otomatis begitu `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, dan `VITE_DEMO_PASSWORD` disetel dan pengguna belum menekan *"Keluar / Login Manual"* (`sessionStorage: lajustok_manual_logout`). Aplikasi langsung menjalankan `supabase.auth.signInWithPassword` ke akun demo **Pemilik** (`pemilik.demo@lajustok.id`), mengambil peran terverifikasi dari `public.profiles` (dikunci RLS), dan menyediakan kontrol **Ganti Akun Cloud (JWT)** (`Pemilik` | `Kasir` | `Gudang`) di sidebar yang memanggil `signInWithPassword` sungguhan.
  2. **Login Manual (`LoginScreen.tsx`):** Muncul ketika pengguna secara eksplisit menekan **"Keluar / Login Manual"** atau **"Login / Daftar Akun Lain"**, dilengkapi tombol **"Kembali ke Dashboard"**.
  3. **Fallback Otomatis Mode Sandbox Lokal (`LocalRepository`):** Aktif otomatis apabila variabel lingkungan Cloud belum disetel atau saat koneksi/auto-login gagal (offline / Playwright E2E) sehingga juri tidak pernah terblokir di halaman login.

---

## 2. Matriks Row Level Security (RLS) PostgreSQL (`supabase/migrations/001_schema_and_rls.sql`)

Seluruh 11 tabel di skema `public` mengaktifkan `ENABLE ROW LEVEL SECURITY`. Peran pengguna diperiksa di sisi database menggunakan fungsi `public.current_user_role()` (`SECURITY DEFINER` yang membaca `public.profiles` berdasarkan `auth.uid()`):

| Tabel Database | `anon` (Tanpa Login) | `kasir` | `gudang` | `pemilik` | Catatan Keamanan Kunci |
| --- | :---: | :---: | :---: | :---: | --- |
| `profiles` | Diblokir | `SELECT` diri sendiri | `SELECT` diri sendiri | `SELECT`, `UPDATE` semua | Mencegah eskalasi peran sendiri (*privilege escalation*). |
| `suppliers` | Diblokir | `SELECT` | `SELECT`, `INSERT`, `UPDATE` | `SELECT`, `INSERT`, `UPDATE` | Kasir diblokir mengubah master supplier. |
| `products` | Diblokir | `SELECT` | `SELECT`, `INSERT`, `UPDATE` | `SELECT`, `INSERT`, `UPDATE` | Tidak menyimpan kolom `stock` (Single Source of Truth batch). |
| `batches` | Diblokir | `SELECT` *(mutasi hanya via RPC)* | `SELECT`, `INSERT`, `UPDATE` | `SELECT`, `INSERT`, `UPDATE` | `CHECK (remaining_base_qty >= 0)` mencegah stok negatif di DB. |
| `purchase_orders` | Diblokir | Diblokir | `SELECT`, `INSERT` | `SELECT`, `INSERT` | Kasir tidak dapat mengakses harga beli / dokumen PO. |
| `transactions` & `transaction_items` | Diblokir | `SELECT`, `INSERT` | **Diblokir** | `SELECT`, `INSERT` | Data omzet & penjualan kasir terisolasi dari Staf Gudang. |
| `returns` | Diblokir | `SELECT`, `INSERT` | **Diblokir** | `SELECT`, `INSERT` | Hanya Kasir dan Pemilik yang memproses retur pelanggan. |
| `opnames` & `write_offs` | Diblokir | **Diblokir** | `SELECT`, `INSERT` | `SELECT`, `INSERT` | Rekonsiliasi fisik & pemusnahan karantina khusus Gudang/Pemilik. |
| `stock_ledger` | Diblokir | `INSERT` (`JUAL_KELUAR`, `RETUR_*`) | `SELECT`, `INSERT` (`PO_MASUK`, `OPNAME_*`, `WRITE_OFF`) | `SELECT`, `INSERT` | **Append-Only Immutable:** `0` policy `UPDATE`/`DELETE` + trigger `prevent_ledger_mutation()`. |

---

## 3. Pencegahan Race Condition dengan Atomic FEFO RPC (`supabase/migrations/002_fefo_checkout_rpc.sql`)

Pada lingkungan multi-kasir nyata, pemotongan stok dari sisi klien saja rawan mengalami *race condition* (dua kasir menjual sisa batch terakhir pada detik yang sama). LajuStok menyelesaikan ini dengan fungsi PL/pgSQL **`public.process_fefo_checkout(...)`**:
1. Memverifikasi `auth.uid()` dan memastikan `profiles.role IN ('pemilik', 'kasir')`.
2. Mengunci baris batch layak jual (`status = 'ACTIVE'`, `remaining_base_qty > 0`, `expiry_date >= p_business_date`) menggunakan **`ORDER BY expiry_date ASC, received_at ASC, id ASC FOR UPDATE`**.
3. Memecah alokasi *split-batch* secara otomatis, menghitung HPP (`total_cogs`) dan `gross_profit` per batch, serta membatalkan seluruh transaksi (`RAISE EXCEPTION 'INSUFFICIENT_STOCK'`) bila total stok layak jual tidak mencukupi.
4. Menulis `transactions`, `transaction_items`, dan `stock_ledger` dalam satu transaksi database atomik.

---

## 4. Panduan Menyambungkan Supabase ke Cloudflare Pages

1. Buat proyek baru di **Supabase**, buka **SQL Editor**, lalu jalankan berurutan:
   - [`supabase/migrations/001_schema_and_rls.sql`](../supabase/migrations/001_schema_and_rls.sql)
   - [`supabase/migrations/002_fefo_checkout_rpc.sql`](../supabase/migrations/002_fefo_checkout_rpc.sql)
   - [`supabase/seed.sql`](../supabase/seed.sql)
   - *(Opsional verifikasi)* [`supabase/verify_rls.sql`](../supabase/verify_rls.sql) — memastikan seluruh 10 skenario RLS & RPC lulus tanpa error.
2. Buat 3 akun demo di **Supabase Authentication → Users** (atau daftar langsung lewat tab **Daftar** di `LoginScreen` LajuStok):
   - `pemilik.demo@lajustok.id` (`role: pemilik`)
   - `kasir.demo@lajustok.id` (`role: kasir`)
   - `gudang.demo@lajustok.id` (`role: gudang`)
3. Buka dashboard **Cloudflare Pages → Settings → Environment Variables**, tambahkan:
   - `VITE_SUPABASE_URL` = URL proyek Supabase Anda (`https://xxxx.supabase.co`)
   - `VITE_SUPABASE_ANON_KEY` = `anon` `public` key dari Supabase Settings → API *(aman untuk browser karena seluruh tabel dilindungi RLS)*
   - *(Opsional untuk demo 1-klik juri)* `VITE_DEMO_PASSWORD` = kata sandi akun demo penjurian (disetel di dashboard Cloudflare Pages, **bukan** ditulis di repository Git).
4. Trigger *Redeploy* di Cloudflare Pages (`npm run build`, output directory `dist`).
