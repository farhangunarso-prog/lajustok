-- ============================================================================
-- LAJUSTOK — MIGRATION 001: PRODUCTION SCHEMA & STRICT ROW LEVEL SECURITY (RLS)
-- Target: PostgreSQL 15+ / Supabase
-- ============================================================================

begin;

-- 1. ENUM TYPES
do $$
begin
  if not exists (select 1 from pg_type where typname = 'app_role') then
    create type public.app_role as enum ('pemilik', 'kasir', 'gudang');
  end if;
  if not exists (select 1 from pg_type where typname = 'batch_status') then
    create type public.batch_status as enum ('ACTIVE', 'DEPLETED', 'QUARANTINED', 'WRITTEN_OFF');
  end if;
  if not exists (select 1 from pg_type where typname = 'payment_method') then
    create type public.payment_method as enum ('TUNAI', 'QRIS', 'TRANSFER');
  end if;
  if not exists (select 1 from pg_type where typname = 'return_condition') then
    create type public.return_condition as enum ('SELLABLE', 'DAMAGED');
  end if;
  if not exists (select 1 from pg_type where typname = 'ledger_type') then
    create type public.ledger_type as enum (
      'PO_MASUK',
      'JUAL_KELUAR',
      'RETUR_MASUK',
      'RETUR_RUSAK',
      'OPNAME_KOREKSI',
      'WRITE_OFF'
    );
  end if;
end $$;

-- 2. PROFILES (TERIKAT KE AUTH.USERS, SUMBER TUNGGAL PERAN RBAC DI SERVER)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default 'Pengguna LajuStok',
  role public.app_role not null default 'kasir',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Helper SECURITY DEFINER untuk memeriksa peran pengguna aktif di dalam policy RLS
create or replace function public.current_user_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

-- Trigger otomatis membuat baris profil saat user baru mendaftar lewat Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text;
  resolved_role public.app_role := 'kasir';
begin
  requested_role := lower(coalesce(new.raw_user_meta_data ->> 'role', 'kasir'));
  if requested_role in ('pemilik', 'kasir', 'gudang') then
    resolved_role := requested_role::public.app_role;
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, 'user@lajustok.id'),
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, 'Pengguna'), '@', 1)),
    resolved_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3. MASTER TABLES (SUPPLIERS & PRODUCTS — SINGLE SOURCE OF TRUTH TANPA KOLOM STOCK)
create table if not exists public.suppliers (
  id text primary key,
  code text not null unique,
  name text not null check (char_length(trim(name)) > 0),
  contact_name text not null check (char_length(trim(contact_name)) > 0),
  phone text not null default '-',
  address text not null default '-',
  lead_time_days integer not null check (lead_time_days between 1 and 60),
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id text primary key,
  sku text not null unique,
  name text not null check (char_length(trim(name)) > 0),
  category text not null,
  base_unit text not null,
  secondary_units jsonb not null default '[]'::jsonb,
  primary_purchase_unit text not null,
  retail_price bigint not null check (retail_price > 0),
  wholesale_price bigint not null check (wholesale_price > 0),
  reorder_point integer not null check (reorder_point >= 0),
  target_stock integer not null check (target_stock >= reorder_point),
  supplier_id text not null references public.suppliers (id) on update cascade,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 4. BATCHES (SUMBER STOK FEFO DENGAN CONSTRAINT ANTI-NEGATIF)
create table if not exists public.batches (
  id text primary key,
  product_id text not null references public.products (id) on update cascade,
  supplier_id text not null references public.suppliers (id) on update cascade,
  po_id text,
  batch_code text not null check (char_length(trim(batch_code)) > 0),
  expiry_date date not null,
  received_at date not null,
  unit_cost bigint not null check (unit_cost > 0),
  initial_base_qty integer not null check (initial_base_qty > 0),
  remaining_base_qty integer not null check (remaining_base_qty >= 0 and remaining_base_qty <= initial_base_qty + 100000),
  status public.batch_status not null default 'ACTIVE',
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_batches_fefo
  on public.batches (product_id, status, expiry_date asc, received_at asc);

-- 5. PURCHASE ORDERS, TRANSACTIONS, RETURNS, OPNAMES & WRITE-OFFS
create table if not exists public.purchase_orders (
  id text primary key,
  po_number text not null unique,
  supplier_id text not null references public.suppliers (id),
  business_date date not null,
  status text not null default 'RECEIVED' check (status in ('DRAFT', 'RECEIVED')),
  items jsonb not null default '[]'::jsonb,
  total_cost bigint not null check (total_cost >= 0),
  notes text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id text primary key,
  invoice_number text not null unique,
  business_date date not null,
  customer_name text not null check (char_length(trim(customer_name)) > 0),
  payment_method public.payment_method not null,
  subtotal_revenue bigint not null check (subtotal_revenue >= 0),
  total_discount bigint not null default 0 check (total_discount >= 0 and total_discount <= subtotal_revenue),
  total_revenue bigint not null check (total_revenue >= 0),
  cash_received bigint not null check (cash_received >= 0),
  total_cogs bigint not null check (total_cogs >= 0),
  gross_profit bigint not null,
  actor_user_id uuid references auth.users (id),
  actor_role text not null default 'Kasir',
  actor_name text not null default 'Kasir',
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_transactions_business_date
  on public.transactions (business_date desc);

create table if not exists public.transaction_items (
  id text primary key,
  transaction_id text not null references public.transactions (id) on delete cascade,
  line_id text not null,
  product_id text not null references public.products (id),
  sku text not null,
  product_name text not null,
  unit_name text not null,
  unit_factor integer not null check (unit_factor > 0),
  input_qty integer not null check (input_qty > 0),
  base_qty integer not null check (base_qty > 0),
  price_tier text not null check (price_tier in ('RETAIL', 'WHOLESALE')),
  unit_price_base bigint not null check (unit_price_base > 0),
  line_revenue bigint not null check (line_revenue >= 0),
  line_discount bigint not null default 0 check (line_discount >= 0),
  allocations jsonb not null default '[]'::jsonb,
  line_cogs bigint not null check (line_cogs >= 0)
);

create table if not exists public.returns (
  id text primary key,
  return_number text not null unique,
  transaction_id text not null references public.transactions (id),
  invoice_number text not null,
  line_id text not null,
  product_id text not null references public.products (id),
  business_date date not null,
  base_qty integer not null check (base_qty > 0),
  condition public.return_condition not null,
  reason text not null check (char_length(trim(reason)) > 0),
  restored_allocations jsonb not null default '[]'::jsonb,
  refund_amount bigint not null check (refund_amount >= 0),
  cogs_reversed bigint not null check (cogs_reversed >= 0),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create table if not exists public.opnames (
  id text primary key,
  opname_number text not null unique,
  business_date date not null,
  batch_id text not null references public.batches (id),
  product_id text not null references public.products (id),
  system_base_qty integer not null check (system_base_qty >= 0),
  physical_base_qty integer not null check (physical_base_qty >= 0),
  diff_base_qty integer not null,
  reason text not null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create table if not exists public.write_offs (
  id text primary key,
  write_off_number text not null unique,
  business_date date not null,
  batch_id text not null references public.batches (id),
  product_id text not null references public.products (id),
  written_off_base_qty integer not null check (written_off_base_qty > 0),
  unit_cost bigint not null check (unit_cost > 0),
  loss_value bigint not null check (loss_value >= 0),
  reason text not null check (char_length(trim(reason)) > 0),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

-- 6. IMMUTABLE STOCK LEDGER (APPEND-ONLY — DILARANG UPDATE/DELETE)
create table if not exists public.stock_ledger (
  id text primary key,
  business_date date not null,
  type public.ledger_type not null,
  product_id text not null references public.products (id),
  batch_id text not null references public.batches (id),
  batch_code text not null,
  qty_delta_base integer not null,
  balance_after_batch_base integer not null check (balance_after_batch_base >= 0),
  unit_cost_base bigint not null check (unit_cost_base >= 0),
  reference_id text not null,
  reference_code text not null,
  note text not null default '',
  actor_user_id uuid references auth.users (id),
  actor_role text not null,
  actor_name text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_ledger_created_at
  on public.stock_ledger (created_at desc);

create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'IMMUTABLE_LEDGER: Kartu stok bersifat permanen dan tidak boleh diubah atau dihapus.';
end;
$$;

drop trigger if exists trg_immutable_stock_ledger on public.stock_ledger;
create trigger trg_immutable_stock_ledger
  before update or delete on public.stock_ledger
  for each row execute function public.prevent_ledger_mutation();

-- ============================================================================
-- 7. ENABLE ROW LEVEL SECURITY (RLS) DI SELURUH TABEL
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.batches enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.transactions enable row level security;
alter table public.transaction_items enable row level security;
alter table public.returns enable row level security;
alter table public.opnames enable row level security;
alter table public.write_offs enable row level security;
alter table public.stock_ledger enable row level security;

-- PROFILES POLICIES (Mencegah eskalasi hak akses sendiri)
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.current_user_role() = 'pemilik');

drop policy if exists profiles_update_owner_only on public.profiles;
create policy profiles_update_owner_only on public.profiles
  for update to authenticated
  using (public.current_user_role() = 'pemilik')
  with check (public.current_user_role() = 'pemilik');

-- SUPPLIERS & PRODUCTS POLICIES (Kasir read-only; Pemilik & Gudang dapat kelola)
drop policy if exists suppliers_select_auth on public.suppliers;
create policy suppliers_select_auth on public.suppliers
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'kasir', 'gudang'));

drop policy if exists suppliers_write_mgr on public.suppliers;
create policy suppliers_write_mgr on public.suppliers
  for insert to authenticated
  with check (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists suppliers_update_mgr on public.suppliers;
create policy suppliers_update_mgr on public.suppliers
  for update to authenticated
  using (public.current_user_role() in ('pemilik', 'gudang'))
  with check (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists products_select_auth on public.products;
create policy products_select_auth on public.products
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'kasir', 'gudang'));

drop policy if exists products_insert_mgr on public.products;
create policy products_insert_mgr on public.products
  for insert to authenticated
  with check (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists products_update_mgr on public.products;
create policy products_update_mgr on public.products
  for update to authenticated
  using (public.current_user_role() in ('pemilik', 'gudang'))
  with check (public.current_user_role() in ('pemilik', 'gudang'));

-- BATCHES, PO, OPNAME, WRITE-OFF POLICIES (Kasir diblokir dari mutasi gudang langsung; Kasir hanya lewat RPC process_fefo_checkout)
drop policy if exists batches_select_auth on public.batches;
create policy batches_select_auth on public.batches
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'kasir', 'gudang'));

drop policy if exists batches_insert_warehouse on public.batches;
create policy batches_insert_warehouse on public.batches
  for insert to authenticated
  with check (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists batches_update_warehouse on public.batches;
create policy batches_update_warehouse on public.batches
  for update to authenticated
  using (public.current_user_role() in ('pemilik', 'gudang'))
  with check (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists po_select_warehouse on public.purchase_orders;
create policy po_select_warehouse on public.purchase_orders
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists po_insert_warehouse on public.purchase_orders;
create policy po_insert_warehouse on public.purchase_orders
  for insert to authenticated
  with check (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists opnames_select_warehouse on public.opnames;
create policy opnames_select_warehouse on public.opnames
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists opnames_insert_warehouse on public.opnames;
create policy opnames_insert_warehouse on public.opnames
  for insert to authenticated
  with check (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists writeoffs_select_warehouse on public.write_offs;
create policy writeoffs_select_warehouse on public.write_offs
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists writeoffs_insert_warehouse on public.write_offs;
create policy writeoffs_insert_warehouse on public.write_offs
  for insert to authenticated
  with check (public.current_user_role() in ('pemilik', 'gudang'));

-- TRANSACTIONS, ITEMS & RETURNS POLICIES (Gudang diblokir dari transaksi kasir & data omzet)
drop policy if exists tx_select_pos on public.transactions;
create policy tx_select_pos on public.transactions
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'kasir'));

drop policy if exists tx_insert_pos on public.transactions;
create policy tx_insert_pos on public.transactions
  for insert to authenticated
  with check (public.current_user_role() in ('pemilik', 'kasir'));

drop policy if exists tx_items_select_pos on public.transaction_items;
create policy tx_items_select_pos on public.transaction_items
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'kasir'));

drop policy if exists tx_items_insert_pos on public.transaction_items;
create policy tx_items_insert_pos on public.transaction_items
  for insert to authenticated
  with check (public.current_user_role() in ('pemilik', 'kasir'));

drop policy if exists returns_select_pos on public.returns;
create policy returns_select_pos on public.returns
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'kasir'));

drop policy if exists returns_insert_pos on public.returns;
create policy returns_insert_pos on public.returns
  for insert to authenticated
  with check (public.current_user_role() in ('pemilik', 'kasir'));

-- STOCK LEDGER POLICIES (APPEND-ONLY: TIDAK ADA POLICY UPDATE ATAU DELETE!)
drop policy if exists ledger_select_audit on public.stock_ledger;
create policy ledger_select_audit on public.stock_ledger
  for select to authenticated
  using (public.current_user_role() in ('pemilik', 'gudang'));

drop policy if exists ledger_insert_role_checked on public.stock_ledger;
create policy ledger_insert_role_checked on public.stock_ledger
  for insert to authenticated
  with check (
    public.current_user_role() = 'pemilik'
    or (
      public.current_user_role() = 'gudang'
      and type in ('PO_MASUK', 'OPNAME_KOREKSI', 'WRITE_OFF')
    )
    or (
      public.current_user_role() = 'kasir'
      and type in ('JUAL_KELUAR', 'RETUR_MASUK', 'RETUR_RUSAK')
    )
  );

commit;
