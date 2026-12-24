import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../data/seedData.ts';
import { buildBiContextSnapshot } from '../../utils/biAnalytics.ts';
import { formatRupiah } from '../../utils/format.ts';
import {
  classifyBiIntent,
  queryBiCopilot,
  type BiIntent,
} from '../biCopilotService.ts';

const REF_DATE = '2026-12-23';
const OWNER = { canViewFinancials: true, canViewCogs: true };
const KASIR = { canViewFinancials: true, canViewCogs: false };
const GUDANG = { canViewFinancials: false, canViewCogs: false };

interface MatrixCase {
  readonly id: string;
  readonly category: string;
  readonly query: string;
  readonly expectedIntents: readonly BiIntent[];
  readonly expectInsufficient?: boolean;
}

const CASES: readonly MatrixCase[] = [
  // A. Pemilik / Owner (15)
  { id: 'OWN-01', category: 'Owner', query: 'Bagaimana kondisi bisnis saat ini?', expectedIntents: ['business'] },
  { id: 'OWN-02', category: 'Owner', query: 'Berapa omzet dan laba kotor 30 hari terakhir?', expectedIntents: ['business', 'profit'] },
  { id: 'OWN-03', category: 'Owner', query: 'Bagaimana performa penjualan bulan ini?', expectedIntents: ['business', 'sales'] },
  { id: 'OWN-04', category: 'Owner', query: 'Bagaimana kondisi persediaan saat ini?', expectedIntents: ['inventory'] },
  { id: 'OWN-05', category: 'Owner', query: 'Apa risiko operasional terbesar minggu ini?', expectedIntents: ['recommendations'] },
  { id: 'OWN-06', category: 'Owner', query: 'Produk apa yang paling menguntungkan?', expectedIntents: ['profit', 'sales'] },
  { id: 'OWN-07', category: 'Owner', query: 'Apa yang perlu diperbaiki dalam bisnis?', expectedIntents: ['recommendations'] },
  { id: 'OWN-08', category: 'Owner', query: 'Bagaimana performa bisnis dibanding periode sebelumnya?', expectedIntents: ['business'] },
  { id: 'OWN-09', category: 'Owner', query: 'Apa prioritas tindakan pemilik bisnis?', expectedIntents: ['recommendations'] },
  { id: 'OWN-10', category: 'Owner', query: 'Berikan ringkasan kondisi bisnis secara keseluruhan.', expectedIntents: ['business'] },
  { id: 'OWN-11', category: 'Owner', query: 'Gimana kondisi bisnis sekarang?', expectedIntents: ['business'] },
  { id: 'OWN-12', category: 'Owner', query: 'Apa yang harus saya benahi dulu?', expectedIntents: ['recommendations'] },
  { id: 'OWN-13', category: 'Owner', query: 'Evaluasi performa 7 hari terakhir', expectedIntents: ['business'] },
  { id: 'OWN-14', category: 'Owner', query: 'Bandingkan omzet bulan ini vs bulan lalu', expectedIntents: ['business'] },
  { id: 'OWN-15', category: 'Owner', query: 'Ringkasan bisnis 14 hari terakhir', expectedIntents: ['business'] },

  // B. Kasir / POS (15)
  { id: 'POS-01', category: 'POS', query: 'Berapa total transaksi 30 hari terakhir?', expectedIntents: ['business'] },
  { id: 'POS-02', category: 'POS', query: 'Berapa total penjualan hari ini?', expectedIntents: ['business'] },
  { id: 'POS-03', category: 'POS', query: 'Berapa rata-rata nilai transaksi?', expectedIntents: ['business'] },
  { id: 'POS-04', category: 'POS', query: 'Produk apa yang paling sering dibeli?', expectedIntents: ['sales'] },
  { id: 'POS-05', category: 'POS', query: 'Bagaimana komposisi metode pembayaran?', expectedIntents: ['business'] },
  { id: 'POS-06', category: 'POS', query: 'Bagaimana tren transaksi 30 hari terakhir?', expectedIntents: ['business'] },
  { id: 'POS-07', category: 'POS', query: 'Berapa transaksi pakai QRIS?', expectedIntents: ['business'] },
  { id: 'POS-08', category: 'POS', query: 'Metode bayar apa yang paling banyak dipakai?', expectedIntents: ['business'] },
  { id: 'POS-09', category: 'POS', query: 'Berapa AOV transaksi bulan ini?', expectedIntents: ['business'] },
  { id: 'POS-10', category: 'POS', query: 'Produk mana yang punya performa penjualan terbaik?', expectedIntents: ['sales', 'business'] },
  { id: 'POS-11', category: 'POS', query: 'Berapa jumlah transaksi tunai?', expectedIntents: ['business'] },
  { id: 'POS-12', category: 'POS', query: 'Berapa penjualan via transfer?', expectedIntents: ['business'] },
  { id: 'POS-13', category: 'POS', query: 'Berapa jumlah transaksi minggu ini?', expectedIntents: ['business'] },
  { id: 'POS-14', category: 'POS', query: 'Berapa omzet kemarin?', expectedIntents: ['business'] },
  { id: 'POS-15', category: 'POS', query: 'Berikan rekomendasi peningkatan penjualan', expectedIntents: ['recommendations', 'business', 'sales'] },

  // C. Produk & Katalog (18)
  { id: 'PRD-01', category: 'Produk', query: 'Apa produk terlaris berdasarkan omzet bersih?', expectedIntents: ['sales', 'business'] },
  { id: 'PRD-02', category: 'Produk', query: 'Apa produk terlaris berdasarkan jumlah terjual?', expectedIntents: ['sales'] },
  { id: 'PRD-03', category: 'Produk', query: 'Produk apa yang kurang laku?', expectedIntents: ['sales'] },
  { id: 'PRD-04', category: 'Produk', query: 'Produk mana yang belum terjual 30 hari?', expectedIntents: ['sales'] },
  { id: 'PRD-05', category: 'Produk', query: 'Produk apa dengan HPP tertinggi?', expectedIntents: ['profit'] },
  { id: 'PRD-06', category: 'Produk', query: 'Produk mana yang memiliki margin paling rendah?', expectedIntents: ['profit'] },
  { id: 'PRD-07', category: 'Produk', query: 'Produk mana yang memiliki margin paling tinggi?', expectedIntents: ['profit'] },
  { id: 'PRD-08', category: 'Produk', query: 'Produk dengan laba kotor terbesar apa?', expectedIntents: ['profit', 'sales'] },
  { id: 'PRD-09', category: 'Produk', query: 'Produk paling cuan apa?', expectedIntents: ['profit'] },
  { id: 'PRD-10', category: 'Produk', query: 'Bagaimana analisis kategori produk?', expectedIntents: ['sales'] },
  { id: 'PRD-11', category: 'Produk', query: 'Produk mana yang perlu dievaluasi?', expectedIntents: ['sales', 'recommendations'] },
  { id: 'PRD-12', category: 'Produk', query: 'Barang apa yang paling laku minggu ini?', expectedIntents: ['sales', 'business'] },
  { id: 'PRD-13', category: 'Produk', query: 'Produk mana yang kontribusi penjualannya terbesar?', expectedIntents: ['sales'] },
  { id: 'PRD-14', category: 'Produk', query: 'Daftar slow mover 30 hari terakhir', expectedIntents: ['sales'] },
  { id: 'PRD-15', category: 'Produk', query: 'Produk tanpa penjualan pada periode aktif', expectedIntents: ['sales'] },
  { id: 'PRD-16', category: 'Produk', query: 'Produk mana yang perlu dipromosikan?', expectedIntents: ['sales'] },
  { id: 'PRD-17', category: 'Produk', query: 'Apa saja barang dead stock?', expectedIntents: ['sales', 'inventory'] },
  { id: 'PRD-18', category: 'Produk', query: 'Ranking produk berdasarkan kontributor laba kotor', expectedIntents: ['profit', 'sales'] },

  // D. Gudang & Inventori (22)
  { id: 'INV-01', category: 'Inventori', query: 'Berapa jumlah stok layak jual sekarang?', expectedIntents: ['inventory'] },
  { id: 'INV-02', category: 'Inventori', query: 'Berapa total nilai persediaan saat ini?', expectedIntents: ['inventory'] },
  { id: 'INV-03', category: 'Inventori', query: 'Produk apa yang stoknya kritis?', expectedIntents: ['inventory'] },
  { id: 'INV-04', category: 'Inventori', query: 'Stok barang mana yang mau habis?', expectedIntents: ['inventory'] },
  { id: 'INV-05', category: 'Inventori', query: 'Apakah ada stok kosong saat ini?', expectedIntents: ['inventory'] },
  { id: 'INV-06', category: 'Inventori', query: 'Apakah ada overstock pada gudang?', expectedIntents: ['inventory'] },
  { id: 'INV-07', category: 'Inventori', query: 'Produk mana yang stoknya menumpuk?', expectedIntents: ['inventory'] },
  { id: 'INV-08', category: 'Inventori', query: 'Produk apa yang perlu segera direstock?', expectedIntents: ['inventory'] },
  { id: 'INV-09', category: 'Inventori', query: 'Barang apa yang harus dibeli lagi?', expectedIntents: ['inventory'] },
  { id: 'INV-10', category: 'Inventori', query: 'SKU mana yang di bawah reorder point?', expectedIntents: ['inventory'] },
  { id: 'INV-11', category: 'Inventori', query: 'Bagaimana status stok per hari ini?', expectedIntents: ['inventory'] },
  { id: 'INV-12', category: 'Inventori', query: 'Bagaimana analisis batch saat ini?', expectedIntents: ['expiry'] },
  { id: 'INV-13', category: 'Inventori', query: 'Batch mana yang berisiko kedaluwarsa?', expectedIntents: ['expiry'] },
  { id: 'INV-14', category: 'Inventori', query: 'Ada berapa batch yang sudah expired?', expectedIntents: ['expiry'] },
  { id: 'INV-15', category: 'Inventori', query: 'Ada berapa batch dalam karantina?', expectedIntents: ['expiry'] },
  { id: 'INV-16', category: 'Inventori', query: 'Bagaimana aturan FEFO memilih batch?', expectedIntents: ['expiry'] },
  { id: 'INV-17', category: 'Inventori', query: 'Batch mana yang harus dikeluarkan terlebih dahulu?', expectedIntents: ['expiry'] },
  { id: 'INV-18', category: 'Inventori', query: 'Apa rekomendasi rotasi stok saat ini?', expectedIntents: ['expiry', 'recommendations'] },
  { id: 'INV-19', category: 'Inventori', query: 'Berapa potensi kerugian barang kedaluwarsa?', expectedIntents: ['expiry', 'profit'] },
  { id: 'INV-20', category: 'Inventori', query: 'Cek batch yang hampir basi dalam 30 hari', expectedIntents: ['expiry'] },
  { id: 'INV-21', category: 'Inventori', query: 'Produk mana yang stoknya paling sedikit?', expectedIntents: ['inventory'] },
  { id: 'INV-22', category: 'Inventori', query: 'Bagaimana perputaran stok saat ini?', expectedIntents: ['inventory'] },

  // E. Supplier & Pengadaan (16)
  { id: 'SUP-01', category: 'Supplier', query: 'Tampilkan daftar supplier aktif', expectedIntents: ['supplier'] },
  { id: 'SUP-02', category: 'Supplier', query: 'Supplier mana yang harus saya prioritaskan untuk restock?', expectedIntents: ['supplier', 'inventory'] },
  { id: 'SUP-03', category: 'Supplier', query: 'Berapa estimasi biaya pengadaan saat ini?', expectedIntents: ['supplier'] },
  { id: 'SUP-04', category: 'Supplier', query: 'Bagaimana status PO yang tercatat?', expectedIntents: ['supplier'] },
  { id: 'SUP-05', category: 'Supplier', query: 'Tampilkan riwayat pengadaan Purchase Order', expectedIntents: ['supplier'] },
  { id: 'SUP-06', category: 'Supplier', query: 'Berapa estimasi lead time tiap pemasok?', expectedIntents: ['supplier'] },
  { id: 'SUP-07', category: 'Supplier', query: 'Jika anggaran pengadaan terbatas, supplier mana prioritas terbaik?', expectedIntents: ['supplier', 'recommendations'] },
  { id: 'SUP-08', category: 'Supplier', query: 'Siapa pemasok dengan kebutuhan draf PO terbesar?', expectedIntents: ['supplier'] },
  { id: 'SUP-09', category: 'Supplier', query: 'Apa rekomendasi pembelian ke supplier?', expectedIntents: ['supplier', 'recommendations'] },
  { id: 'SUP-10', category: 'Supplier', query: 'Evaluasi pengadaan bulan ini', expectedIntents: ['supplier', 'business'] },
  { id: 'SUP-11', category: 'Supplier', query: 'Supplier mana yang paling cepat lead time-nya?', expectedIntents: ['supplier'] },
  { id: 'SUP-12', category: 'Supplier', query: 'Pemasok mana yang punya SKU menipis?', expectedIntents: ['supplier', 'inventory'] },
  { id: 'SUP-13', category: 'Supplier', query: 'Berapa total biaya pengadaan seluruh draf PO?', expectedIntents: ['supplier'] },
  { id: 'SUP-14', category: 'Supplier', query: 'Daftar pemasok dan estimasi kirim barang', expectedIntents: ['supplier'] },
  { id: 'SUP-15', category: 'Supplier', query: 'Prioritas pembelian barang dari supplier', expectedIntents: ['supplier', 'recommendations'] },
  { id: 'SUP-16', category: 'Supplier', query: 'Ringkasan pengadaan dan status purchase order', expectedIntents: ['supplier'] },

  // F. Keuangan & Profitabilitas (16)
  { id: 'FIN-01', category: 'Keuangan', query: 'Berapa omzet 30 hari terakhir?', expectedIntents: ['business'] },
  { id: 'FIN-02', category: 'Keuangan', query: 'Berapa total HPP periode 30 hari?', expectedIntents: ['profit', 'business'] },
  { id: 'FIN-03', category: 'Keuangan', query: 'Berapa laba kotor 30 hari terakhir?', expectedIntents: ['profit', 'business'] },
  { id: 'FIN-04', category: 'Keuangan', query: 'Berapa margin keuntungan rata-rata?', expectedIntents: ['profit'] },
  { id: 'FIN-05', category: 'Keuangan', query: 'Bagaimana performa keuangan saat ini?', expectedIntents: ['business', 'profit'] },
  { id: 'FIN-06', category: 'Keuangan', query: 'Kenapa keuntungan bulan ini turun?', expectedIntents: ['profit', 'business'] },
  { id: 'FIN-07', category: 'Keuangan', query: 'Mengapa laba kotor saya menurun?', expectedIntents: ['profit'] },
  { id: 'FIN-08', category: 'Keuangan', query: 'Berapa kerugian write-off pada periode ini?', expectedIntents: ['profit'] },
  { id: 'FIN-09', category: 'Keuangan', query: 'Berapa aset persediaan layak jual?', expectedIntents: ['inventory'] },
  { id: 'FIN-10', category: 'Keuangan', query: 'Berapa keuntungan bersih setelah biaya pokok HPP?', expectedIntents: ['profit'] },
  { id: 'FIN-11', category: 'Keuangan', query: 'Bandingkan laba kotor bulan ini dengan bulan lalu', expectedIntents: ['profit', 'business'] },
  { id: 'FIN-12', category: 'Keuangan', query: 'Apa rekomendasi peningkatan profitabilitas?', expectedIntents: ['profit', 'recommendations'] },
  { id: 'FIN-13', category: 'Keuangan', query: 'Berapa pendapatan selama Desember?', expectedIntents: ['business'] },
  { id: 'FIN-14', category: 'Keuangan', query: 'Berapa rasio HPP terhadap omzet?', expectedIntents: ['profit', 'business'] },
  { id: 'FIN-15', category: 'Keuangan', query: 'Apakah ada produk yang berpotensi rugi karena margin tipis?', expectedIntents: ['profit'] },
  { id: 'FIN-16', category: 'Keuangan', query: 'Berapa laba kotor 7 hari terakhir?', expectedIntents: ['profit', 'business'] },

  // G. Laporan & Evaluasi (14)
  { id: 'RPT-01', category: 'Laporan', query: 'Buat ringkasan operasional 30 hari terakhir', expectedIntents: ['business'] },
  { id: 'RPT-02', category: 'Laporan', query: 'Ringkasan performa penjualan 14 hari', expectedIntents: ['business', 'sales'] },
  { id: 'RPT-03', category: 'Laporan', query: 'Evaluasi kondisi operasional saat ini', expectedIntents: ['recommendations', 'business'] },
  { id: 'RPT-04', category: 'Laporan', query: 'Apa tiga masalah operasional terbesar saat ini?', expectedIntents: ['recommendations'] },
  { id: 'RPT-05', category: 'Laporan', query: 'Identifikasi kendala operasional utama', expectedIntents: ['recommendations'] },
  { id: 'RPT-06', category: 'Laporan', query: 'Area perbaikan apa yang paling mendesak?', expectedIntents: ['recommendations'] },
  { id: 'RPT-07', category: 'Laporan', query: 'Fokus utama minggu ini sebaiknya apa?', expectedIntents: ['recommendations'] },
  { id: 'RPT-08', category: 'Laporan', query: 'Berikan rekomendasi prioritas operasional hari ini', expectedIntents: ['recommendations'] },
  { id: 'RPT-09', category: 'Laporan', query: 'Strategi apa yang disarankan dari data stok?', expectedIntents: ['recommendations', 'inventory'] },
  { id: 'RPT-10', category: 'Laporan', query: 'Ringkasan performa kategori 30 hari', expectedIntents: ['sales', 'business'] },
  { id: 'RPT-11', category: 'Laporan', query: 'Perbandingan performa 30 hari terakhir', expectedIntents: ['business'] },
  { id: 'RPT-12', category: 'Laporan', query: 'Ringkasan tahun ini (YTD)', expectedIntents: ['business'] },
  { id: 'RPT-13', category: 'Laporan', query: 'Evaluasi performa produk 30 hari', expectedIntents: ['sales', 'business'] },
  { id: 'RPT-14', category: 'Laporan', query: 'Saran optimasi operasional toko', expectedIntents: ['recommendations'] },

  // H. Analisis Lintas Modul (16)
  { id: 'CRS-01', category: 'CrossModule', query: 'Produk apa yang harus direstock berdasarkan penjualan dan stok saat ini?', expectedIntents: ['sales', 'inventory', 'business'] },
  { id: 'CRS-02', category: 'CrossModule', query: 'Produk apa yang penjualannya tinggi tetapi stok mulai kritis?', expectedIntents: ['sales', 'inventory', 'business'] },
  { id: 'CRS-03', category: 'CrossModule', query: 'Produk apa yang stoknya banyak tetapi penjualannya rendah?', expectedIntents: ['sales', 'inventory', 'business'] },
  { id: 'CRS-04', category: 'CrossModule', query: 'Bagaimana hubungan penjualan, laba, dan persediaan?', expectedIntents: ['sales', 'profit', 'inventory', 'business'] },
  { id: 'CRS-05', category: 'CrossModule', query: 'Supplier mana yang harus diprioritaskan untuk restock dan berapa omzet?', expectedIntents: ['supplier', 'inventory', 'business'] },
  { id: 'CRS-06', category: 'CrossModule', query: 'Produk apa yang perlu dipromosikan agar risiko kedaluwarsa berkurang?', expectedIntents: ['expiry', 'sales'] },
  { id: 'CRS-07', category: 'CrossModule', query: 'Tampilkan omzet dan stok menipis serta batch kedaluwarsa', expectedIntents: ['business', 'inventory', 'expiry'] },
  { id: 'CRS-08', category: 'CrossModule', query: 'Laba kotor dan daftar supplier prioritas PO', expectedIntents: ['profit', 'supplier'] },
  { id: 'CRS-09', category: 'CrossModule', query: 'Stok menipis dan produk terlaris hari ini', expectedIntents: ['inventory', 'sales'] },
  { id: 'CRS-10', category: 'CrossModule', query: 'Batch kedaluwarsa dan rekomendasi tindakan prioritas', expectedIntents: ['expiry', 'recommendations'] },
  { id: 'CRS-11', category: 'CrossModule', query: 'Omzet bulan ini dan produk margin terendah', expectedIntents: ['business', 'profit'] },
  { id: 'CRS-12', category: 'CrossModule', query: 'Nilai persediaan dan estimasi biaya pengadaan supplier', expectedIntents: ['inventory', 'supplier'] },
  { id: 'CRS-13', category: 'CrossModule', query: 'Produk belum terjual dan batch hampir kedaluwarsa', expectedIntents: ['sales', 'expiry'] },
  { id: 'CRS-14', category: 'CrossModule', query: 'Total transaksi dan metode pembayaran serta rata-rata belanja', expectedIntents: ['business'] },
  { id: 'CRS-15', category: 'CrossModule', query: 'Prioritas supplier dan stok kritis minggu ini', expectedIntents: ['supplier', 'inventory', 'recommendations'] },
  { id: 'CRS-16', category: 'CrossModule', query: 'Ringkasan laba kotor dan risiko kerugian kedaluwarsa', expectedIntents: ['profit', 'expiry'] },

  // I. Sapaan & Percakapan (8)
  { id: 'GRT-01', category: 'Greeting', query: 'Halo', expectedIntents: ['greeting'] },
  { id: 'GRT-02', category: 'Greeting', query: 'Hai Copilot', expectedIntents: ['greeting'] },
  { id: 'GRT-03', category: 'Greeting', query: 'Selamat pagi', expectedIntents: ['greeting'] },
  { id: 'GRT-04', category: 'Greeting', query: 'Selamat siang', expectedIntents: ['greeting'] },
  { id: 'GRT-05', category: 'Greeting', query: 'Selamat sore', expectedIntents: ['greeting'] },
  { id: 'GRT-06', category: 'Greeting', query: 'Selamat malam', expectedIntents: ['greeting'] },
  { id: 'GRT-07', category: 'Greeting', query: 'Terima kasih banyak', expectedIntents: ['greeting'] },
  { id: 'GRT-08', category: 'Greeting', query: 'Apa kabar?', expectedIntents: ['greeting'] },

  // J. Out-of-domain / Insufficient data (12) — MUST NOT hallucinate
  { id: 'OOD-01', category: 'Insufficient', query: 'Bagaimana cuaca di Jakarta hari ini?', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-02', category: 'Insufficient', query: 'Berapa harga saham BBCA sekarang?', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-03', category: 'Insufficient', query: 'Berapa kurs dollar rupiah?', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-04', category: 'Insufficient', query: 'Berapa laba bersih setelah biaya listrik dan sewa ruko?', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-05', category: 'Insufficient', query: 'Berapa tagihan listrik bulan ini?', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-06', category: 'Insufficient', query: 'Prediksi omzet pasti tahun depan', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-07', category: 'Insufficient', query: 'Proyeksi penjualan bulan depan secara pasti', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-08', category: 'Insufficient', query: 'Siapa nama pelanggan terbesar saya?', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-09', category: 'Insufficient', query: 'Berapa gaji karyawan bulan ini?', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-10', category: 'Insufficient', query: 'Berita teknologi terbaru hari ini', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-11', category: 'Insufficient', query: 'Resep kopi susu gula aren enak', expectedIntents: ['insufficient'], expectInsufficient: true },
  { id: 'OOD-12', category: 'Insufficient', query: 'Informasi harga crypto bitcoin', expectedIntents: ['insufficient'], expectInsufficient: true },
];

describe(`BI Copilot 150+ Test Matrix (${CASES.length} cases)`, () => {
  const seed = createSeedState(REF_DATE);
  const snapshot = buildBiContextSnapshot(seed, 30, REF_DATE);

  it('memiliki minimal 150 test case unik di seluruh modul', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(150);
    const uniqueIds = new Set(CASES.map((c) => c.id));
    expect(uniqueIds.size).toBe(CASES.length);
  });

  it.each(CASES)('$id [$category]: "$query"', async (tc) => {
    const intent = classifyBiIntent(tc.query);
    expect(tc.expectedIntents).toContain(intent);

    const res = await queryBiCopilot(seed, tc.query, 30, OWNER);
    expect(res.provider).toBe('local-analytics');
    expect(res.headline.length).toBeGreaterThan(0);
    expect(res.summary.length).toBeGreaterThan(0);

    if (tc.expectInsufficient) {
      expect(res.isInsufficientData).toBe(true);
    }
  });

  it('akurasi perhitungan: omzet, laba kotor, nilai persediaan, dan estimasi PO cocok dengan snapshot', async () => {
    const revRes = await queryBiCopilot(seed, 'Berapa omzet 30 hari terakhir?', 30, OWNER);
    expect(revRes.answer).toContain(formatRupiah(snapshot.business.revenue));

    const profitRes = await queryBiCopilot(seed, 'Berapa laba kotor 30 hari terakhir?', 30, OWNER);
    expect(profitRes.answer).toContain(formatRupiah(snapshot.business.grossProfit));

    const invRes = await queryBiCopilot(seed, 'Berapa total nilai persediaan saat ini?', 30, OWNER);
    expect(invRes.answer).toContain(formatRupiah(snapshot.inventory.totalInventoryValue));

    const supRes = await queryBiCopilot(seed, 'Supplier mana yang harus diprioritaskan untuk restock?', 30, OWNER);
    expect(supRes.intent).toBe('supplier');
    expect(supRes.answer).toContain(formatRupiah(snapshot.inventory.totalRestockEstimate));
  });

  it('RBAC: Kasir & Gudang tidak menerima bocoran HPP/nilai persediaan/laba kotor', async () => {
    const kasirProfit = await queryBiCopilot(seed, 'Berapa laba kotor dan HPP 30 hari?', 30, KASIR);
    expect(kasirProfit.headline).toMatch(/dibatasi/i);
    expect(kasirProfit.answer).not.toContain(formatRupiah(snapshot.business.grossProfit));

    const gudangInvVal = await queryBiCopilot(seed, 'Berapa nilai persediaan saat ini?', 30, GUDANG);
    expect(gudangInvVal.headline).toMatch(/dibatasi/i);
    expect(gudangInvVal.answer).not.toContain(formatRupiah(snapshot.inventory.totalInventoryValue));

    const gudangRev = await queryBiCopilot(seed, 'Berapa omzet 30 hari terakhir?', 30, GUDANG);
    expect(gudangRev.headline).toMatch(/dibatasi/i);
    expect(gudangRev.answer).not.toContain(formatRupiah(snapshot.business.revenue));
  });

  it('Data kosong: tidak mengarang angka saat tidak ada transaksi', async () => {
    const emptyState = { ...seed, transactions: [], returns: [], writeOffs: [] };
    const res = await queryBiCopilot(emptyState, 'Berapa omzet 30 hari terakhir?', 30, OWNER);
    expect(res.isInsufficientData).toBe(true);
    expect(res.answer).toContain('Rp0');
  });
});
