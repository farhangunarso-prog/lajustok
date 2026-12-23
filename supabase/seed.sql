-- ============================================================================
-- LAJUSTOK — SEED DATA OPERASIONAL SUPABASE (SINKRON DENGAN SEED FRONTEND)
-- ============================================================================

begin;

insert into public.suppliers (id, code, name, contact_name, phone, address, lead_time_days)
values
  ('sup-kopi', 'SUP-01', 'PT Gayo Nusantara Roastery (Demo)', 'Hendra Wijaya', '0812-0000-0101', 'Bandung (Data Demo)', 3),
  ('sup-dairy', 'SUP-02', 'CV Laktosa Prima Distribusi (Demo)', 'Siti Rahma', '0812-0000-0202', 'Jakarta Barat (Data Demo)', 2),
  ('sup-baking', 'SUP-03', 'PT Patiseri Makmur Abadi (Demo)', 'Antonius Halim', '0812-0000-0303', 'Surabaya (Data Demo)', 4),
  ('sup-pack', 'SUP-04', 'UD Kemas Kafe Lestari (Demo)', 'Dewi Sartika', '0812-0000-0404', 'Tangerang (Data Demo)', 5)
on conflict (id) do nothing;

insert into public.products (
  id, sku, name, category, base_unit, secondary_units, primary_purchase_unit,
  retail_price, wholesale_price, reorder_point, target_stock, supplier_id, is_active
)
values
  (
    'prod-kop-001', 'KOP-ARB-1K', 'Kopi Arabika Gayo House Blend 1 Kg', 'Kopi & Teh', 'Pcs',
    '[{"unitName":"Dus","factorToBase":12}]'::jsonb, 'Dus',
    135000, 125000, 15, 48, 'sup-kopi', true
  ),
  (
    'prod-kop-002', 'KOP-ROB-1K', 'Kopi Robusta Temanggung Fine 1 Kg', 'Kopi & Teh', 'Pcs',
    '[{"unitName":"Dus","factorToBase":12}]'::jsonb, 'Dus',
    92000, 85000, 18, 48, 'sup-kopi', true
  ),
  (
    'prod-syr-001', 'SAU-ARN-1L', 'Gula Aren Cair Organik 1 L', 'Sirup & Pemanis', 'Botol',
    '[{"unitName":"Dus","factorToBase":12}]'::jsonb, 'Dus',
    36000, 33000, 20, 60, 'sup-baking', true
  ),
  (
    'prod-dry-001', 'SUS-UHT-1L', 'Susu UHT Full Cream Barista 1 L', 'Susu & Dairy', 'Pcs',
    '[{"unitName":"Dus","factorToBase":12}]'::jsonb, 'Dus',
    22500, 20500, 36, 96, 'sup-dairy', true
  ),
  (
    'prod-dry-002', 'CRM-WHP-1L', 'Whipping Cream Dairy 1 L', 'Susu & Dairy', 'Pcs',
    '[{"unitName":"Dus","factorToBase":12}]'::jsonb, 'Dus',
    68000, 64000, 12, 36, 'sup-dairy', true
  )
on conflict (id) do nothing;

-- Batch aktif siap uji Split-Batch FEFO (KOP-A01 sisa 8 + KOP-B02 sisa 24) & Batch Karantina (CRM-EXP01)
insert into public.batches (
  id, product_id, supplier_id, batch_code, expiry_date, received_at,
  unit_cost, initial_base_qty, remaining_base_qty, status, notes
)
values
  ('bat-kop-a01', 'prod-kop-001', 'sup-kopi', 'KOP-A01', current_date + 18, current_date - 25, 92000, 24, 8, 'ACTIVE', 'Batch awal mendekati exp'),
  ('bat-kop-b02', 'prod-kop-001', 'sup-kopi', 'KOP-B02', current_date + 90, current_date - 10, 98000, 24, 24, 'ACTIVE', 'Batch restock baru'),
  ('bat-crm-a02', 'prod-dry-002', 'sup-dairy', 'CRM-A02', current_date + 9, current_date - 20, 54000, 12, 6, 'ACTIVE', 'Batch risiko <= 14 hari'),
  ('bat-crm-exp', 'prod-dry-002', 'sup-dairy', 'CRM-EXP01', current_date - 5, current_date - 45, 52000, 12, 5, 'ACTIVE', 'Batch sudah kedaluwarsa — otomatis diblokir FEFO')
on conflict (id) do nothing;

insert into public.stock_ledger (
  id, business_date, type, product_id, batch_id, batch_code,
  qty_delta_base, balance_after_batch_base, unit_cost_base,
  reference_id, reference_code, note, actor_role, actor_name
)
values
  ('led-seed-01', current_date - 25, 'PO_MASUK', 'prod-kop-001', 'bat-kop-a01', 'KOP-A01', 8, 8, 92000, 'po-seed-01', 'PO-SEED-001', 'Saldo awal batch KOP-A01', 'Gudang', 'Staf Gudang (Seed)'),
  ('led-seed-02', current_date - 10, 'PO_MASUK', 'prod-kop-001', 'bat-kop-b02', 'KOP-B02', 24, 24, 98000, 'po-seed-02', 'PO-SEED-002', 'Saldo awal batch KOP-B02', 'Gudang', 'Staf Gudang (Seed)'),
  ('led-seed-03', current_date - 20, 'PO_MASUK', 'prod-dry-002', 'bat-crm-a02', 'CRM-A02', 6, 6, 54000, 'po-seed-03', 'PO-SEED-003', 'Saldo awal batch CRM-A02', 'Gudang', 'Staf Gudang (Seed)'),
  ('led-seed-04', current_date - 45, 'PO_MASUK', 'prod-dry-002', 'bat-crm-exp', 'CRM-EXP01', 5, 5, 52000, 'po-seed-04', 'PO-SEED-004', 'Saldo awal batch CRM-EXP01', 'Gudang', 'Staf Gudang (Seed)')
on conflict (id) do nothing;

commit;
