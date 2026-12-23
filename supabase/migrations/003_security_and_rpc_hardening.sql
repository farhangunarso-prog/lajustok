-- ============================================================================
-- LAJUSTOK — MIGRATION 003: SECURITY HARDENING & AUTHORITATIVE RPCs
-- Remediates: DEF-001 (P0), DEF-002 (P0), DEF-003 (P1), DEF-004 (P1),
--             DEF-005 (P1), DEF-007 (P1)
-- Target: PostgreSQL 15+ / Supabase
-- CATATAN: Migration ini untuk ditinjau terlebih dahulu. JANGAN jalankan pada
--          database produksi sebelum disetujui & diuji pada staging.
-- ============================================================================

begin;

-- ============================================================================
-- 1. DEF-001: KUNCI SIGNUP PUBLIK KE ROLE TERENDAH ('kasir') & RPC ADMIN ROLE
-- ============================================================================

-- Trigger signup publik SELALU menetapkan role 'kasir', mengabaikan metadata klien.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, 'user@lajustok.id'),
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      split_part(coalesce(new.email, 'Pengguna'), '@', 1)
    ),
    'kasir'::public.app_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- Cegah penghapusan atau penurunan role 'pemilik' terakhir di sistem.
create or replace function public.protect_last_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_count integer;
begin
  if (tg_op = 'DELETE' and old.role = 'pemilik')
     or (tg_op = 'UPDATE' and old.role = 'pemilik' and new.role <> 'pemilik') then
    select count(*) into v_owner_count
      from public.profiles
     where role = 'pemilik'
       and id <> old.id;

    if v_owner_count = 0 then
      raise exception 'LAST_OWNER_PROTECTED: Tidak dapat menurunkan atau menghapus akun Pemilik terakhir.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_last_owner on public.profiles;
create trigger trg_protect_last_owner
  before update or delete on public.profiles
  for each row execute function public.protect_last_owner();

-- Hanya 'pemilik' terautentikasi (atau service_role via SQL editor) yang boleh mengubah role.
create or replace function public.admin_set_user_role(
  p_user_id uuid,
  p_role public.app_role
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_caller_role public.app_role;
  v_target public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Anda harus login untuk mengubah peran pengguna.';
  end if;

  select role into v_caller_role
    from public.profiles
   where id = v_uid;

  if v_caller_role is distinct from 'pemilik'::public.app_role then
    raise exception 'FORBIDDEN_ROLE: Hanya Pemilik yang dapat menetapkan peran istimewa.';
  end if;

  select * into v_target
    from public.profiles
   where id = p_user_id
   for update;

  if not found then
    raise exception 'USER_NOT_FOUND: Profil pengguna tidak ditemukan.';
  end if;

  update public.profiles
     set role = p_role,
         updated_at = now()
   where id = p_user_id;

  return jsonb_build_object(
    'ok', true,
    'userId', p_user_id,
    'role', p_role::text
  );
end;
$$;

revoke all on function public.admin_set_user_role(uuid, public.app_role) from public, anon;
grant execute on function public.admin_set_user_role(uuid, public.app_role) to authenticated;

-- Perketat policy UPDATE profiles agar tidak terjadi self-update di luar Pemilik.
drop policy if exists profiles_update_owner_only on public.profiles;
create policy profiles_update_owner_only on public.profiles
  for update to authenticated
  using (public.current_user_role() = 'pemilik')
  with check (public.current_user_role() = 'pemilik');

-- ============================================================================
-- 2. DEF-003: CABUT DIRECT WRITE POLICY PADA TABEL OPERASIONAL & LEDGER
--    RLS TETAP AKTIF! Mutasi hanya diizinkan lewat RPC SECURITY DEFINER.
-- ============================================================================

drop policy if exists batches_insert_warehouse on public.batches;
drop policy if exists batches_update_warehouse on public.batches;
drop policy if exists po_insert_warehouse on public.purchase_orders;
drop policy if exists opnames_insert_warehouse on public.opnames;
drop policy if exists writeoffs_insert_warehouse on public.write_offs;
drop policy if exists tx_insert_pos on public.transactions;
drop policy if exists tx_items_insert_pos on public.transaction_items;
drop policy if exists returns_insert_pos on public.returns;
drop policy if exists ledger_insert_role_checked on public.stock_ledger;

-- Defence-in-depth: cabut privilege tulis langsung dari role klien PostgREST.
revoke insert, update, delete on public.batches from anon, authenticated;
revoke insert, update, delete on public.purchase_orders from anon, authenticated;
revoke insert, update, delete on public.transactions from anon, authenticated;
revoke insert, update, delete on public.transaction_items from anon, authenticated;
revoke insert, update, delete on public.returns from anon, authenticated;
revoke insert, update, delete on public.opnames from anon, authenticated;
revoke insert, update, delete on public.write_offs from anon, authenticated;
revoke insert, update, delete on public.stock_ledger from anon, authenticated;

-- ============================================================================
-- 3. SEQUENCE SERVER-SIDE UNTUK NOMOR DOKUMEN AMAN KONKUREN (DEF-007)
-- ============================================================================
create sequence if not exists public.seq_invoice_number start 1;
create sequence if not exists public.seq_po_number start 1;
create sequence if not exists public.seq_return_number start 1;
create sequence if not exists public.seq_opname_number start 1;
create sequence if not exists public.seq_writeoff_number start 1;

-- ============================================================================
-- 4. RPC OTORITATIF: CHECKOUT FEFO (DEF-003, DEF-005, DEF-007)
--    Mendukung lineDiscount & nomor dokumen aman konkuren.
-- ============================================================================
create or replace function public.process_fefo_checkout(
  p_tx_id text,
  p_invoice_number text,
  p_business_date date,
  p_customer_name text,
  p_payment_method public.payment_method,
  p_discount bigint,
  p_cash_received bigint,
  p_lines jsonb,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_actor_role text;
  v_actor_name text;
  v_tx_id text;
  v_invoice_number text;
  v_line jsonb;
  v_prod public.products%rowtype;
  v_batch record;
  v_unit_name text;
  v_input_qty integer;
  v_price_tier text;
  v_unit_factor integer;
  v_base_qty integer;
  v_need integer;
  v_take integer;
  v_unit_price bigint;
  v_line_rev bigint;
  v_line_discount bigint;
  v_line_cogs bigint;
  v_subtotal_rev bigint := 0;
  v_total_line_discount bigint := 0;
  v_total_discount bigint := 0;
  v_total_cogs bigint := 0;
  v_total_rev bigint;
  v_gross_profit bigint;
  v_allocs jsonb;
  v_item_idx integer := 0;
  v_ledger_seq integer := 0;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Anda harus login untuk memproses transaksi kasir.';
  end if;

  select role, full_name
    into v_role, v_actor_name
    from public.profiles
   where id = v_uid;

  if v_role is null or v_role not in ('pemilik', 'kasir') then
    raise exception 'FORBIDDEN_ROLE: Peran % tidak diizinkan membuat transaksi penjualan kasir.', coalesce(v_role::text, 'unknown');
  end if;

  v_actor_role := case v_role when 'pemilik' then 'Pemilik' else 'Kasir' end;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'EMPTY_CART: Keranjang belanja tidak boleh kosong.';
  end if;

  if char_length(trim(coalesce(p_customer_name, ''))) = 0 then
    raise exception 'EMPTY_CUSTOMER: Nama pelanggan wajib diisi.';
  end if;

  v_tx_id := coalesce(nullif(trim(p_tx_id), ''), 'tx-' || gen_random_uuid()::text);
  v_invoice_number := coalesce(
    nullif(trim(p_invoice_number), ''),
    'INV-' || to_char(p_business_date, 'YYYYMMDD') || '-' || lpad(nextval('public.seq_invoice_number')::text, 4, '0')
  );

  create temporary table if not exists _tmp_tx_items (
    id text,
    line_id text,
    product_id text,
    sku text,
    product_name text,
    unit_name text,
    unit_factor integer,
    input_qty integer,
    base_qty integer,
    price_tier text,
    unit_price_base bigint,
    line_revenue bigint,
    line_discount bigint,
    allocations jsonb,
    line_cogs bigint
  ) on commit drop;
  truncate table _tmp_tx_items;

  create temporary table if not exists _tmp_ledger_rows (
    id text,
    product_id text,
    batch_id text,
    batch_code text,
    qty_delta integer,
    balance_after integer,
    unit_cost bigint,
    note text
  ) on commit drop;
  truncate table _tmp_ledger_rows;

  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    v_item_idx := v_item_idx + 1;
    select * into v_prod
      from public.products
     where id = (v_line ->> 'productId')
       and is_active = true;

    if not found then
      raise exception 'PRODUCT_INACTIVE: Produk % tidak ditemukan atau sedang nonaktif.', coalesce(v_line ->> 'productId', '?');
    end if;

    v_unit_name := v_line ->> 'unitName';
    v_input_qty := (v_line ->> 'qty')::integer;
    v_price_tier := coalesce(v_line ->> 'priceTier', 'RETAIL');
    v_line_discount := coalesce((v_line ->> 'lineDiscount')::bigint, 0);

    if v_input_qty is null or v_input_qty <= 0 then
      raise exception 'INVALID_QTY: Kuantitas untuk % harus bilangan bulat positif.', v_prod.sku;
    end if;

    if v_unit_name = v_prod.base_unit then
      v_unit_factor := 1;
    else
      select (elem ->> 'factorToBase')::integer
        into v_unit_factor
        from jsonb_array_elements(v_prod.secondary_units) as elem
       where elem ->> 'unitName' = v_unit_name
       limit 1;

      if v_unit_factor is null or v_unit_factor <= 1 then
        raise exception 'UNKNOWN_UNIT: Satuan % tidak terdaftar pada produk %.', v_unit_name, v_prod.sku;
      end if;
    end if;

    v_base_qty := v_input_qty * v_unit_factor;
    v_need := v_base_qty;
    v_unit_price := case when v_price_tier = 'WHOLESALE' then v_prod.wholesale_price else v_prod.retail_price end;
    v_line_rev := v_base_qty::bigint * v_unit_price;

    if v_line_discount < 0 or v_line_discount > v_line_rev then
      raise exception 'INVALID_LINE_DISCOUNT: Diskon baris untuk % tidak valid.', v_prod.sku;
    end if;

    v_line_cogs := 0;
    v_allocs := '[]'::jsonb;

    for v_batch in
      select id, batch_code, expiry_date, unit_cost, remaining_base_qty
        from public.batches
       where product_id = v_prod.id
         and status = 'ACTIVE'
         and remaining_base_qty > 0
         and expiry_date >= p_business_date
       order by expiry_date asc, received_at asc, id asc
       for update
    loop
      exit when v_need = 0;
      v_take := least(v_batch.remaining_base_qty, v_need);
      v_need := v_need - v_take;
      v_line_cogs := v_line_cogs + (v_take::bigint * v_batch.unit_cost);

      update public.batches
         set remaining_base_qty = remaining_base_qty - v_take,
             status = case when remaining_base_qty - v_take = 0 then 'DEPLETED'::public.batch_status else status end
       where id = v_batch.id;

      v_allocs := v_allocs || jsonb_build_array(
        jsonb_build_object(
          'batchId', v_batch.id,
          'batchCode', v_batch.batch_code,
          'expiryDate', v_batch.expiry_date::text,
          'allocatedBaseQty', v_take,
          'unitCost', v_batch.unit_cost,
          'subtotalCost', v_take::bigint * v_batch.unit_cost
        )
      );

      v_ledger_seq := v_ledger_seq + 1;
      insert into _tmp_ledger_rows (id, product_id, batch_id, batch_code, qty_delta, balance_after, unit_cost, note)
      values (
        v_tx_id || '-led-' || lpad(v_ledger_seq::text, 3, '0'),
        v_prod.id,
        v_batch.id,
        v_batch.batch_code,
        -v_take,
        v_batch.remaining_base_qty - v_take,
        v_batch.unit_cost,
        format('Penjualan ke %s (%s %s, alokasi FEFO %s %s)', trim(p_customer_name), v_input_qty, v_unit_name, v_take, v_prod.base_unit)
      );
    end loop;

    if v_need > 0 then
      raise exception 'INSUFFICIENT_STOCK: Stok layak jual % tidak mencukupi (kurang % %; batch kedaluwarsa dikecualikan otomatis).',
        v_prod.sku, v_need, v_prod.base_unit;
    end if;

    v_subtotal_rev := v_subtotal_rev + v_line_rev;
    v_total_line_discount := v_total_line_discount + v_line_discount;
    v_total_cogs := v_total_cogs + v_line_cogs;

    insert into _tmp_tx_items
    values (
      v_tx_id || '-item-' || lpad(v_item_idx::text, 3, '0'),
      coalesce(v_line ->> 'lineId', 'line-' || v_item_idx::text),
      v_prod.id,
      v_prod.sku,
      v_prod.name,
      v_unit_name,
      v_unit_factor,
      v_input_qty,
      v_base_qty,
      v_price_tier,
      v_unit_price,
      v_line_rev,
      v_line_discount,
      v_allocs,
      v_line_cogs
    );
  end loop;

  v_total_discount := coalesce(p_discount, 0);
  if v_total_discount < v_total_line_discount or v_total_discount > v_subtotal_rev then
    raise exception 'INVALID_DISCOUNT: Total diskon tidak valid atau melebihi subtotal.';
  end if;

  v_total_rev := v_subtotal_rev - v_total_discount;
  if p_payment_method = 'TUNAI' and coalesce(p_cash_received, v_total_rev) < v_total_rev then
    raise exception 'INSUFFICIENT_CASH: Uang tunai diterima kurang dari total tagihan.';
  end if;

  v_gross_profit := v_total_rev - v_total_cogs;

  insert into public.transactions (
    id, invoice_number, business_date, customer_name, payment_method,
    subtotal_revenue, total_discount, total_revenue, cash_received,
    total_cogs, gross_profit, actor_user_id, actor_role, actor_name, notes
  )
  values (
    v_tx_id, v_invoice_number, p_business_date, trim(p_customer_name), p_payment_method,
    v_subtotal_rev, v_total_discount, v_total_rev, coalesce(p_cash_received, v_total_rev),
    v_total_cogs, v_gross_profit, v_uid, v_actor_role, v_actor_name, p_notes
  );

  insert into public.transaction_items (
    id, transaction_id, line_id, product_id, sku, product_name,
    unit_name, unit_factor, input_qty, base_qty, price_tier,
    unit_price_base, line_revenue, line_discount, allocations, line_cogs
  )
  select
    id, v_tx_id, line_id, product_id, sku, product_name,
    unit_name, unit_factor, input_qty, base_qty, price_tier,
    unit_price_base, line_revenue, line_discount, allocations, line_cogs
  from _tmp_tx_items;

  insert into public.stock_ledger (
    id, business_date, type, product_id, batch_id, batch_code,
    qty_delta_base, balance_after_batch_base, unit_cost_base,
    reference_id, reference_code, note, actor_user_id, actor_role, actor_name
  )
  select
    id, p_business_date, 'JUAL_KELUAR'::public.ledger_type, product_id, batch_id, batch_code,
    qty_delta, balance_after, unit_cost,
    v_tx_id, v_invoice_number, note, v_uid, v_actor_role, v_actor_name
  from _tmp_ledger_rows;

  return jsonb_build_object(
    'ok', true,
    'transactionId', v_tx_id,
    'invoiceNumber', v_invoice_number,
    'totalRevenue', v_total_rev,
    'totalCogs', v_total_cogs,
    'grossProfit', v_gross_profit
  );
end;
$$;

revoke all on function public.process_fefo_checkout(
  text, text, date, text, public.payment_method, bigint, bigint, jsonb, text
) from public, anon;
grant execute on function public.process_fefo_checkout(
  text, text, date, text, public.payment_method, bigint, bigint, jsonb, text
) to authenticated;

-- ============================================================================
-- 5. RPC OTORITATIF: RECEIVE PO (DEF-003)
-- ============================================================================
create or replace function public.receive_po_rpc(
  p_po_id text,
  p_po_number text,
  p_batch_id text,
  p_ledger_id text,
  p_supplier_id text,
  p_product_id text,
  p_unit_name text,
  p_qty integer,
  p_unit_cost_base bigint,
  p_batch_code text,
  p_expiry_date date,
  p_business_date date,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_actor_role text;
  v_actor_name text;
  v_prod public.products%rowtype;
  v_sup public.suppliers%rowtype;
  v_factor integer;
  v_base_qty integer;
  v_total_cost bigint;
  v_po_id text;
  v_po_number text;
  v_batch_id text;
  v_ledger_id text;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Anda harus login untuk menerima PO.';
  end if;

  select role, full_name into v_role, v_actor_name from public.profiles where id = v_uid;
  if v_role is null or v_role not in ('pemilik', 'gudang') then
    raise exception 'FORBIDDEN_ROLE: Peran % tidak diizinkan menerima stok masuk (PO).', coalesce(v_role::text, 'unknown');
  end if;
  v_actor_role := case v_role when 'pemilik' then 'Pemilik' else 'Gudang' end;

  select * into v_sup from public.suppliers where id = p_supplier_id;
  if not found then
    raise exception 'SUPPLIER_NOT_FOUND: Supplier tidak ditemukan.';
  end if;

  select * into v_prod from public.products where id = p_product_id;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND: Produk tidak ditemukan.';
  end if;

  if p_qty is null or p_qty <= 0 then
    raise exception 'INVALID_QTY: Kuantitas PO harus bilangan bulat positif.';
  end if;
  if p_unit_cost_base is null or p_unit_cost_base <= 0 then
    raise exception 'INVALID_UNIT_COST: Harga beli satuan dasar harus > 0.';
  end if;
  if char_length(trim(coalesce(p_batch_code, ''))) = 0 then
    raise exception 'EMPTY_BATCH_CODE: Kode batch wajib diisi.';
  end if;
  if p_expiry_date < p_business_date then
    raise exception 'EXPIRED_PO_BATCH: Tanggal kedaluwarsa tidak boleh sebelum tanggal penerimaan.';
  end if;

  if p_unit_name = v_prod.base_unit then
    v_factor := 1;
  else
    select (elem ->> 'factorToBase')::integer
      into v_factor
      from jsonb_array_elements(v_prod.secondary_units) as elem
     where elem ->> 'unitName' = p_unit_name
     limit 1;
    if v_factor is null or v_factor <= 1 then
      raise exception 'UNKNOWN_UNIT: Satuan % tidak terdaftar pada produk %.', p_unit_name, v_prod.sku;
    end if;
  end if;

  v_base_qty := p_qty * v_factor;
  v_total_cost := v_base_qty::bigint * p_unit_cost_base;
  v_po_id := coalesce(nullif(trim(p_po_id), ''), 'po-' || gen_random_uuid()::text);
  v_po_number := coalesce(
    nullif(trim(p_po_number), ''),
    'PO-' || to_char(p_business_date, 'YYYYMMDD') || '-' || lpad(nextval('public.seq_po_number')::text, 4, '0')
  );
  v_batch_id := coalesce(nullif(trim(p_batch_id), ''), 'batch-' || gen_random_uuid()::text);
  v_ledger_id := coalesce(nullif(trim(p_ledger_id), ''), 'ldg-' || gen_random_uuid()::text);

  insert into public.batches (
    id, product_id, supplier_id, po_id, batch_code, expiry_date, received_at,
    unit_cost, initial_base_qty, remaining_base_qty, status, notes
  )
  values (
    v_batch_id, v_prod.id, v_sup.id, v_po_id, trim(p_batch_code), p_expiry_date, p_business_date,
    p_unit_cost_base, v_base_qty, v_base_qty, 'ACTIVE', p_notes
  );

  insert into public.purchase_orders (
    id, po_number, supplier_id, business_date, status, items, total_cost, notes, created_by
  )
  values (
    v_po_id,
    v_po_number,
    v_sup.id,
    p_business_date,
    'RECEIVED',
    jsonb_build_array(
      jsonb_build_object(
        'productId', v_prod.id,
        'sku', v_prod.sku,
        'productName', v_prod.name,
        'unitName', p_unit_name,
        'unitFactor', v_factor,
        'orderQty', p_qty,
        'baseQty', v_base_qty,
        'unitCostBase', p_unit_cost_base,
        'batchCode', trim(p_batch_code),
        'expiryDate', p_expiry_date::text
      )
    ),
    v_total_cost,
    p_notes,
    v_uid
  );

  insert into public.stock_ledger (
    id, business_date, type, product_id, batch_id, batch_code,
    qty_delta_base, balance_after_batch_base, unit_cost_base,
    reference_id, reference_code, note, actor_user_id, actor_role, actor_name
  )
  values (
    v_ledger_id,
    p_business_date,
    'PO_MASUK',
    v_prod.id,
    v_batch_id,
    trim(p_batch_code),
    v_base_qty,
    v_base_qty,
    p_unit_cost_base,
    v_po_id,
    v_po_number,
    format('Penerimaan PO dari %s (%s %s = %s %s)', v_sup.name, p_qty, p_unit_name, v_base_qty, v_prod.base_unit),
    v_uid,
    v_actor_role,
    v_actor_name
  );

  return jsonb_build_object('ok', true, 'poId', v_po_id, 'batchId', v_batch_id, 'totalCost', v_total_cost);
end;
$$;

revoke all on function public.receive_po_rpc(
  text, text, text, text, text, text, text, integer, bigint, text, date, date, text
) from public, anon;
grant execute on function public.receive_po_rpc(
  text, text, text, text, text, text, text, integer, bigint, text, date, date, text
) to authenticated;

-- ============================================================================
-- 6. RPC OTORITATIF: RETUR PENJUALAN (DEF-003 & DEF-004 PRORATED REFUND)
-- ============================================================================
create or replace function public.process_return_rpc(
  p_return_id text,
  p_return_number text,
  p_transaction_id text,
  p_line_id text,
  p_return_base_qty integer,
  p_condition public.return_condition,
  p_reason text,
  p_business_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_actor_role text;
  v_actor_name text;
  v_tx public.transactions%rowtype;
  v_item public.transaction_items%rowtype;
  v_already_returned integer;
  v_already_refunded_line bigint;
  v_already_refunded_tx bigint;
  v_sum_line_disc bigint;
  v_tx_level_disc bigint;
  v_sum_net_before bigint;
  v_last_eligible_line_id text;
  v_disc_iter record;
  v_alloc_so_far bigint := 0;
  v_item_net_before bigint;
  v_prorated_disc bigint := 0;
  v_effective_net_line bigint;
  v_target_cumulative bigint;
  v_refund_amount bigint;
  v_new_total_returned integer;
  v_return_id text;
  v_return_number text;
  v_orig_alloc jsonb;
  v_prev_ret_batch integer;
  v_avail_batch integer;
  v_restore_qty integer;
  v_need integer;
  v_cogs_reversed bigint := 0;
  v_restored jsonb := '[]'::jsonb;
  v_ledger_seq integer := 0;
  v_batch_rec public.batches%rowtype;
  v_new_bal integer;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Anda harus login untuk memproses retur.';
  end if;

  select role, full_name into v_role, v_actor_name from public.profiles where id = v_uid;
  if v_role is null or v_role not in ('pemilik', 'kasir') then
    raise exception 'FORBIDDEN_ROLE: Peran % tidak diizinkan memproses retur.', coalesce(v_role::text, 'unknown');
  end if;
  v_actor_role := case v_role when 'pemilik' then 'Pemilik' else 'Kasir' end;

  if p_return_base_qty is null or p_return_base_qty <= 0 then
    raise exception 'INVALID_RETURN_QTY: Kuantitas retur harus bilangan bulat > 0.';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'EMPTY_RETURN_REASON: Alasan retur wajib diisi.';
  end if;

  select * into v_tx from public.transactions where id = p_transaction_id for update;
  if not found then
    raise exception 'TRANSACTION_NOT_FOUND: Transaksi asal tidak ditemukan.';
  end if;

  select * into v_item
    from public.transaction_items
   where transaction_id = p_transaction_id
     and line_id = p_line_id;
  if not found then
    raise exception 'LINE_NOT_FOUND: Baris item transaksi tidak ditemukan.';
  end if;

  select coalesce(sum(base_qty), 0), coalesce(sum(refund_amount), 0)
    into v_already_returned, v_already_refunded_line
    from public.returns
   where transaction_id = p_transaction_id
     and line_id = p_line_id;

  if p_return_base_qty > (v_item.base_qty - v_already_returned) then
    raise exception 'OVER_RETURN: Jumlah retur melebihi sisa kuantitas yang dapat diretur.';
  end if;

  select coalesce(sum(refund_amount), 0)
    into v_already_refunded_tx
    from public.returns
   where transaction_id = p_transaction_id;

  -- Prorata diskon level transaksi secara deterministik & exact integer
  select
    coalesce(sum(line_discount), 0),
    coalesce(sum(greatest(0, line_revenue - line_discount)), 0)
    into v_sum_line_disc, v_sum_net_before
    from public.transaction_items
   where transaction_id = p_transaction_id;

  v_tx_level_disc := greatest(0, v_tx.total_discount - v_sum_line_disc);

  select line_id
    into v_last_eligible_line_id
    from public.transaction_items
   where transaction_id = p_transaction_id
     and greatest(0, line_revenue - line_discount) > 0
   order by id desc
   limit 1;

  v_item_net_before := greatest(0, v_item.line_revenue - v_item.line_discount);
  if v_tx_level_disc > 0 and v_sum_net_before > 0 and v_item_net_before > 0 then
    for v_disc_iter in
      select line_id, greatest(0, line_revenue - line_discount) as net_before
        from public.transaction_items
       where transaction_id = p_transaction_id
         and greatest(0, line_revenue - line_discount) > 0
       order by id asc
    loop
      if v_disc_iter.line_id = v_last_eligible_line_id then
        v_prorated_disc := least(v_disc_iter.net_before, greatest(0, v_tx_level_disc - v_alloc_so_far));
      else
        v_prorated_disc := least(v_disc_iter.net_before, (v_tx_level_disc * v_disc_iter.net_before) / v_sum_net_before);
      end if;
      v_alloc_so_far := v_alloc_so_far + v_prorated_disc;
      exit when v_disc_iter.line_id = p_line_id;
    end loop;
  end if;

  v_effective_net_line := greatest(0, v_item_net_before - v_prorated_disc);
  v_new_total_returned := v_already_returned + p_return_base_qty;

  if v_new_total_returned = v_item.base_qty then
    v_refund_amount := greatest(0, v_effective_net_line - v_already_refunded_line);
  else
    v_target_cumulative := round((v_effective_net_line::numeric * v_new_total_returned) / v_item.base_qty)::bigint;
    v_refund_amount := greatest(0, v_target_cumulative - v_already_refunded_line);
  end if;

  v_refund_amount := least(v_refund_amount, greatest(0, v_tx.total_revenue - v_already_refunded_tx));

  v_return_id := coalesce(nullif(trim(p_return_id), ''), 'ret-' || gen_random_uuid()::text);
  v_return_number := coalesce(
    nullif(trim(p_return_number), ''),
    'RET-' || to_char(p_business_date, 'YYYYMMDD') || '-' || lpad(nextval('public.seq_return_number')::text, 4, '0')
  );

  v_need := p_return_base_qty;
  for v_orig_alloc in select * from jsonb_array_elements(v_item.allocations)
  loop
    exit when v_need = 0;

    select coalesce(sum((r_alloc ->> 'allocatedBaseQty')::integer), 0)
      into v_prev_ret_batch
      from public.returns r,
           jsonb_array_elements(r.restored_allocations) as r_alloc
     where r.transaction_id = p_transaction_id
       and r.line_id = p_line_id
       and r_alloc ->> 'batchId' = v_orig_alloc ->> 'batchId';

    v_avail_batch := (v_orig_alloc ->> 'allocatedBaseQty')::integer - v_prev_ret_batch;
    continue when v_avail_batch <= 0;

    v_restore_qty := least(v_need, v_avail_batch);
    v_need := v_need - v_restore_qty;
    v_cogs_reversed := v_cogs_reversed + (v_restore_qty::bigint * (v_orig_alloc ->> 'unitCost')::bigint);

    v_restored := v_restored || jsonb_build_array(
      jsonb_build_object(
        'batchId', v_orig_alloc ->> 'batchId',
        'batchCode', v_orig_alloc ->> 'batchCode',
        'expiryDate', v_orig_alloc ->> 'expiryDate',
        'allocatedBaseQty', v_restore_qty,
        'unitCost', (v_orig_alloc ->> 'unitCost')::bigint,
        'subtotalCost', v_restore_qty::bigint * (v_orig_alloc ->> 'unitCost')::bigint
      )
    );

    select * into v_batch_rec
      from public.batches
     where id = v_orig_alloc ->> 'batchId'
     for update;

    if p_condition = 'SELLABLE' then
      v_new_bal := v_batch_rec.remaining_base_qty + v_restore_qty;
      update public.batches
         set remaining_base_qty = v_new_bal,
             status = case when status = 'DEPLETED' then 'ACTIVE'::public.batch_status else status end
       where id = v_batch_rec.id;
    else
      v_new_bal := v_batch_rec.remaining_base_qty;
    end if;

    v_ledger_seq := v_ledger_seq + 1;
    insert into public.stock_ledger (
      id, business_date, type, product_id, batch_id, batch_code,
      qty_delta_base, balance_after_batch_base, unit_cost_base,
      reference_id, reference_code, note, actor_user_id, actor_role, actor_name
    )
    values (
      v_return_id || '-led-' || lpad(v_ledger_seq::text, 3, '0'),
      p_business_date,
      case when p_condition = 'SELLABLE' then 'RETUR_MASUK'::public.ledger_type else 'RETUR_RUSAK'::public.ledger_type end,
      v_item.product_id,
      v_batch_rec.id,
      v_orig_alloc ->> 'batchCode',
      case when p_condition = 'SELLABLE' then v_restore_qty else 0 end,
      v_new_bal,
      (v_orig_alloc ->> 'unitCost')::bigint,
      v_return_id,
      v_return_number,
      case
        when p_condition = 'SELLABLE' then format('Retur layak jual dari %s (%s unit): %s', v_tx.invoice_number, v_restore_qty, trim(p_reason))
        else format('Retur rusak dari %s (%s unit, tidak menambah stok layak jual): %s', v_tx.invoice_number, v_restore_qty, trim(p_reason))
      end,
      v_uid,
      v_actor_role,
      v_actor_name
    );
  end loop;

  insert into public.returns (
    id, return_number, transaction_id, invoice_number, line_id, product_id,
    business_date, base_qty, condition, reason, restored_allocations,
    refund_amount, cogs_reversed, created_by
  )
  values (
    v_return_id, v_return_number, p_transaction_id, v_tx.invoice_number, p_line_id, v_item.product_id,
    p_business_date, p_return_base_qty, p_condition, trim(p_reason), v_restored,
    v_refund_amount, v_cogs_reversed, v_uid
  );

  return jsonb_build_object(
    'ok', true,
    'returnId', v_return_id,
    'refundAmount', v_refund_amount,
    'cogsReversed', v_cogs_reversed
  );
end;
$$;

revoke all on function public.process_return_rpc(
  text, text, text, text, integer, public.return_condition, text, date
) from public, anon;
grant execute on function public.process_return_rpc(
  text, text, text, text, integer, public.return_condition, text, date
) to authenticated;

-- ============================================================================
-- 7. RPC OTORITATIF: ATOMIC MULTI-BATCH STOCK OPNAME (DEF-003 & DEF-007)
-- ============================================================================
create or replace function public.reconcile_opname_batch_rpc(
  p_items jsonb,
  p_business_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_actor_role text;
  v_actor_name text;
  v_item jsonb;
  v_batch public.batches%rowtype;
  v_batch_id text;
  v_physical integer;
  v_reason text;
  v_diff integer;
  v_opn_id text;
  v_opn_number text;
  v_ledger_id text;
  v_seen_ids text[] := array[]::text[];
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Anda harus login untuk menyimpan stock opname.';
  end if;

  select role, full_name into v_role, v_actor_name from public.profiles where id = v_uid;
  if v_role is null or v_role not in ('pemilik', 'gudang') then
    raise exception 'FORBIDDEN_ROLE: Peran % tidak diizinkan menjalankan stock opname.', coalesce(v_role::text, 'unknown');
  end if;
  v_actor_role := case v_role when 'pemilik' then 'Pemilik' else 'Gudang' end;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_OPNAME_BATCH: Tidak ada batch opname untuk disimpan.';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_batch_id := v_item ->> 'batchId';
    v_physical := (v_item ->> 'physicalBaseQty')::integer;
    v_reason := trim(coalesce(v_item ->> 'reason', ''));

    if v_batch_id is null or v_batch_id = any(v_seen_ids) then
      raise exception 'DUPLICATE_OPNAME_BATCH: Batch % duplikat atau kosong dalam satu rekonsiliasi.', coalesce(v_batch_id, '?');
    end if;
    v_seen_ids := array_append(v_seen_ids, v_batch_id);

    if v_physical is null or v_physical < 0 then
      raise exception 'INVALID_PHYSICAL_QTY: Hitungan fisik untuk batch % harus bilangan bulat >= 0.', v_batch_id;
    end if;

    select * into v_batch from public.batches where id = v_batch_id for update;
    if not found then
      raise exception 'BATCH_NOT_FOUND: Batch % tidak ditemukan.', v_batch_id;
    end if;
    if v_batch.status = 'WRITTEN_OFF' then
      raise exception 'BATCH_WRITTEN_OFF: Batch % sudah di-write-off.', v_batch.batch_code;
    end if;

    v_diff := v_physical - v_batch.remaining_base_qty;
    if v_diff <> 0 and char_length(v_reason) = 0 then
      raise exception 'REASON_REQUIRED_FOR_DIFF: Alasan wajib diisi untuk selisih batch %.', v_batch.batch_code;
    end if;

    update public.batches
       set remaining_base_qty = v_physical,
           status = case
             when v_physical = 0 and status = 'ACTIVE' then 'DEPLETED'::public.batch_status
             when v_physical > 0 and status = 'DEPLETED' then 'ACTIVE'::public.batch_status
             else status
           end
     where id = v_batch.id;

    v_opn_id := coalesce(nullif(trim(v_item ->> 'id'), ''), 'opn-' || gen_random_uuid()::text);
    v_opn_number := coalesce(
      nullif(trim(v_item ->> 'opnameNumber'), ''),
      'OPN-' || to_char(p_business_date, 'YYYYMMDD') || '-' || lpad(nextval('public.seq_opname_number')::text, 4, '0')
    );
    v_ledger_id := coalesce(nullif(trim(v_item ->> 'ledgerId'), ''), 'ldg-' || gen_random_uuid()::text);

    insert into public.opnames (
      id, opname_number, business_date, batch_id, product_id,
      system_base_qty, physical_base_qty, diff_base_qty, reason, created_by
    )
    values (
      v_opn_id, v_opn_number, p_business_date, v_batch.id, v_batch.product_id,
      v_batch.remaining_base_qty, v_physical, v_diff,
      case when char_length(v_reason) > 0 then v_reason else 'Hasil stock opname sesuai buku' end,
      v_uid
    );

    insert into public.stock_ledger (
      id, business_date, type, product_id, batch_id, batch_code,
      qty_delta_base, balance_after_batch_base, unit_cost_base,
      reference_id, reference_code, note, actor_user_id, actor_role, actor_name
    )
    values (
      v_ledger_id,
      p_business_date,
      'OPNAME_KOREKSI',
      v_batch.product_id,
      v_batch.id,
      v_batch.batch_code,
      v_diff,
      v_physical,
      v_batch.unit_cost,
      v_opn_id,
      v_opn_number,
      format('Stock opname (buku %s -> fisik %s, selisih %s): %s',
        v_batch.remaining_base_qty,
        v_physical,
        case when v_diff >= 0 then '+' || v_diff::text else v_diff::text end,
        case when char_length(v_reason) > 0 then v_reason else 'Hasil stock opname sesuai buku' end
      ),
      v_uid,
      v_actor_role,
      v_actor_name
    );

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'reconciledCount', v_count);
end;
$$;

revoke all on function public.reconcile_opname_batch_rpc(jsonb, date) from public, anon;
grant execute on function public.reconcile_opname_batch_rpc(jsonb, date) to authenticated;

-- ============================================================================
-- 8. RPC OTORITATIF: WRITE-OFF BATCH (DEF-003)
-- ============================================================================
create or replace function public.write_off_batch_rpc(
  p_wo_id text,
  p_wo_number text,
  p_ledger_id text,
  p_batch_id text,
  p_reason text,
  p_business_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_actor_role text;
  v_actor_name text;
  v_batch public.batches%rowtype;
  v_wo_id text;
  v_wo_number text;
  v_ledger_id text;
  v_loss_value bigint;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Anda harus login untuk melakukan write-off.';
  end if;

  select role, full_name into v_role, v_actor_name from public.profiles where id = v_uid;
  if v_role is null or v_role not in ('pemilik', 'gudang') then
    raise exception 'FORBIDDEN_ROLE: Peran % tidak diizinkan melakukan write-off.', coalesce(v_role::text, 'unknown');
  end if;
  v_actor_role := case v_role when 'pemilik' then 'Pemilik' else 'Gudang' end;

  if char_length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'EMPTY_WRITEOFF_REASON: Alasan write-off wajib diisi.';
  end if;

  select * into v_batch from public.batches where id = p_batch_id for update;
  if not found then
    raise exception 'BATCH_NOT_FOUND: Batch tidak ditemukan.';
  end if;
  if v_batch.status = 'WRITTEN_OFF' then
    raise exception 'ALREADY_WRITTEN_OFF: Batch ini sudah pernah di-write-off.';
  end if;
  if v_batch.remaining_base_qty <= 0 then
    raise exception 'ZERO_BATCH_STOCK: Batch tidak memiliki sisa stok.';
  end if;

  v_loss_value := v_batch.remaining_base_qty::bigint * v_batch.unit_cost;
  v_wo_id := coalesce(nullif(trim(p_wo_id), ''), 'wo-' || gen_random_uuid()::text);
  v_wo_number := coalesce(
    nullif(trim(p_wo_number), ''),
    'WO-' || to_char(p_business_date, 'YYYYMMDD') || '-' || lpad(nextval('public.seq_writeoff_number')::text, 4, '0')
  );
  v_ledger_id := coalesce(nullif(trim(p_ledger_id), ''), 'ldg-' || gen_random_uuid()::text);

  update public.batches
     set remaining_base_qty = 0,
         status = 'WRITTEN_OFF'::public.batch_status
   where id = v_batch.id;

  insert into public.write_offs (
    id, write_off_number, business_date, batch_id, product_id,
    written_off_base_qty, unit_cost, loss_value, reason, created_by
  )
  values (
    v_wo_id, v_wo_number, p_business_date, v_batch.id, v_batch.product_id,
    v_batch.remaining_base_qty, v_batch.unit_cost, v_loss_value, trim(p_reason), v_uid
  );

  insert into public.stock_ledger (
    id, business_date, type, product_id, batch_id, batch_code,
    qty_delta_base, balance_after_batch_base, unit_cost_base,
    reference_id, reference_code, note, actor_user_id, actor_role, actor_name
  )
  values (
    v_ledger_id,
    p_business_date,
    'WRITE_OFF',
    v_batch.product_id,
    v_batch.id,
    v_batch.batch_code,
    -v_batch.remaining_base_qty,
    0,
    v_batch.unit_cost,
    v_wo_id,
    v_wo_number,
    format('Write-off batch %s (%s unit): %s', v_batch.batch_code, v_batch.remaining_base_qty, trim(p_reason)),
    v_uid,
    v_actor_role,
    v_actor_name
  );

  return jsonb_build_object('ok', true, 'writeOffId', v_wo_id, 'lossValue', v_loss_value);
end;
$$;

revoke all on function public.write_off_batch_rpc(
  text, text, text, text, text, date
) from public, anon;
grant execute on function public.write_off_batch_rpc(
  text, text, text, text, text, date
) to authenticated;

-- ============================================================================
-- 9. RPC BOOTSTRAP ATOMIK UNTUK DATABASE KOSONG (DEF-002)
--    Hanya berjalan jika seluruh tabel utama benar-benar kosong; menolak
--    penimpaan parsial pada database yang sudah memiliki data operasional.
-- ============================================================================
create or replace function public.bootstrap_empty_demo_rpc(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_row jsonb;
  v_tx jsonb;
  v_item jsonb;
  v_item_idx integer;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Anda harus login untuk bootstrap database.';
  end if;

  select role into v_role from public.profiles where id = v_uid;
  if v_role is distinct from 'pemilik'::public.app_role then
    raise exception 'FORBIDDEN_ROLE: Hanya Pemilik yang diizinkan melakukan bootstrap awal database.';
  end if;

  if exists (select 1 from public.suppliers limit 1)
     or exists (select 1 from public.products limit 1)
     or exists (select 1 from public.batches limit 1)
     or exists (select 1 from public.transactions limit 1)
     or exists (select 1 from public.stock_ledger limit 1) then
    raise exception 'DATABASE_NOT_EMPTY: Bootstrap hanya diizinkan pada database kosong. Gunakan prosedur restore DBA untuk database aktif.';
  end if;

  -- Suppliers
  for v_row in select * from jsonb_array_elements(coalesce(p_payload -> 'suppliers', '[]'::jsonb))
  loop
    insert into public.suppliers (id, code, name, contact_name, phone, address, lead_time_days)
    values (
      v_row ->> 'id', v_row ->> 'code', v_row ->> 'name',
      coalesce(v_row ->> 'contactName', '-'), coalesce(v_row ->> 'phone', '-'),
      coalesce(v_row ->> 'address', '-'), (v_row ->> 'leadTimeDays')::integer
    );
  end loop;

  -- Products
  for v_row in select * from jsonb_array_elements(coalesce(p_payload -> 'products', '[]'::jsonb))
  loop
    insert into public.products (
      id, sku, name, category, base_unit, secondary_units, primary_purchase_unit,
      retail_price, wholesale_price, reorder_point, target_stock, supplier_id, is_active
    )
    values (
      v_row ->> 'id', v_row ->> 'sku', v_row ->> 'name', v_row ->> 'category',
      v_row ->> 'baseUnit', coalesce(v_row -> 'secondaryUnits', '[]'::jsonb),
      v_row ->> 'primaryPurchaseUnit', (v_row ->> 'retailPrice')::bigint,
      (v_row ->> 'wholesalePrice')::bigint, (v_row ->> 'reorderPoint')::integer,
      (v_row ->> 'targetStock')::integer, v_row ->> 'supplierId',
      coalesce((v_row ->> 'isActive')::boolean, true)
    );
  end loop;

  -- Batches
  for v_row in select * from jsonb_array_elements(coalesce(p_payload -> 'batches', '[]'::jsonb))
  loop
    insert into public.batches (
      id, product_id, supplier_id, po_id, batch_code, expiry_date, received_at,
      unit_cost, initial_base_qty, remaining_base_qty, status, notes
    )
    values (
      v_row ->> 'id',
      v_row ->> 'productId',
      coalesce(
        (select supplier_id from public.products where id = (v_row ->> 'productId')),
        (select id from public.suppliers limit 1)
      ),
      v_row ->> 'poId',
      v_row ->> 'batchCode',
      (v_row ->> 'expiryDate')::date,
      (v_row ->> 'receivedAt')::date,
      (v_row ->> 'unitCost')::bigint,
      (v_row ->> 'initialBaseQty')::integer,
      (v_row ->> 'remainingBaseQty')::integer,
      (v_row ->> 'status')::public.batch_status,
      v_row ->> 'notes'
    );
  end loop;

  -- Purchase Orders
  for v_row in select * from jsonb_array_elements(coalesce(p_payload -> 'purchaseOrders', '[]'::jsonb))
  loop
    insert into public.purchase_orders (
      id, po_number, supplier_id, business_date, status, items, total_cost, notes, created_by
    )
    values (
      v_row ->> 'id', v_row ->> 'poNumber', v_row ->> 'supplierId',
      (v_row ->> 'businessDate')::date, coalesce(v_row ->> 'status', 'RECEIVED'),
      coalesce(v_row -> 'items', '[]'::jsonb), (v_row ->> 'totalCost')::bigint,
      v_row ->> 'notes', v_uid
    );
  end loop;

  -- Transactions & Items
  for v_tx in select * from jsonb_array_elements(coalesce(p_payload -> 'transactions', '[]'::jsonb))
  loop
    insert into public.transactions (
      id, invoice_number, business_date, customer_name, payment_method,
      subtotal_revenue, total_discount, total_revenue, cash_received,
      total_cogs, gross_profit, actor_user_id, actor_role, actor_name, notes
    )
    values (
      v_tx ->> 'id', v_tx ->> 'invoiceNumber', (v_tx ->> 'businessDate')::date,
      v_tx ->> 'customerName', (v_tx ->> 'paymentMethod')::public.payment_method,
      (v_tx ->> 'subtotalRevenue')::bigint, coalesce((v_tx ->> 'totalDiscount')::bigint, 0),
      (v_tx ->> 'totalRevenue')::bigint,
      coalesce((v_tx ->> 'cashReceived')::bigint, (v_tx ->> 'totalRevenue')::bigint),
      (v_tx ->> 'totalCogs')::bigint, (v_tx ->> 'grossProfit')::bigint,
      v_uid, coalesce(v_tx ->> 'actorRole', 'Kasir'), coalesce(v_tx ->> 'actorName', 'Kasir'),
      v_tx ->> 'notes'
    );

    v_item_idx := 0;
    for v_item in select * from jsonb_array_elements(coalesce(v_tx -> 'items', '[]'::jsonb))
    loop
      v_item_idx := v_item_idx + 1;
      insert into public.transaction_items (
        id, transaction_id, line_id, product_id, sku, product_name,
        unit_name, unit_factor, input_qty, base_qty, price_tier,
        unit_price_base, line_revenue, line_discount, allocations, line_cogs
      )
      values (
        (v_tx ->> 'id') || '-item-' || lpad(v_item_idx::text, 3, '0'),
        v_tx ->> 'id',
        v_item ->> 'lineId',
        v_item ->> 'productId',
        v_item ->> 'sku',
        v_item ->> 'productName',
        v_item ->> 'unitName',
        (v_item ->> 'unitFactor')::integer,
        (v_item ->> 'inputQty')::integer,
        (v_item ->> 'baseQty')::integer,
        v_item ->> 'priceTier',
        (v_item ->> 'unitPriceBase')::bigint,
        (v_item ->> 'lineRevenue')::bigint,
        coalesce((v_item ->> 'lineDiscount')::bigint, 0),
        coalesce(v_item -> 'allocations', '[]'::jsonb),
        (v_item ->> 'lineCogs')::bigint
      );
    end loop;
  end loop;

  -- Returns
  for v_row in select * from jsonb_array_elements(coalesce(p_payload -> 'returns', '[]'::jsonb))
  loop
    insert into public.returns (
      id, return_number, transaction_id, invoice_number, line_id, product_id,
      business_date, base_qty, condition, reason, restored_allocations,
      refund_amount, cogs_reversed, created_by
    )
    values (
      v_row ->> 'id', v_row ->> 'returnNumber', v_row ->> 'transactionId',
      v_row ->> 'invoiceNumber', v_row ->> 'lineId', v_row ->> 'productId',
      (v_row ->> 'businessDate')::date, (v_row ->> 'baseQty')::integer,
      (v_row ->> 'condition')::public.return_condition, v_row ->> 'reason',
      coalesce(v_row -> 'restoredAllocations', '[]'::jsonb),
      (v_row ->> 'refundAmount')::bigint, (v_row ->> 'cogsReversed')::bigint,
      v_uid
    );
  end loop;

  -- Opnames
  for v_row in select * from jsonb_array_elements(coalesce(p_payload -> 'opnames', '[]'::jsonb))
  loop
    insert into public.opnames (
      id, opname_number, business_date, batch_id, product_id,
      system_base_qty, physical_base_qty, diff_base_qty, reason, created_by
    )
    values (
      v_row ->> 'id', v_row ->> 'opnameNumber', (v_row ->> 'businessDate')::date,
      v_row ->> 'batchId', v_row ->> 'productId', (v_row ->> 'systemBaseQty')::integer,
      (v_row ->> 'physicalBaseQty')::integer, (v_row ->> 'diffBaseQty')::integer,
      v_row ->> 'reason', v_uid
    );
  end loop;

  -- Write-Offs
  for v_row in select * from jsonb_array_elements(coalesce(p_payload -> 'writeOffs', '[]'::jsonb))
  loop
    insert into public.write_offs (
      id, write_off_number, business_date, batch_id, product_id,
      written_off_base_qty, unit_cost, loss_value, reason, created_by
    )
    values (
      v_row ->> 'id', v_row ->> 'writeOffNumber', (v_row ->> 'businessDate')::date,
      v_row ->> 'batchId', v_row ->> 'productId', (v_row ->> 'writtenOffBaseQty')::integer,
      (v_row ->> 'unitCostBase')::bigint, (v_row ->> 'lossValue')::bigint,
      v_row ->> 'reason', v_uid
    );
  end loop;

  -- Stock Ledger (immutable append-only)
  for v_row in select * from jsonb_array_elements(coalesce(p_payload -> 'ledger', '[]'::jsonb))
  loop
    insert into public.stock_ledger (
      id, business_date, type, product_id, batch_id, batch_code,
      qty_delta_base, balance_after_batch_base, unit_cost_base,
      reference_id, reference_code, note, actor_user_id, actor_role, actor_name
    )
    values (
      v_row ->> 'id', (v_row ->> 'businessDate')::date, (v_row ->> 'type')::public.ledger_type,
      v_row ->> 'productId', v_row ->> 'batchId', v_row ->> 'batchCode',
      (v_row ->> 'qtyDeltaBase')::integer, (v_row ->> 'balanceAfterBatchBase')::integer,
      (v_row ->> 'unitCostBase')::bigint, v_row ->> 'referenceId',
      v_row ->> 'referenceCode', coalesce(v_row ->> 'note', ''),
      v_uid, coalesce(v_row ->> 'actorRole', 'Gudang'), coalesce(v_row ->> 'actorName', 'Staf Gudang')
    );
  end loop;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.bootstrap_empty_demo_rpc(jsonb) from public, anon;
grant execute on function public.bootstrap_empty_demo_rpc(jsonb) to authenticated;

commit;
