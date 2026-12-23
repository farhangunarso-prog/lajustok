-- ============================================================================
-- LAJUSTOK — MIGRATION 002: ATOMIC SERVER-SIDE FEFO CHECKOUT RPC (FOR UPDATE)
-- Mencegah race condition & overselling saat multi-kasir bertransaksi bersamaan.
-- ============================================================================

begin;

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
  v_line_cogs bigint;
  v_subtotal_rev bigint := 0;
  v_total_cogs bigint := 0;
  v_total_rev bigint;
  v_gross_profit bigint;
  v_allocs jsonb;
  v_item_idx integer := 0;
  v_ledger_seq integer := 0;
begin
  -- 1. Verifikasi autentikasi & otorisasi peran (hanya Pemilik & Kasir; Gudang diblokir!)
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

  v_actor_role := case v_role
    when 'pemilik' then 'Pemilik'
    else 'Kasir'
  end;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'EMPTY_CART: Keranjang belanja tidak boleh kosong.';
  end if;

  if char_length(trim(coalesce(p_customer_name, ''))) = 0 then
    raise exception 'EMPTY_CUSTOMER: Nama pelanggan wajib diisi.';
  end if;

  -- Buat tabel sementara dalam transaksi ini untuk menampung item sebelum header ditulis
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

  -- 2. Iterasi baris keranjang & kunci batch aktif berurutan FEFO (FOR UPDATE)
  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    v_item_idx := v_item_idx + 1;
    select * into v_prod
      from public.products
     where id = (v_line ->> 'productId')
       and is_active = true;

    if not found then
      raise exception 'PRODUCT_NOT_AVAILABLE: Produk % tidak ditemukan atau nonaktif.', coalesce(v_line ->> 'productId', '?');
    end if;

    v_unit_name := v_line ->> 'unitName';
    v_input_qty := (v_line ->> 'qty')::integer;
    v_price_tier := coalesce(v_line ->> 'priceTier', 'RETAIL');

    if v_input_qty is null or v_input_qty <= 0 then
      raise exception 'INVALID_QTY: Kuantitas untuk % harus bilangan bulat positif.', v_prod.sku;
    end if;

    -- Resolusi faktor konversi satuan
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
    v_line_cogs := 0;
    v_allocs := '[]'::jsonb;

    -- Kunci baris batch aktif yang BELUM kedaluwarsa dengan urutan FEFO ketat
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
        p_tx_id || '-led-' || lpad(v_ledger_seq::text, 2, '0'),
        v_prod.id,
        v_batch.id,
        v_batch.batch_code,
        -v_take,
        v_batch.remaining_base_qty - v_take,
        v_batch.unit_cost,
        format('Penjualan ke %s (%s %s, alokasi FEFO %s %s)', trim(p_customer_name), v_input_qty, v_unit_name, v_take, v_prod.base_unit)
      );
    end loop;

    -- Anti-overselling atomik: rollback seluruh transaksi bila stok layak jual kurang
    if v_need > 0 then
      raise exception 'INSUFFICIENT_STOCK: Stok layak jual % tidak mencukupi (kurang % %; batch kedaluwarsa dikecualikan otomatis).',
        v_prod.sku, v_need, v_prod.base_unit;
    end if;

    v_subtotal_rev := v_subtotal_rev + v_line_rev;
    v_total_cogs := v_total_cogs + v_line_cogs;

    insert into _tmp_tx_items
    values (
      p_tx_id || '-item-' || lpad(v_item_idx::text, 2, '0'),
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
      v_allocs,
      v_line_cogs
    );
  end loop;

  if coalesce(p_discount, 0) < 0 or coalesce(p_discount, 0) > v_subtotal_rev then
    raise exception 'INVALID_DISCOUNT: Diskon tidak boleh negatif atau melebihi subtotal.';
  end if;

  v_total_rev := v_subtotal_rev - coalesce(p_discount, 0);
  if p_payment_method = 'TUNAI' and coalesce(p_cash_received, v_total_rev) < v_total_rev then
    raise exception 'INSUFFICIENT_CASH: Uang tunai diterima kurang dari total tagihan.';
  end if;

  v_gross_profit := v_total_rev - v_total_cogs;

  -- 3. Tulis header transaksi, detail item, dan entri immutable stock_ledger
  insert into public.transactions (
    id, invoice_number, business_date, customer_name, payment_method,
    subtotal_revenue, total_discount, total_revenue, cash_received,
    total_cogs, gross_profit, actor_user_id, actor_role, actor_name, notes
  )
  values (
    p_tx_id, p_invoice_number, p_business_date, trim(p_customer_name), p_payment_method,
    v_subtotal_rev, coalesce(p_discount, 0), v_total_rev, coalesce(p_cash_received, v_total_rev),
    v_total_cogs, v_gross_profit, v_uid, v_actor_role, v_actor_name, p_notes
  );

  insert into public.transaction_items (
    id, transaction_id, line_id, product_id, sku, product_name,
    unit_name, unit_factor, input_qty, base_qty, price_tier,
    unit_price_base, line_revenue, line_discount, allocations, line_cogs
  )
  select
    id, p_tx_id, line_id, product_id, sku, product_name,
    unit_name, unit_factor, input_qty, base_qty, price_tier,
    unit_price_base, line_revenue, 0, allocations, line_cogs
  from _tmp_tx_items;

  insert into public.stock_ledger (
    id, business_date, type, product_id, batch_id, batch_code,
    qty_delta_base, balance_after_batch_base, unit_cost_base,
    reference_id, reference_code, note, actor_user_id, actor_role, actor_name
  )
  select
    id, p_business_date, 'JUAL_KELUAR'::public.ledger_type, product_id, batch_id, batch_code,
    qty_delta, balance_after, unit_cost,
    p_tx_id, p_invoice_number, note, v_uid, v_actor_role, v_actor_name
  from _tmp_ledger_rows;

  return jsonb_build_object(
    'ok', true,
    'transactionId', p_tx_id,
    'invoiceNumber', p_invoice_number,
    'totalRevenue', v_total_rev,
    'totalCogs', v_total_cogs,
    'grossProfit', v_gross_profit
  );
end;
$$;

grant execute on function public.process_fefo_checkout(
  text, text, date, text, public.payment_method, bigint, bigint, jsonb, text
) to authenticated;

commit;
