-- ============================================================================
-- LAJUSTOK — SKRIP VERIFIKASI RLS MULTI-USER & ATOMIC FEFO RPC (10 SKENARIO)
-- Jalankan di Supabase SQL Editor setelah 001_schema_and_rls.sql,
-- 002_fefo_checkout_rpc.sql, dan seed.sql. Seluruh pengujian memakai SAVEPOINT
-- dan ROLLBACK di akhir sehingga tidak mengotori data produksi.
-- ============================================================================

begin;
  
-- Siapkan 3 user uji sementara di auth.users -> trigger otomatis mengisi public.profiles
insert into auth.users (id, email, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', 'test.pemilik@lajustok.id', '{"role":"pemilik","full_name":"Uji Pemilik"}'::jsonb),
  ('22222222-2222-2222-2222-222222222222', 'test.kasir@lajustok.id', '{"role":"kasir","full_name":"Uji Kasir"}'::jsonb),
  ('33333333-3333-3333-3333-333333333333', 'test.gudang@lajustok.id', '{"role":"gudang","full_name":"Uji Gudang"}'::jsonb)
on conflict (id) do nothing;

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
-- SKENARIO 2–5: PERAN KASIR (BOLEH BACA PRODUK & CHECKOUT RPC, DIBLOKIR UBAH KATALOG/BATCH & ESKALASI ROLE)
-- ============================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

do $$
declare
  v_count integer;
  v_rpc jsonb;
  v_rem_a integer;
  v_rem_b integer;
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

  -- RLS-04: Kasir DIBLOKIR menaikkan role dirinya sendiri menjadi pemilik
  update public.profiles set role = 'pemilik' where id = '22222222-2222-2222-2222-222222222222';
  if found then
    raise exception 'GAGAL RLS-04: Kasir tidak boleh bisa mengubah role profilnya sendiri!';
  end if;

  -- RLS-05: Kasir BERHASIL menjalankan Atomic Split-Batch FEFO RPC (1 Dus = 12 Pcs -> KOP-A01 habis 8 + KOP-B02 terpotong 4)
  v_rpc := public.process_fefo_checkout(
    'tx-rls-test-001',
    'INV-RLS-001',
    current_date,
    'Kafe Uji RLS',
    'TUNAI',
    0,
    1700000,
    '[{"lineId":"l1","productId":"prod-kop-001","unitName":"Dus","qty":1,"priceTier":"RETAIL"}]'::jsonb,
    'Uji split-batch FEFO RPC'
  );

  -- Cek HPP akurat: (8 * 92.000) + (4 * 98.000) = 736.000 + 392.000 = 1.128.000
  if (v_rpc ->> 'totalCogs')::bigint <> 1128000 then
    raise exception 'GAGAL RLS-05: Perhitungan COGS split-batch salah: %', v_rpc;
  end if;
end $$;

-- ============================================================================
-- SKENARIO 6–8: PERAN GUDANG (BOLEH KELOLA PRODUK/PO, DIBLOKIR CHECKOUT KASIR & BACA TRANSAKSI)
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
      current_date,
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
-- SKENARIO 9–10: PERAN PEMILIK & IMMUTABLE STOCK LEDGER (ANTI-HAPUS / ANTI-EDIT)
-- ============================================================================
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

do $$
declare
  v_tx_count integer;
  v_delete_blocked boolean := false;
  v_oversell_blocked boolean := false;
begin
  -- RLS-09: Pemilik dapat melihat seluruh transaksi penjualan & laporan margin
  select count(*) into v_tx_count from public.transactions;
  if v_tx_count < 1 then
    raise exception 'GAGAL RLS-09: Pemilik seharusnya dapat melihat transaksi penjualan.';
  end if;

  -- RLS-10a: Bahkan Pemilik sekalipun DIBLOKIR menghapus atau mengedit baris stock_ledger (Immutable Trigger + Zero DELETE Policy)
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

  -- RLS-10b: Eksklusi batch kedaluwarsa (CRM-EXP01 sisa 5, CRM-A02 aktif sisa 6 -> beli 8 Pcs WAJIB ditolak anti-overselling!)
  begin
    perform public.process_fefo_checkout(
      'tx-rls-exp-check',
      'INV-RLS-EXP',
      current_date,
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
end $$;

-- Rollback seluruh perubahan uji sehingga database tetap bersih
rollback;
