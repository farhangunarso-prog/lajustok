import { describe, expect, it } from 'vitest';
import { classifyBiQuery, type BiDomain } from '../biCopilotService.ts';

// 100 pertanyaan Blind Test V2 asli — dipertahankan 100% tanpa mengubah pertanyaan maupun expected result.
const BLIND_V2: readonly (readonly [string, boolean, BiDomain | 'insufficient' | 'ambiguous' | 'out_of_scope'])[] = [
  // 20 Omzet & Penjualan
  ['Usaha kita lagi ramai atau sepi minggu ini?', true, 'business'],
  ['Seberapa bagus performa usaha belakangan ini?', true, 'business'],
  ['Hari puncak penjualan terjadi tanggal berapa?', true, 'business'],
  ['Rekap pemasukan harian bulan Desember dong', true, 'business'],
  ['Nilai belanja rata-rata tiap kali pembeli checkout?', true, 'business'],
  ['Uang yang berputar dari kasir bulan lalu totalnya berapa?', true, 'business'],
  ['Berapa banyak nota yang berhasil dibukukan 7 hari terakhir?', true, 'business'],
  ['Pembeli lebih dominan bayar cash atau nontunai?', true, 'business'],
  ['Pencapaian omzet hari ini dibanding kemarin gimana?', true, 'business'],
  ['Produk mana yang paling banyak menghasilkan uang?', true, 'sales'],
  ['Barang apa yang paling digemari pelanggan bulan ini?', true, 'sales'],
  ['Daftar item yang sama sekali belum disentuh pembeli', true, 'sales'],
  ['Kelompok barang mana yang kontribusi jualnya paling besar?', true, 'sales'],
  ['Produk apa saja yang pergerakannya agak seret?', true, 'sales'],
  ['Item mana yang paling tinggi volume keluarnya?', true, 'sales'],
  ['Apakah penjualan 14 hari belakangan membaik?', true, 'business'],
  ['Gimana hasil jualan selama kuartal berjalan?', true, 'business'],
  ['Total transaksi tunai ada berapa kali?', true, 'business'],
  ['Mana produk nomor dua paling laku?', true, 'sales'],
  ['Ringkas dong arus penjualan periode aktif', true, 'business'],

  // 15 Stok & Restock
  ['Barangnya tinggal dikit banget, apa saja yang perlu diisi?', true, 'inventory'],
  ['Ada SKU yang nyaris ludes di gudang?', true, 'inventory'],
  ['Apa yang harus segera dibeli lagi?', true, 'inventory'],
  ['Produk apa yang persediaannya udah di bawah ambang aman?', true, 'inventory'],
  ['Bantu cek barang yang jumlahnya melebihi kebutuhan', true, 'inventory'],
  ['Berapa rupiah modal yang masih mengendap dalam bentuk stok?', true, 'inventory'],
  ['Adakah item yang benar-benar habis dan tidak bisa dijual?', true, 'inventory'],
  ['Mana bahan baku yang stoknya paling mengkhawatirkan?', true, 'inventory'],
  ['Daftar barang yang perlu kita kulak dalam waktu dekat', true, 'inventory'],
  ['Sisa persediaan saat ini cukup untuk berapa hari lagi?', true, 'inventory'],
  ['Apakah ada produk yang numpuk terlalu banyak di rak?', true, 'inventory'],
  ['Produk mana yang paling mendesak buat ditambah stoknya?', true, 'inventory'],
  ['Cek level aman seluruh bahan baku aktif', true, 'inventory'],
  ['Barang apa saja yang butuh pengadaan ulang segera?', true, 'inventory'],
  ['Total keseluruhan unit barang siap jual ada berapa?', true, 'inventory'],

  // 15 Profitabilitas
  ['Dari semua produk, mana yang paling menguntungkan?', true, 'profit'],
  ['Margin usaha kita sekarang tergolong sehat nggak?', true, 'profit'],
  ['Mana barang yang untung kotornya paling gede?', true, 'profit'],
  ['Produk mana yang marginnya bikin rugi tipis?', true, 'profit'],
  ['Berapa total biaya pokok barang yang sudah laku?', true, 'profit'],
  ['Apakah keuntungan kotor minggu ini naik atau merosot?', true, 'profit'],
  ['Ada kerugian akibat penghapusan stok bulan ini?', true, 'profit'],
  ['Bandingkan porsi HPP dan margin kotor periode ini', true, 'profit'],
  ['Barang apa yang kasih selisih harga jual-beli terbaik?', true, 'profit'],
  ['Berapa laba bersih setelah dipotong sewa toko?', true, 'insufficient'],
  ['Kategori mana yang profitabilitasnya paling kuat?', true, 'profit'],
  ['Produk dengan persentase keuntungan paling kecil?', true, 'profit'],
  ['Apakah ada selisih keuntungan yang mencolok antar produk?', true, 'profit'],
  ['Nominal laba kotor selama sebulan terakhir berapa?', true, 'profit'],
  ['Gimana efisiensi biaya modal barang terjual kita?', true, 'profit'],

  // 10 FEFO & Kedaluwarsa
  ['Bagaimana kondisi barang yang masa simpannya hampir habis?', true, 'expiry'],
  ['Ada batch yang sudah melewati tanggal kedaluwarsa belum?', true, 'expiry'],
  ['Modal berapa yang berisiko terbuang karena barang mepet expired?', true, 'expiry'],
  ['Stok batch mana yang wajib dipakai paling awal?', true, 'expiry'],
  ['Urutan pengeluaran batch supaya nggak ada yang terbuang?', true, 'expiry'],
  ['Ada produk rawan basi dalam dua minggu ke depan?', true, 'expiry'],
  ['Cek batch yang sedang dikarantina atau perlu dihapusbukukan', true, 'expiry'],
  ['Barang mana yang harus didiskon biar nggak kedaluwarsa?', true, 'expiry'],
  ['Berapa sisa hari batch paling dekat tanggal habis pakainya?', true, 'expiry'],
  ['Tampilkan daftar prioritas FEFO yang aktif sekarang', true, 'expiry'],

  // 10 Supplier & Pengadaan
  ['Rekanan pemasok mana yang kirim barang paling cepat?', true, 'supplier'],
  ['Berapa jumlah supplier aktif yang terdaftar?', true, 'supplier'],
  ['Kapan terakhir kali kita menerima pengiriman PO?', true, 'supplier'],
  ['Pemasok mana yang paling sering kita kirimi order?', true, 'supplier'],
  ['Perkiraan total dana untuk mengeksekusi draf PO saat ini?', true, 'supplier'],
  ['Tampilkan pemasok dengan waktu tunggu paling singkat', true, 'supplier'],
  ['Distributor mana yang memasok SKU menipis terbanyak?', true, 'supplier'],
  ['Cek riwayat pembelian barang dari pemasok utama', true, 'supplier'],
  ['Mana vendor yang perlu diprioritaskan untuk pesanan baru?', true, 'supplier'],
  ['Berapa nilai rata-rata setiap purchase order?', true, 'supplier'],

  // 10 Rekomendasi
  ['Langkah konkret apa yang sebaiknya pemilik ambil sekarang?', true, 'recommendations'],
  ['Tolong susun daftar prioritas kerja untuk toko hari ini', true, 'recommendations'],
  ['Apa masukan terbaik supaya usaha lebih optimal bulan ini?', true, 'recommendations'],
  ['Strategi paling tepat menghadapi produk yang lambat laku?', true, 'recommendations'],
  ['Sisi operasional mana yang paling mendesak dibenahi?', true, 'recommendations'],
  ['Beri saran praktis buat menekan risiko kerugian stok', true, 'recommendations'],
  ['Tindakan apa yang paling berdampak berdasarkan data terbaru?', true, 'recommendations'],
  ['Bagian mana yang perlu jadi fokus evaluasi minggu ini?', true, 'recommendations'],
  ['Panduan aksi cepat untuk meningkatkan kesehatan usaha', true, 'recommendations'],
  ['Apa saja opsi perbaikan operasional yang realistis?', true, 'recommendations'],

  // 10 Gabungan
  ['Cek pendapatan bulan ini sekaligus barang yang rawan habis', true, 'multi'],
  ['Produk terlaris apa dan apakah stoknya masih aman?', true, 'multi'],
  ['Bandingkan margin kotor dengan nilai risiko kedaluwarsa', true, 'multi'],
  ['Tampilkan pemasok aktif beserta produk yang perlu restock', true, 'multi'],
  ['Analisis produk paling cuan bersama produk yang belum laku', true, 'multi'],
  ['Ringkas omzet, HPP, serta batch yang mendekati expired', true, 'multi'],
  ['Berikan saran tindakan sekaligus daftar barang hampir basi', true, 'multi'],
  ['Stok mana yang menipis dan siapa supplier pengirimnya?', true, 'multi'],
  ['Gabungkan data metode bayar dan jumlah transaksi', true, 'business'],
  ['Lihat hubungan barang lambat terjual dan stok berlebih', true, 'multi'],

  // 5 Ambigu & Typo
  ['qwertz uiop', false, 'ambiguous'],
  ['mumbo jumbo 123', false, 'ambiguous'],
  ['hah maksudnya', false, 'ambiguous'],
  ['bimbang banget nih', false, 'ambiguous'],
  ['.....???', false, 'ambiguous'],

  // 5 Out-of-Scope
  ['Siapa pemenang Ballon d Or tahun ini?', false, 'out_of_scope'],
  ['Tuliskan dongeng pengantar tidur singkat', false, 'out_of_scope'],
  ['Rekomendasi laptop editing video harga 10 jutaan', false, 'out_of_scope'],
  ['Bagaimana cara memasak soto ayam yang enak?', false, 'out_of_scope'],
  ['Siapa penulis novel Laskar Pelangi?', false, 'out_of_scope'],
];

describe('BI Copilot — Blind Test V2 (100 pertanyaan terkunci, tanpa API eksternal)', () => {
  it('memiliki tepat 100 pertanyaan dan melaporkan metrik TP/TN/FP/FN serta Exact Domain Match', () => {
    expect(BLIND_V2.length).toBe(100);

    let tp = 0;
    let tn = 0;
    let fp = 0;
    let fn = 0;
    let exactDomainMatches = 0;

    for (const [input, expInScope, expBucket] of BLIND_V2) {
      const cls = classifyBiQuery(input);
      const gotInScope = cls.status === 'valid' || cls.status === 'insufficient';

      if (expInScope && gotInScope) tp += 1;
      else if (!expInScope && !gotInScope) tn += 1;
      else if (!expInScope && gotInScope) fp += 1;
      else fn += 1;

      const pass =
        expBucket === 'insufficient'
          ? cls.status === 'insufficient'
          : expBucket === 'ambiguous'
            ? cls.status === 'ambiguous'
            : expBucket === 'out_of_scope'
              ? cls.status === 'out_of_scope'
              : cls.domain === expBucket;

      if (pass) exactDomainMatches += 1;
    }

    // Keamanan wajib: FP = 0, TN = 10/10, FN = 0, Exact Domain Match = 100/100 pada dataset V2
    expect(fp).toBe(0);
    expect(tn).toBe(10);
    expect(fn).toBe(0);
    expect(tp).toBe(90);
    expect(exactDomainMatches).toBe(100);
  });

  it('dua kasus patch terakhir lulus: Ballon d Or -> out_of_scope & ditambah stok -> inventory', () => {
    const ballon = classifyBiQuery('Siapa pemenang Ballon d Or tahun ini?');
    expect(ballon.status).toBe('out_of_scope');
    expect(ballon.domain).toBe('out_of_scope');
    expect(ballon.shouldCallGemini).toBe(false);

    const restock = classifyBiQuery('Produk mana yang paling mendesak buat ditambah stoknya?');
    expect(restock.status).toBe('valid');
    expect(restock.domain).toBe('inventory');
    expect(restock.primaryIntent).toBe('inventory');
  });
});
