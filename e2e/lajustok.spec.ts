import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function attachErrorCollectors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });
  return { consoleErrors, pageErrors };
}

async function openNav(page: Page, label: string, isMobile: boolean) {
  const navName = isMobile ? 'Navigasi mobile' : 'Navigasi utama';
  await page.getByRole('navigation', { name: navName }).getByRole('button', { name: label }).click();
}

test.describe('LajuStok E2E — Build Produksi', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => window.localStorage.clear());
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard Operasional' })).toBeVisible();
  });

  test('1. Load, navigasi semua modul bersih (0 console/page error) & responsivitas mobile', async ({
    page,
  }, testInfo) => {
    const { consoleErrors, pageErrors } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name === 'mobile-390';

    const assertNoOverflow = async () => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
    };

    await assertNoOverflow();

    if (testInfo.project.name === 'desktop-1440') {
      await page.screenshot({ path: 'test-results/verify/desktop-1440-dashboard.png', fullPage: false });
    }
    if (isMobile) {
      await page.screenshot({ path: 'test-results/verify/mobile-390-dashboard.png', fullPage: false });
      // Cek target sentuh tombol navigasi bawah >= 44px
      const navButtons = page.getByRole('navigation', { name: 'Navigasi mobile' }).getByRole('button');
      const count = await navButtons.count();
      expect(count).toBe(5);
      for (let i = 0; i < count; i += 1) {
        const box = await navButtons.nth(i).boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
    }

    await openNav(page, 'Katalog', isMobile);
    await expect(page.getByRole('heading', { name: 'Katalog & Multi-Satuan' })).toBeVisible();
    await expect(page.getByText('Belum ada pergerakan').filter({ visible: true }).first()).toBeVisible();
    await assertNoOverflow();

    await openNav(page, 'Stok Masuk', isMobile);
    await expect(page.getByRole('heading', { name: 'Stok Masuk (Pembelian / PO)' })).toBeVisible();
    await assertNoOverflow();

    await openNav(page, 'Kasir', isMobile);
    await expect(page.getByRole('heading', { name: 'Kasir / Transaksi Penjualan' })).toBeVisible();
    await assertNoOverflow();

    await openNav(page, 'Kartu Stok', isMobile);
    await expect(page.getByRole('heading', { name: 'Kartu Stok & Batch' })).toBeVisible();
    await assertNoOverflow();

    await page.getByRole('tab', { name: 'Stock Opname' }).click();
    await expect(page.getByRole('button', { name: 'Simpan rekonsiliasi opname' })).toBeVisible();
    await assertNoOverflow();

    // Buka Jelajahi Fitur & tutup dengan Esc
    await page.getByRole('button', { name: 'Jelajahi Fitur' }).click();
    await expect(page.getByRole('heading', { name: 'Jelajahi Fitur' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /01\.\s*Pantau Kondisi Bisnis/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /04\.\s*Analisis Performa Bisnis/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Jelajahi Fitur' })).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('2. Split-batch FEFO, cetak nota (@media print) & persistensi setelah reload', async ({
    page,
  }, testInfo) => {
    const { consoleErrors, pageErrors } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name === 'mobile-390';

    await openNav(page, 'Kasir', isMobile);
    const search = page.getByRole('combobox', { name: /Cari SKU atau nama produk/i });
    await search.fill('KOP-ARB-1K');
    await page.getByRole('button', { name: /Tambah Kopi Arabika Gayo House Blend 1 Kg ke keranjang/i }).click();

    if (isMobile) {
      await page.getByRole('button', { name: /Keranjang \(1 baris\)/i }).click();
      await expect(page.getByRole('heading', { name: 'Keranjang & Pembayaran' })).toBeVisible();
    }

    // Ubah satuan ke Dus (1 Dus = 12 Pcs -> memotong KOP-A01 8 Pcs + KOP-B02 4 Pcs)
    await page.getByLabel('Satuan').selectOption('Dus');
    await expect(page.getByText('Split-batch', { exact: true })).toBeVisible();
    await expect(page.getByText(/KOP-A01/)).toBeVisible();
    await expect(page.getByText(/KOP-B02/)).toBeVisible();

    if (testInfo.project.name === 'desktop-1440') {
      await page.screenshot({
        path: 'test-results/verify/desktop-1440-cashier-split-batch.png',
        fullPage: false,
      });
    }

    await page.getByRole('button', { name: /Bayar & buat nota/i }).click();
    await expect(page.getByRole('heading', { name: 'Selesaikan transaksi?' })).toBeVisible();
    await page.getByRole('button', { name: 'Selesaikan & buat nota' }).click();

    await expect(page.getByRole('heading', { name: 'Nota Transaksi' })).toBeVisible();
    await expect(page.getByText(/KOP-A01 \(8\).*KOP-B02 \(4\)/)).toBeVisible();

    // Uji @media print pada Nota Transaksi
    await page.emulateMedia({ media: 'print' });
    const printCheck = await page.evaluate(() => {
      const header = document.querySelector('header.no-print');
      const printArea = document.querySelector('.print-area');
      return {
        headerDisplay: header ? getComputedStyle(header).display : null,
        printAreaVisibility: printArea ? getComputedStyle(printArea).visibility : null,
      };
    });
    expect(printCheck.headerDisplay).toBe('none');
    expect(printCheck.printAreaVisibility).toBe('visible');
    await page.emulateMedia({ media: 'screen' });

    await page.getByRole('button', { name: 'Tutup', exact: true }).click();

    // Reload dan pastikan transaksi split-batch FEFO benar-benar tersimpan di localStorage
    await page.reload();
    const persistedFefo = await page.evaluate(() => {
      const raw = window.localStorage.getItem('lajustok_state_v1');
      if (!raw) return null;
      const state = JSON.parse(raw) as {
        transactions: Array<{
          items: Array<{
            allocations: Array<{ batchCode: string; allocatedBaseQty: number }>;
          }>;
        }>;
        batches: Array<{ batchCode: string; remainingBaseQty: number }>;
        ledger: Array<{ type: string; batchCode: string; qtyDeltaBase: number }>;
      };
      const hasSplitTx = state.transactions.some((tx) =>
        tx.items.some(
          (item) =>
            item.allocations.some((a) => a.batchCode === 'KOP-A01' && a.allocatedBaseQty === 8) &&
            item.allocations.some((a) => a.batchCode === 'KOP-B02' && a.allocatedBaseQty === 4),
        ),
      );
      const batchA = state.batches.find((b) => b.batchCode === 'KOP-A01')?.remainingBaseQty;
      const batchB = state.batches.find((b) => b.batchCode === 'KOP-B02')?.remainingBaseQty;
      const hasLedgerA = state.ledger.some(
        (l) => l.type === 'JUAL_KELUAR' && l.batchCode === 'KOP-A01' && l.qtyDeltaBase === -8,
      );
      const hasLedgerB = state.ledger.some(
        (l) => l.type === 'JUAL_KELUAR' && l.batchCode === 'KOP-B02' && l.qtyDeltaBase === -4,
      );
      return { hasSplitTx, batchA, batchB, hasLedgerA, hasLedgerB };
    });
    expect(persistedFefo).toEqual({
      hasSplitTx: true,
      batchA: 0,
      batchB: 20,
      hasLedgerA: true,
      hasLedgerB: true,
    });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('3. Blokir overselling akumulatif, retur sebagian & Stock Opname', async ({
    page,
  }, testInfo) => {
    const { consoleErrors, pageErrors } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name === 'mobile-390';

    // 3a. Blokir overselling di Kasir
    await openNav(page, 'Kasir', isMobile);
    await page.getByRole('button', { name: /Tambah Kopi Arabika Gayo House Blend 1 Kg ke keranjang/i }).click();
    if (isMobile) {
      await page.getByRole('button', { name: /Keranjang \(1 baris\)/i }).click();
    }
    await page.getByLabel('Satuan').selectOption('Dus');
    const qtyInput = page.getByLabel('Jumlah');
    await qtyInput.fill('3'); // 36 Pcs > 32 Pcs layak jual
    await expect(qtyInput).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(/melebihi stok layak jual \(32 Pcs\)/i)).toBeVisible();

    await page.getByRole('button', { name: /Bayar & buat nota/i }).click();
    if (isMobile) {
      await page.keyboard.press('Escape');
    }
    await expect(page.getByRole('heading', { name: 'Nota Transaksi' })).toBeHidden();
    const afterBlocked = await page.evaluate(() => {
      const raw = window.localStorage.getItem('lajustok_state_v1');
      if (!raw) return null;
      const state = JSON.parse(raw) as {
        transactions: unknown[];
        batches: Array<{ batchCode: string; remainingBaseQty: number }>;
      };
      return {
        txCount: state.transactions.length,
        batchA: state.batches.find((b) => b.batchCode === 'KOP-A01')?.remainingBaseQty,
      };
    });
    expect(afterBlocked).toEqual({ txCount: 8, batchA: 8 });

    // 3b. Retur sebagian dengan validasi alasan wajib
    await page.getByRole('tab', { name: 'Riwayat & Retur' }).click();
    await page.getByRole('button', { name: /^Retur INV-/i }).first().click();
    await expect(page.getByRole('heading', { name: /Retur INV-/i })).toBeVisible();
    await page.getByLabel(/Jumlah retur/i).fill('1');
    await page.getByRole('button', { name: 'Lanjut ke konfirmasi' }).click();
    await expect(page.getByText(/Alasan retur wajib diisi/i)).toBeVisible();

    await page.getByLabel(/Alasan retur/i).fill('Kelebihan kirim uji E2E');
    await page.getByRole('button', { name: 'Lanjut ke konfirmasi' }).click();
    await expect(page.getByRole('heading', { name: 'Konfirmasi retur' })).toBeVisible();
    await page.getByRole('button', { name: 'Proses retur' }).click();
    await expect(page.getByRole('heading', { name: /Retur INV-/i })).toBeHidden();

    // 3c. Stock Opname dengan validasi alasan wajib
    await openNav(page, 'Kartu Stok', isMobile);
    await page.getByRole('tab', { name: 'Stock Opname' }).click();
    const firstPhysical = page.getByLabel(/^Fisik \(/i).first();
    const currentVal = Number(await firstPhysical.inputValue());
    await firstPhysical.fill(String(Math.max(0, currentVal - 1)));
    await page.getByRole('button', { name: 'Simpan rekonsiliasi opname' }).click();
    await expect(page.getByText(/Alasan wajib diisi bila terdapat selisih opname/i)).toBeVisible();

    await page.getByLabel(/Alasan selisih/i).first().fill('Koreksi hitung fisik E2E');
    await page.getByRole('button', { name: 'Simpan rekonsiliasi opname' }).click();
    await expect(page.getByRole('heading', { name: 'Konfirmasi rekonsiliasi stock opname' })).toBeVisible();
    await page.getByRole('button', { name: 'Ya, simpan opname' }).click();
    await expect(page.getByRole('heading', { name: 'Konfirmasi rekonsiliasi stock opname' })).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('4. Keyboard-only, guard modal shortcut, safe light-dismiss, print Draf PO, JSON korup & Reset Demo', async ({
    page,
  }, testInfo) => {
    const { consoleErrors, pageErrors } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name === 'mobile-390';

    // 4a. Draft PO & @media print
    await page.getByRole('button', { name: /Buat Draf PO/i }).click();
    await expect(page.getByRole('heading', { name: 'Draft Purchase Order per Supplier' })).toBeVisible();

    // Uji safe light-dismiss: mousedown di dalam dialog lalu mouseup di backdrop tidak menutup modal
    const dialog = page.locator('dialog[open]');
    const dialogBox = await dialog.boundingBox();
    if (dialogBox && !isMobile) {
      await page.mouse.move(dialogBox.x + dialogBox.width / 2, dialogBox.y + 40);
      await page.mouse.down();
      await page.mouse.move(5, 5);
      await page.mouse.up();
      await expect(dialog).toBeVisible();
    }

    await page.emulateMedia({ media: 'print' });
    const draftPrintHidden = await page.evaluate(() => {
      const btn = document.querySelector('footer.no-print');
      return btn ? getComputedStyle(btn).display : null;
    });
    expect(draftPrintHidden).toBe('none');
    await page.emulateMedia({ media: 'screen' });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Draft Purchase Order per Supplier' })).toBeHidden();

    // 4b. Keyboard-only Kasir & Modal Shortcut Guard (desktop/laptop)
    if (!isMobile) {
      await openNav(page, 'Kasir', false);
      const search = page.getByRole('combobox', { name: /Cari SKU atau nama produk/i });
      await expect(search).toBeVisible();
      await page.keyboard.press('Control+k');
      await expect(search).toBeFocused();
      await page.keyboard.type('KOP-ARB-1K');
      await page.keyboard.press('Enter');
      await expect(page.getByText('1 baris')).toBeVisible();

      await page.keyboard.press('Control+Enter');
      await expect(page.getByRole('heading', { name: 'Selesaikan transaksi?' })).toBeVisible();
      // Pastikan Ctrl+K tidak menembus ke kolom cari di belakang modal
      await page.keyboard.press('Control+k');
      await expect(search).not.toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { name: 'Selesaikan transaksi?' })).toBeHidden();
    }

    // 4c. Impor Backup JSON korup melalui Pengaturan -> Data & Backup
    await page.getByRole('button', { name: 'Pengaturan', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pengaturan', exact: true })).toBeVisible();
    await page.getByLabel('Pilih berkas backup JSON').setInputFiles({
      name: 'korup.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{json-rusak!!!', 'utf-8'),
    });
    await expect(page.getByText('Format JSON tidak valid atau rusak.', { exact: true })).toBeVisible();
    await expect(
      page.locator('[popover="manual"]').getByText(/Impor dibatalkan: Format JSON tidak valid atau rusak/i),
    ).toBeVisible();

    // 4d. Reset Demo dari Pengaturan -> Data & Backup mengembalikan data ke kondisi seed awal
    await page.getByRole('button', { name: 'Reset Demo' }).click();
    await expect(page.getByRole('heading', { name: 'Reset data demo?' })).toBeVisible();
    await page.getByRole('button', { name: 'Ya, reset demo' }).click();
    await expect(page.getByRole('heading', { name: 'Reset data demo?' })).toBeHidden();
    const afterReset = await page.evaluate(() => {
      const raw = window.localStorage.getItem('lajustok_state_v1');
      if (!raw) return null;
      const state = JSON.parse(raw) as {
        products: unknown[];
        transactions: unknown[];
        batches: Array<{ batchCode: string; remainingBaseQty: number }>;
      };
      return {
        productCount: state.products.length,
        txCount: state.transactions.length,
        batchA: state.batches.find((b) => b.batchCode === 'KOP-A01')?.remainingBaseQty,
      };
    });
    expect(afterReset).toEqual({ productCount: 14, txCount: 8, batchA: 8 });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('5. RBAC multi-peran, ReceiptModal (58mm/80mm/A4 & Kartu Stok) & responsivitas Small Mobile 320px', async ({
    page,
  }, testInfo) => {
    const { consoleErrors, pageErrors } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name === 'mobile-390';

    if (!isMobile) {
      // 5a. Uji perpindahan peran Pemilik -> Kasir -> Gudang -> Pemilik melalui Popover Profil Sidebar
      const navGroup = page.getByRole('navigation', { name: 'Navigasi utama' });

      await page.getByRole('button', { name: /Profil aktif: Pemilik/i }).click();
      await page.getByRole('group', { name: 'Ganti peran demo' }).getByRole('button', { name: 'Kasir', exact: true }).click();
      await expect(page.getByText('Terkunci · Khusus Pemilik')).toBeVisible();
      await expect(navGroup.getByRole('button', { name: 'Stok Masuk' })).toHaveCount(0);

      await page.getByRole('button', { name: /Profil aktif: Kasir/i }).click();
      await page.getByRole('group', { name: 'Ganti peran demo' }).getByRole('button', { name: 'Gudang', exact: true }).click();
      await expect(page.getByText('Grafik Finansial Terkunci (Mode Gudang)')).toBeVisible();
      await expect(navGroup.getByRole('button', { name: 'Kasir' })).toHaveCount(0);

      await page.getByRole('button', { name: /Profil aktif: Gudang/i }).click();
      await page.getByRole('group', { name: 'Ganti peran demo' }).getByRole('button', { name: 'Pemilik', exact: true }).click();
      await expect(page.getByRole('button', { name: /Profil aktif: Pemilik/i })).toBeVisible();
    }

    // 5b. Uji ReceiptModal interaktif: toggle 58mm/80mm/A4 + tautan "Lihat di Kartu Stok"
    await openNav(page, 'Kasir', isMobile);
    await page.getByRole('tab', { name: 'Riwayat & Retur' }).click();
    await page.getByRole('button', { name: /^Lihat nota INV-/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Nota Transaksi' })).toBeVisible();
    await page.getByRole('button', { name: '58mm', exact: true }).click();
    await expect(page.getByRole('button', { name: '58mm', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'A4', exact: true }).click();
    await expect(page.getByRole('button', { name: 'A4', exact: true })).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Lihat di Kartu Stok' }).click();
    await expect(page.getByRole('heading', { name: 'Kartu Stok & Batch' })).toBeVisible();

    // 5c. Audit Aksesibilitas DOM/ARIA (0 tombol tanpa nama, 0 ID duplikat, 0 broken aria-controls)
    const a11yAudit = await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id);
      const dupIds = ids.filter((id, idx) => ids.indexOf(id) !== idx);
      const brokenControls: string[] = [];
      for (const el of document.querySelectorAll('[aria-controls]')) {
        const target = el.getAttribute('aria-controls');
        if (target && !document.getElementById(target)) {
          brokenControls.push(target);
        }
      }
      const unnamedButtons: string[] = [];
      for (const btn of document.querySelectorAll('button')) {
        const style = getComputedStyle(btn);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const name = (btn.getAttribute('aria-label') || btn.textContent || '').trim();
        if (!name) {
          unnamedButtons.push(btn.outerHTML.slice(0, 80));
        }
      }
      return { dupIds, brokenControls, unnamedButtons };
    });
    expect(a11yAudit.dupIds).toEqual([]);
    expect(a11yAudit.brokenControls).toEqual([]);
    expect(a11yAudit.unnamedButtons).toEqual([]);

    // 5d. Uji Small Mobile 320px tidak mengalami horizontal overflow & tombol profil mobile dapat dibuka
    if (isMobile) {
      await openNav(page, 'Dashboard', true);
      const mobileProfileBtn = page.getByRole('button', { name: /Menu profil Pemilik/i });
      await expect(mobileProfileBtn).toBeVisible();
      await mobileProfileBtn.click();
      await expect(page.getByRole('group', { name: 'Ganti peran demo' })).toBeVisible();
      await page.keyboard.press('Escape');

      await page.setViewportSize({ width: 320, height: 568 });
      const overflow320 = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow320).toBeLessThanOrEqual(0);
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('6. Pure Demo Mode tanpa Login/Register (Dashboard langsung terbuka & Role Switcher aktif)', async ({
    page,
  }, testInfo) => {
    const { consoleErrors, pageErrors } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name === 'mobile-390';

    // Pastikan Dashboard langsung terbuka tanpa layar login dan reload tetap di Dashboard
    await expect(page.getByRole('heading', { name: 'Dashboard Operasional' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard Operasional' })).toBeVisible();

    // Pastikan tidak ada tombol atau tautan Login / Register / Login Cloud
    if (isMobile) {
      await page.getByRole('button', { name: /Menu profil Pemilik/i }).click();
    } else {
      await page.getByRole('button', { name: /Profil aktif: Pemilik/i }).click();
    }
    await expect(page.getByRole('group', { name: 'Ganti peran demo' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Login|Daftar|Keluar/i })).toHaveCount(0);

    // Pastikan pergantian persona simulasi tetap berfungsi
    await page.getByRole('group', { name: 'Ganti peran demo' }).getByRole('button', { name: 'Kasir', exact: true }).click();
    await expect(page.getByText('Terkunci · Khusus Pemilik')).toBeVisible();

    if (isMobile) {
      await page.getByRole('button', { name: /Menu profil Kasir/i }).click();
    } else {
      await page.getByRole('button', { name: /Profil aktif: Kasir/i }).click();
    }
    await page.getByRole('group', { name: 'Ganti peran demo' }).getByRole('button', { name: 'Pemilik', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard Operasional' })).toBeVisible();

    // Pastikan responsif bebas horizontal overflow pada 320px di mobile
    if (isMobile) {
      await page.setViewportSize({ width: 320, height: 568 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
