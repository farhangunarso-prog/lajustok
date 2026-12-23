import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION_004_PATH = resolve(
  process.cwd(),
  'supabase/migrations/004_security_review_fixes.sql',
);
const VERIFY_RLS_PATH = resolve(process.cwd(), 'supabase/verify_rls.sql');

const sql004 = readFileSync(MIGRATION_004_PATH, 'utf-8');
const verifySql = readFileSync(VERIFY_RLS_PATH, 'utf-8');

describe('Stage 2.2.1 — Migration 004 SQL Security Contracts (SEC-001..SEC-007)', () => {
  it('SEC-001: memvalidasi business_date terhadap waktu server Asia/Jakarta & mencegah bypass expiry', () => {
    expect(sql004).toContain("at time zone 'Asia/Jakarta'");
    expect(sql004).toContain('v_effective_expiry_floor := greatest(v_business_date, v_server_today);');
    expect(sql004).toContain('INVALID_BUSINESS_DATE');
    expect(sql004).toContain('expiry_date >= v_effective_expiry_floor');
    expect(sql004).toContain('p_expiry_date < greatest(v_business_date, v_server_today)');
  });

  it('SEC-002: menolak retur SELLABLE ke batch WRITTEN_OFF/kedaluwarsa & memvalidasi v_need = 0', () => {
    expect(sql004).toContain('RETURN_TO_WRITTEN_OFF_BATCH');
    expect(sql004).toContain('RETURN_TO_EXPIRED_BATCH');
    expect(sql004).toContain('RETURN_ALLOCATION_MISMATCH');
    expect(sql004).toMatch(/if v_need > 0 then\s+raise exception 'RETURN_ALLOCATION_MISMATCH/i);
  });

  it('SEC-003: mengurutkan resource ID secara deterministik sebelum locking FOR UPDATE (anti-deadlock)', () => {
    expect(sql004).toMatch(/order by coalesce\(elem ->> 'productId', ''\) asc, ord asc/i);
    expect(sql004).toMatch(/order by coalesce\(elem ->> 'batchId', ''\) asc/i);
    expect(sql004).not.toMatch(/create temporary table/i);
  });

  it('SEC-004: bootstrap_empty_demo_rpc memakai advisory lock & memeriksa seluruh 10 tabel', () => {
    expect(sql004).toContain("hashtext('lajustok_bootstrap_empty_demo')");
    const checkedTables = [
      'public.suppliers',
      'public.products',
      'public.batches',
      'public.purchase_orders',
      'public.transactions',
      'public.transaction_items',
      'public.returns',
      'public.opnames',
      'public.write_offs',
      'public.stock_ledger',
    ];
    for (const table of checkedTables) {
      expect(sql004).toContain(`exists (select 1 from ${table} limit 1)`);
    }
  });

  it('SEC-005: protect_last_owner & admin_set_user_role memakai advisory lock serialisasi', () => {
    const lockMatches = sql004.match(/hashtext\('lajustok_profiles_owner_lock'\)/g) ?? [];
    expect(lockMatches.length).toBeGreaterThanOrEqual(2);
    expect(sql004).toContain('LAST_OWNER_PROTECTED');
  });

  it('SEC-006: seluruh fungsi SECURITY DEFINER mengunci set search_path = \'\' dan tanpa temp table', () => {
    const secDefCount = (sql004.match(/security definer/gi) ?? []).length;
    const emptySearchPathCount = (sql004.match(/^\s*set search_path = ''\s*$/gim) ?? []).length;
    expect(secDefCount).toBe(10);
    expect(emptySearchPathCount).toBe(10);
    expect(sql004).not.toMatch(/set search_path = public\b/i);
    expect(sql004).not.toMatch(/pg_catalog\.(coalesce|greatest|least|nullif|trim)\(/i);
    expect(sql004).not.toMatch(/disable row level security/i);
  });

  it('SEC-007: verify_rls.sql memverifikasi default kasir, promosi resmi, blokir direct write & backdate', () => {
    expect(verifySql).toContain('GAGAL SEC-007/DEF-001');
    expect(verifySql).toContain('update public.profiles set role = \'pemilik\'');
    expect(verifySql).toContain('GAGAL RLS-05a: Direct INSERT ke transactions harus diblokir');
    expect(verifySql).toContain('GAGAL RLS-05b: Tanggal transaksi mundur > 30 hari harus ditolak');
    expect(verifySql).toContain('prod-dry-002');
    expect(verifySql).toContain('led-seed-01');
    expect(verifySql).not.toContain('prod-crm-001');
    expect(verifySql).not.toContain('ldg-00001');
    expect(verifySql).toContain('GAGAL RLS-10c');
  });
});
