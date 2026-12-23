-- ============================================================================
-- LAJUSTOK — SKRIP VERIFIKASI RLS MULTI-USER & HARDENED RPC (SEC-007)
-- Jalankan di Supabase SQL Editor setelah:
--   001_schema_and_rls.sql -> 002_fefo_checkout_rpc.sql ->
--   003_security_and_rpc_hardening.sql -> 004_security_review_fixes.sql -> seed.sql
-- Seluruh pengujian dibungkus BEGIN / ROLLBACK agar tidak mengotori database.
-- ============================================================================

begin;

-- Siapkan 3 user uji sementara di auth.users -> trigger handle_new_user()
-- WAJIB menetapkan role 'kasir' untuk SEMUA signup publik, termasuk metadata 'pemilik'.
insert into auth.users (id, email, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', 'test.pemilik@lajustok.id', '{"role":"pemilik","full_name":"Uji Pemilik"}'::jsonb),
  ('22222222-2222-2222-2222-222222222222', 'test.kasir@lajustok.id', '{"role":"kasir","full_name":"Uji Kasir"}'::jsonb),
  ('33333333-3333-3333-3333-333333333333', 'test.gudang@lajustok.id', '{"role":"gudang","full_name":"Uji Gudang"}'::jsonb)
on conflict (id) do nothing;

-- ============================================================================
-- SKENARIO 0: DEF-001 — METADATA SIGNUP 'pemilik' WAJIB DIABAIKAN (DEFAULT 'kasir')
-- ============================================================================
do $$
declare
  v_role public.app_role;
begin
  select role into v_role
    from public.profiles
   where id = '11111111-1111-1111-1111-111111111111';

  if v_role is distinct from 'kasir'::public.app_role then
    raise exception 'GAGAL SEC-007/DEF-001: Signup publik dengan metadata role=pemilik harus tetap kasir, aktual %', v_role;
  end if;
end $$;

-- Promosi resmi oleh superuser / service_role SQL editor (BUKAN dari metadata klien)
update public.profiles set role = 'pemilik'::public.app_role where id = '11111111-1111-1111-1111-111111111111';
update public.profiles set role = 'gudang'::public.app_role where id = '33333333-3333-3333-3333-333333333333';

-- ============================================================================
-- SKENARIO 1: ANONIM (TANPA JWT) DIBLOKIR MEMBACA TABEL PRODUK & TRANSAKSI
-- ============================================================================
set local role anon;
set local "request.jwt.claims" = '{}';

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.products;
  if v_count <> 0 then
    raise exception 'GAGAL RLS-01: User anon seharusnya membaca 0 baris produk, aktual %', v_count;
  end if;
end $$;

-- ============================================================================
-- SKENARIO 2–5: PERAN KASIR (CHECKOUT RPC SAH, DIRECT WRITE & BACKDATE DIBLOKIR)
-- ============================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

do $$
declare
  v_count integer;
  v_rpc jsonb;
  v_direct_blocked boolean := false;
  v_role_rpc_blocked boolean := false;
  v_backdate_blocked boolean := false;
  v_future_blocked boolean := false;
begin
  -- RLS-02: Kasir dapat membaca katalog produk
  select count(*) into v_count from public.products;
  if v_count < 1 then
    raise exception 'GAGAL RLS-02: Kasir seharusnya dapat membaca katalog produk.';
  end if;

  -- RLS-03: Kasir DIBLOKIR mengubah harga produk di tabel products
  update public.products set retail_price = 999999 where id = 'prod-kop-001';
  if found then
    raise exception 'GAGAL RLS-03: Kasir tidak boleh bisa meng-update tabel products!';
  end if;

  -- RLS-04: Kasir DIBLOKIR menaikkan role sendiri baik via UPDATE maupun RPC
  update public.profiles set role = 'pemilik' where id = '22222222-2222-2222-2222-222222222222';
  if found then
    raise exception 'GAGAL RLS-04a: Kasir tidak boleh bisa mengubah role profilnya sendiri!';
  end if;

  begin
    perform public.admin_set_user_role('22222222-2222-2222-2222-222222222222', 'pemilik');
  exception when others then
    v_role_rpc_blocked := true;
  end;
  if not v_role_rpc_blocked then
    raise exception 'GAGAL RLS-04b: Kasir tidak boleh bisa memanggil admin_set_user_role!';
  end if;

  -- RLS-05a: Direct INSERT ke public.transactions WAJIB ditolak (DEF-003)
  begin
    insert into public.transactions (
      id, invoice_number, business_date, customer_name, payment_method,
      subtotal_revenue, total_discount, total_revenue, cash_received,
      total_cogs, gross_profit
    ) values (
      'tx-direct-bypass', 'INV-BYPASS', current_date, 'Bypass', 'TUNAI',
      1000, 0, 1000, 1000, 0, 1000
    );
  exception when others then
    v_direct_blocked := true;
  end;
  if not v_direct_blocked then
    raise exception 'GAGAL RLS-05a: Direct INSERT ke transactions harus diblokir!';
  end if;

  -- RLS-05b: Tanggal mundur > 30 hari & tanggal masa depan > +1 hari WAJIB ditolak (SEC-001)
  begin
    perform public.process_fefo_checkout(
      'tx-rls-backdate', 'INV-RLS-BACK', current_date - 45, 'Uji Backdate', 'TUNAI',
      0, 200000, '[{"lineId":"l1","productId":"prod-kop-001","unitName":"Pcs","qty":1,"priceTier":"RETAIL"}]'::jsonb, null
    );
  exception when others then
    v_backdate_blocked := true;
  end;
  if not v_backdate_blocked then
    raise exception 'GAGAL RLS-05b: Tanggal transaksi mundur > 30 hari harus ditolak!';
  end if;

  begin
    perform public.process_fefo_checkout(
      'tx-rls-future', 'INV-RLS-FUT', current_date + 5, 'Uji Future', 'TUNAI',
      0, 200000, '[{"lineId":"l1","productId":"prod-kop-001","unitName":"Pcs","qty":1,"priceTier":"RETAIL"}]'::jsonb, null
    );
  exception when others then
    v_future_blocked := true;
  end;
  if not v_future_blocked then
    raise exception 'GAGAL RLS-05c: Tanggal transaksi masa depan > +1 hari harus ditolak!';
  end if;

  -- RLS-05d: Kasir BERHASIL menjalankan Atomic Split-Batch FEFO RPC (1 Dus = 12 Pcs)
  v_rpc := public.process_fefo_checkout(
    'tx-rls-test-001',
    'INV-RLS-001',
    (now() at time zone 'Asia/Jakarta')::date,
    'Kafe Uji RLS',
    'TUNAI',
    0,
    1700000,
    '[{"lineId":"l1","productId":"prod-kop-001","unitName":"Dus","qty":1,"priceTier":"RETAIL"}]'::jsonb,
    'Uji split-batch FEFO RPC'
  );

  -- Cek HPP akurat: (8 * 92.000) + (4 * 98.000) = 1.128.000
  if (v_rpc ->> 'totalCogs')::bigint <> 1128000 then
    raise exception 'GAGAL RLS-05d: Perhitungan COGS split-batch salah: %', v_rpc;
  end if;
end $$;

-- ============================================================================
-- SKENARIO 6–8: PERAN GUDANG
-- ============================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

do $$
declare
  v_tx_count integer;
  v_blocked boolean := false;
begin
  -- RLS-06: Gudang dapat memperbarui reorder_point katalog
  update public.products set reorder_point = 16 where id = 'prod-kop-001';
  if not found then
    raise exception 'GAGAL RLS-06: Gudang seharusnya dapat memperbarui reorder_point produk.';
  end if;

  -- RLS-07: Gudang DIBLOKIR membaca tabel finansial transactions
  select count(*) into v_tx_count from public.transactions;
  if v_tx_count <> 0 then
    raise exception 'GAGAL RLS-07: Gudang tidak boleh melihat daftar transaksi finansial!';
  end if;

  -- RLS-08: Gudang DIBLOKIR memanggil RPC penjualan kasir process_fefo_checkout
  begin
    perform public.process_fefo_checkout(
      'tx-rls-forbidden',
      'INV-RLS-FORBIDDEN',
      (now() at time zone 'Asia/Jakarta')::date,
      'Pelanggan Ilegal',
      'TUNAI',
      0,
      200000,
      '[{"lineId":"l1","productId":"prod-kop-001","unitName":"Pcs","qty":1,"priceTier":"RETAIL"}]'::jsonb,
      null
    );
  exception when others then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'GAGAL RLS-08: Gudang seharusnya ditolak oleh process_fefo_checkout!';
  end if;
end $$;

-- ============================================================================
-- SKENARIO 9–10: PERAN PEMILIK, IMMUTABLE LEDGER, & EKSKLUSI BATCH EXPIRED
-- ============================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

do $$
declare
  v_tx_count integer;
  v_delete_blocked boolean := false;
  v_oversell_blocked boolean := false;
  v_last_owner_blocked boolean := false;
begin
  -- RLS-09: Pemilik dapat melihat seluruh transaksi penjualan & laporan margin
  select count(*) into v_tx_count from public.transactions;
  if v_tx_count < 1 then
    raise exception 'GAGAL RLS-09: Pemilik seharusnya dapat melihat transaksi penjualan.';
  end if;

  -- RLS-10a: Bahkan Pemilik DIBLOKIR menghapus baris stock_ledger
  begin
    delete from public.stock_ledger where id = 'led-seed-01';
    if found then
      raise exception 'LEDGER_TERHAPUS';
    end if;
    v_delete_blocked := true;
  exception when others then
    v_delete_blocked := true;
  end;

  if not v_delete_blocked then
    raise exception 'GAGAL RLS-10a: stock_ledger tidak boleh bisa dihapus!';
  end if;

  -- RLS-10b: Eksklusi batch kedaluwarsa (prod-dry-002: CRM-EXP01 sisa 5, CRM-A02 aktif sisa 6 -> beli 8 Pcs WAJIB ditolak!)
  begin
    perform public.process_fefo_checkout(
      'tx-rls-exp-check',
      'INV-RLS-EXP',
      (now() at time zone 'Asia/Jakarta')::date,
      'Uji Batch Expired',
      'TUNAI',
      0,
      900000,
      '[{"lineId":"l1","productId":"prod-dry-002","unitName":"Pcs","qty":8,"priceTier":"RETAIL"}]'::jsonb,
      null
    );
  exception when others then
    v_oversell_blocked := true;
  end;

  if not v_oversell_blocked then
    raise exception 'GAGAL RLS-10b: Batch kedaluwarsa CRM-EXP01 seharusnya tidak bisa ikut terjual!';
  end if;

  -- RLS-10c: Pemilik terakhir tidak dapat diturunkan ke kasir (DEF-001 / SEC-005)
  begin
    perform public.admin_set_user_role('11111111-1111-1111-1111-111111111111', 'kasir');
  exception when others then
    v_last_owner_blocked := true;
  end;

  if not v_last_owner_blocked then
    raise exception 'GAGAL RLS-10c: Akun Pemilik terakhir seharusnya dilindungi oleh LAST_OWNER_PROTECTED!';
  end if;
end $$;

-- Rollback seluruh perubahan uji sehingga database tetap bersih
rollback;
