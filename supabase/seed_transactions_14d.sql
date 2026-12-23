-- ============================================================================
-- LAJUSTOK — SEED TAMBAHAN: 9 TRANSAKSI PENJUALAN HISTORIS (14 HARI TERAKHIR)
-- Aman dijalankan ulang (idempoten: ON CONFLICT DO NOTHING) tanpa mereset
-- tabel `profiles`, akun auth, atau batch demo split-batch (`KOP-A01`/`KOP-B02`).
-- ============================================================================

begin;

-- 1. Pastikan batch historis & aktif untuk 3 SKU lain tersedia dengan saldo konsisten
insert into public.batches (
  id, product_id, supplier_id, batch_code, expiry_date, received_at,
  unit_cost, initial_base_qty, remaining_base_qty, status, notes
)
values
  ('bat-kop-h01', 'prod-kop-001', 'sup-kopi',   'KOP-H01', (current_date + interval '40 days')::date, (current_date - interval '22 days')::date, 92000, 18,  0, 'DEPLETED', 'Batch historis terjual habis 14 hari terakhir'),
  ('bat-rob-a01', 'prod-kop-002', 'sup-kopi',   'ROB-A01', (current_date + interval '65 days')::date, (current_date - interval '18 days')::date, 64000, 36, 18, 'ACTIVE',   'Batch aktif kopi robusta'),
  ('bat-arn-a01', 'prod-syr-001', 'sup-baking', 'ARN-A01', (current_date + interval '24 days')::date, (current_date - interval '16 days')::date, 24000, 48, 24, 'ACTIVE',   'Batch aktif gula aren (risiko <= 30 hari)'),
  ('bat-uht-a01', 'prod-dry-001', 'sup-dairy',  'UHT-A01', (current_date + interval '12 days')::date, (current_date - interval '15 days')::date, 16500, 60, 24, 'ACTIVE',   'Batch aktif susu UHT (di bawah ROP & risiko <= 14 hari)')
on conflict (id) do nothing;

-- 2. Entri PO_MASUK awal untuk 4 batch di atas agar audit ledger 100% cocok dengan remaining_base_qty
insert into public.stock_ledger (
  id, business_date, type, product_id, batch_id, batch_code,
  qty_delta_base, balance_after_batch_base, unit_cost_base,
  reference_id, reference_code, note, actor_role, actor_name, created_at
)
values
  ('led-seed-po-05', (current_date - interval '22 days')::date, 'PO_MASUK', 'prod-kop-001', 'bat-kop-h01', 'KOP-H01', 18, 18, 92000, 'po-seed-05', 'PO-SEED-005', 'Penerimaan awal batch KOP-H01', 'Gudang', 'Staf Gudang (Seed)', (current_date - interval '22 days')::timestamptz + interval '9 hours'),
  ('led-seed-po-06', (current_date - interval '18 days')::date, 'PO_MASUK', 'prod-kop-002', 'bat-rob-a01', 'ROB-A01', 36, 36, 64000, 'po-seed-06', 'PO-SEED-006', 'Penerimaan awal batch ROB-A01', 'Gudang', 'Staf Gudang (Seed)', (current_date - interval '18 days')::timestamptz + interval '9 hours'),
  ('led-seed-po-07', (current_date - interval '16 days')::date, 'PO_MASUK', 'prod-syr-001', 'bat-arn-a01', 'ARN-A01', 48, 48, 24000, 'po-seed-07', 'PO-SEED-007', 'Penerimaan awal batch ARN-A01', 'Gudang', 'Staf Gudang (Seed)', (current_date - interval '16 days')::timestamptz + interval '10 hours'),
  ('led-seed-po-08', (current_date - interval '15 days')::date, 'PO_MASUK', 'prod-dry-001', 'bat-uht-a01', 'UHT-A01', 60, 60, 16500, 'po-seed-08', 'PO-SEED-008', 'Penerimaan awal batch UHT-A01', 'Gudang', 'Staf Gudang (Seed)', (current_date - interval '15 days')::timestamptz + interval '10 hours')
on conflict (id) do nothing;

-- 3. 9 Transaksi penjualan historis tersebar dalam 14 hari terakhir (Omzet Rp5.440.000, Laba Kotor Rp1.462.000)
insert into public.transactions (
  id, invoice_number, business_date, customer_name, payment_method,
  subtotal_revenue, total_discount, total_revenue, cash_received,
  total_cogs, gross_profit, actor_role, actor_name, notes, created_at
)
values
  ('tx-seed-01', 'INV-DEMO-001', (current_date - interval '13 days')::date, 'Kopi Senja Roastery',   'TRANSFER',  810000,     0,  810000,  810000, 552000, 258000, 'Kasir',   'Kasir (Demo)',   'Order rutin mingguan',   (current_date - interval '13 days')::timestamptz + interval '10 hours'),
  ('tx-seed-02', 'INV-DEMO-002', (current_date - interval '11 days')::date, 'Kedai Pagi Bandung',    'QRIS',      246000,     0,  246000,  246000, 198000,  48000, 'Kasir',   'Kasir (Demo)',   'Restock susu barista',   (current_date - interval '11 days')::timestamptz + interval '11 hours'),
  ('tx-seed-03', 'INV-DEMO-003', (current_date - interval '9 days')::date,  'Bakeri Harmoni',        'TUNAI',     552000, 12000,  540000,  550000, 384000, 156000, 'Kasir',   'Kasir (Demo)',   'Diskon pelanggan tetap', (current_date - interval '9 days')::timestamptz  + interval '14 hours'),
  ('tx-seed-04', 'INV-DEMO-004', (current_date - interval '8 days')::date,  'Kafe Ruang Tengah',     'TRANSFER',  396000,     0,  396000,  396000, 288000, 108000, 'Pemilik', 'Pemilik (Demo)', 'Pembelian grosir sirup', (current_date - interval '8 days')::timestamptz  + interval '13 hours'),
  ('tx-seed-05', 'INV-DEMO-005', (current_date - interval '6 days')::date,  'Espresso Lab Selatan',  'TRANSFER',  750000,     0,  750000,  750000, 552000, 198000, 'Kasir',   'Kasir (Demo)',   'House blend grosir',     (current_date - interval '6 days')::timestamptz  + interval '15 hours'),
  ('tx-seed-06', 'INV-DEMO-006', (current_date - interval '5 days')::date,  'Toko Kue Melati',       'QRIS',      492000,     0,  492000,  492000, 396000,  96000, 'Kasir',   'Kasir (Demo)',   'Kebutuhan produksi kue', (current_date - interval '5 days')::timestamptz  + interval '10 hours'),
  ('tx-seed-07', 'INV-DEMO-007', (current_date - interval '3 days')::date,  'Kafe Sudut Kota',       'TUNAI',    1020000, 20000, 1000000, 1000000, 768000, 232000, 'Pemilik', 'Pemilik (Demo)', 'Order 1 dus robusta',    (current_date - interval '3 days')::timestamptz  + interval '16 hours'),
  ('tx-seed-08', 'INV-DEMO-008', (current_date - interval '2 days')::date,  'Kedai Aren Nusantara',  'QRIS',      396000,     0,  396000,  396000, 288000, 108000, 'Kasir',   'Kasir (Demo)',   'Repeat order gula aren', (current_date - interval '2 days')::timestamptz  + interval '12 hours'),
  ('tx-seed-09', 'INV-DEMO-009', (current_date - interval '1 day')::date,   'Roastery Kolektif',     'TUNAI',     810000,     0,  810000,  850000, 552000, 258000, 'Kasir',   'Kasir (Demo)',   'Pembelian tunai harian', (current_date - interval '1 day')::timestamptz   + interval '15 hours')
on conflict (id) do nothing;

-- 4. Detail item transaksi lengkap dengan alokasi batch FEFO & HPP per batch
insert into public.transaction_items (
  id, transaction_id, line_id, product_id, sku, product_name,
  unit_name, unit_factor, input_qty, base_qty, price_tier,
  unit_price_base, line_revenue, line_discount, allocations, line_cogs
)
values
  (
    'txi-seed-01', 'tx-seed-01', 'line-1', 'prod-kop-001', 'KOP-ARB-1K', 'Kopi Arabika Gayo House Blend 1 Kg',
    'Pcs', 1, 6, 6, 'RETAIL', 135000, 810000, 0,
    jsonb_build_array(jsonb_build_object('batchId','bat-kop-h01','batchCode','KOP-H01','expiryDate',(current_date + interval '40 days')::date::text,'allocatedBaseQty',6,'unitCost',92000,'subtotalCost',552000)),
    552000
  ),
  (
    'txi-seed-02', 'tx-seed-02', 'line-1', 'prod-dry-001', 'SUS-UHT-1L', 'Susu UHT Full Cream Barista 1 L',
    'Dus', 12, 1, 12, 'WHOLESALE', 20500, 246000, 0,
    jsonb_build_array(jsonb_build_object('batchId','bat-uht-a01','batchCode','UHT-A01','expiryDate',(current_date + interval '12 days')::date::text,'allocatedBaseQty',12,'unitCost',16500,'subtotalCost',198000)),
    198000
  ),
  (
    'txi-seed-03', 'tx-seed-03', 'line-1', 'prod-kop-002', 'KOP-ROB-1K', 'Kopi Robusta Temanggung Fine 1 Kg',
    'Pcs', 1, 6, 6, 'RETAIL', 92000, 552000, 12000,
    jsonb_build_array(jsonb_build_object('batchId','bat-rob-a01','batchCode','ROB-A01','expiryDate',(current_date + interval '65 days')::date::text,'allocatedBaseQty',6,'unitCost',64000,'subtotalCost',384000)),
    384000
  ),
  (
    'txi-seed-04', 'tx-seed-04', 'line-1', 'prod-syr-001', 'SAU-ARN-1L', 'Gula Aren Cair Organik 1 L',
    'Dus', 12, 1, 12, 'WHOLESALE', 33000, 396000, 0,
    jsonb_build_array(jsonb_build_object('batchId','bat-arn-a01','batchCode','ARN-A01','expiryDate',(current_date + interval '24 days')::date::text,'allocatedBaseQty',12,'unitCost',24000,'subtotalCost',288000)),
    288000
  ),
  (
    'txi-seed-05', 'tx-seed-05', 'line-1', 'prod-kop-001', 'KOP-ARB-1K', 'Kopi Arabika Gayo House Blend 1 Kg',
    'Pcs', 1, 6, 6, 'WHOLESALE', 125000, 750000, 0,
    jsonb_build_array(jsonb_build_object('batchId','bat-kop-h01','batchCode','KOP-H01','expiryDate',(current_date + interval '40 days')::date::text,'allocatedBaseQty',6,'unitCost',92000,'subtotalCost',552000)),
    552000
  ),
  (
    'txi-seed-06', 'tx-seed-06', 'line-1', 'prod-dry-001', 'SUS-UHT-1L', 'Susu UHT Full Cream Barista 1 L',
    'Dus', 12, 2, 24, 'WHOLESALE', 20500, 492000, 0,
    jsonb_build_array(jsonb_build_object('batchId','bat-uht-a01','batchCode','UHT-A01','expiryDate',(current_date + interval '12 days')::date::text,'allocatedBaseQty',24,'unitCost',16500,'subtotalCost',396000)),
    396000
  ),
  (
    'txi-seed-07', 'tx-seed-07', 'line-1', 'prod-kop-002', 'KOP-ROB-1K', 'Kopi Robusta Temanggung Fine 1 Kg',
    'Dus', 12, 1, 12, 'WHOLESALE', 85000, 1020000, 20000,
    jsonb_build_array(jsonb_build_object('batchId','bat-rob-a01','batchCode','ROB-A01','expiryDate',(current_date + interval '65 days')::date::text,'allocatedBaseQty',12,'unitCost',64000,'subtotalCost',768000)),
    768000
  ),
  (
    'txi-seed-08', 'tx-seed-08', 'line-1', 'prod-syr-001', 'SAU-ARN-1L', 'Gula Aren Cair Organik 1 L',
    'Dus', 12, 1, 12, 'WHOLESALE', 33000, 396000, 0,
    jsonb_build_array(jsonb_build_object('batchId','bat-arn-a01','batchCode','ARN-A01','expiryDate',(current_date + interval '24 days')::date::text,'allocatedBaseQty',12,'unitCost',24000,'subtotalCost',288000)),
    288000
  ),
  (
    'txi-seed-09', 'tx-seed-09', 'line-1', 'prod-kop-001', 'KOP-ARB-1K', 'Kopi Arabika Gayo House Blend 1 Kg',
    'Pcs', 1, 6, 6, 'RETAIL', 135000, 810000, 0,
    jsonb_build_array(jsonb_build_object('batchId','bat-kop-h01','batchCode','KOP-H01','expiryDate',(current_date + interval '40 days')::date::text,'allocatedBaseQty',6,'unitCost',92000,'subtotalCost',552000)),
    552000
  )
on conflict (id) do nothing;

-- 5. Entri JUAL_KELUAR di immutable stock_ledger (saldo akhir cocok 100% dengan remaining_base_qty batch)
insert into public.stock_ledger (
  id, business_date, type, product_id, batch_id, batch_code,
  qty_delta_base, balance_after_batch_base, unit_cost_base,
  reference_id, reference_code, note, actor_role, actor_name, created_at
)
values
  ('led-seed-tx-01', (current_date - interval '13 days')::date, 'JUAL_KELUAR', 'prod-kop-001', 'bat-kop-h01', 'KOP-H01',  -6, 12, 92000, 'tx-seed-01', 'INV-DEMO-001', 'Penjualan ke Kopi Senja Roastery (6 Pcs)',      'Kasir',   'Kasir (Demo)',   (current_date - interval '13 days')::timestamptz + interval '10 hours'),
  ('led-seed-tx-02', (current_date - interval '11 days')::date, 'JUAL_KELUAR', 'prod-dry-001', 'bat-uht-a01', 'UHT-A01', -12, 48, 16500, 'tx-seed-02', 'INV-DEMO-002', 'Penjualan ke Kedai Pagi Bandung (1 Dus)',       'Kasir',   'Kasir (Demo)',   (current_date - interval '11 days')::timestamptz + interval '11 hours'),
  ('led-seed-tx-03', (current_date - interval '9 days')::date,  'JUAL_KELUAR', 'prod-kop-002', 'bat-rob-a01', 'ROB-A01',  -6, 30, 64000, 'tx-seed-03', 'INV-DEMO-003', 'Penjualan ke Bakeri Harmoni (6 Pcs)',           'Kasir',   'Kasir (Demo)',   (current_date - interval '9 days')::timestamptz  + interval '14 hours'),
  ('led-seed-tx-04', (current_date - interval '8 days')::date,  'JUAL_KELUAR', 'prod-syr-001', 'bat-arn-a01', 'ARN-A01', -12, 36, 24000, 'tx-seed-04', 'INV-DEMO-004', 'Penjualan ke Kafe Ruang Tengah (1 Dus)',        'Pemilik', 'Pemilik (Demo)', (current_date - interval '8 days')::timestamptz  + interval '13 hours'),
  ('led-seed-tx-05', (current_date - interval '6 days')::date,  'JUAL_KELUAR', 'prod-kop-001', 'bat-kop-h01', 'KOP-H01',  -6,  6, 92000, 'tx-seed-05', 'INV-DEMO-005', 'Penjualan ke Espresso Lab Selatan (6 Pcs)',     'Kasir',   'Kasir (Demo)',   (current_date - interval '6 days')::timestamptz  + interval '15 hours'),
  ('led-seed-tx-06', (current_date - interval '5 days')::date,  'JUAL_KELUAR', 'prod-dry-001', 'bat-uht-a01', 'UHT-A01', -24, 24, 16500, 'tx-seed-06', 'INV-DEMO-006', 'Penjualan ke Toko Kue Melati (2 Dus)',          'Kasir',   'Kasir (Demo)',   (current_date - interval '5 days')::timestamptz  + interval '10 hours'),
  ('led-seed-tx-07', (current_date - interval '3 days')::date,  'JUAL_KELUAR', 'prod-kop-002', 'bat-rob-a01', 'ROB-A01', -12, 18, 64000, 'tx-seed-07', 'INV-DEMO-007', 'Penjualan ke Kafe Sudut Kota (1 Dus)',          'Pemilik', 'Pemilik (Demo)', (current_date - interval '3 days')::timestamptz  + interval '16 hours'),
  ('led-seed-tx-08', (current_date - interval '2 days')::date,  'JUAL_KELUAR', 'prod-syr-001', 'bat-arn-a01', 'ARN-A01', -12, 24, 24000, 'tx-seed-08', 'INV-DEMO-008', 'Penjualan ke Kedai Aren Nusantara (1 Dus)',     'Kasir',   'Kasir (Demo)',   (current_date - interval '2 days')::timestamptz  + interval '12 hours'),
  ('led-seed-tx-09', (current_date - interval '1 day')::date,   'JUAL_KELUAR', 'prod-kop-001', 'bat-kop-h01', 'KOP-H01',  -6,  0, 92000, 'tx-seed-09', 'INV-DEMO-009', 'Penjualan ke Roastery Kolektif (6 Pcs)',        'Kasir',   'Kasir (Demo)',   (current_date - interval '1 day')::timestamptz   + interval '15 hours')
on conflict (id) do nothing;

commit;
