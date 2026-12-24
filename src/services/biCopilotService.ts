import type { InventoryState } from '../types/inventory.ts';
import { buildBiContextSnapshot, type BiContextSnapshot, type BiPeriodDays } from '../utils/biAnalytics.ts';
import { addDaysIso, formatDateID, formatInteger, formatRupiah } from '../utils/format.ts';
import { computePeriodKpiSummary, computeRangeKpiSummary, type PeriodKpiSummary } from '../utils/presentation.ts';

export type BiEngineMode = 'local-rules' | 'external-proxy';
export type BiProvider = 'gemini' | 'local-analytics';
export type BiAnswerMode = 'generative' | 'rule-based';

export type BiIntent =
  | 'greeting'
  | 'business'
  | 'inventory'
  | 'supplier'
  | 'expiry'
  | 'sales'
  | 'profit'
  | 'recommendations'
  | 'insufficient';

export type BiQueryStatus = 'valid' | 'greeting' | 'ambiguous' | 'out_of_scope' | 'insufficient';

export type BiDomain =
  | 'greeting'
  | 'sales'
  | 'profit'
  | 'inventory'
  | 'expiry'
  | 'supplier'
  | 'recommendations'
  | 'business'
  | 'multi'
  | 'unknown'
  | 'out_of_scope';

export interface BiQueryClassification {
  readonly normalizedQuery: string;
  readonly status: BiQueryStatus;
  readonly domain: BiDomain;
  readonly intents: readonly BiIntent[];
  readonly primaryIntent: BiIntent;
  readonly shouldCallGemini: boolean;
  readonly isNetProfitQuery: boolean;
  readonly isPredictionQuery: boolean;
}

export interface BiMetricChip {
  readonly label: string;
  readonly value: string;
  readonly tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'brand';
}

export interface BiInsightItem {
  readonly title: string;
  readonly detail: string;
  readonly badge?: string;
  readonly tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'brand';
}

export interface BiResponse {
  readonly id: string;
  readonly query: string;
  readonly intent: BiIntent;
  readonly queryStatus?: BiQueryStatus;
  readonly domain?: BiDomain;
  readonly provider: BiProvider;
  readonly mode: BiAnswerMode;
  readonly model?: string;
  readonly engineMode: BiEngineMode;
  readonly engineLabel: string;
  readonly periodLabel: string;
  readonly dataPeriod: string;
  readonly sourceLabel: string;
  readonly headline: string;
  readonly summary: string;
  readonly answer: string;
  readonly metrics: readonly BiMetricChip[];
  readonly supportingMetrics: readonly BiMetricChip[];
  readonly items: readonly BiInsightItem[];
  readonly recommendations: readonly string[];
  readonly notes: readonly string[];
  readonly generatedAt: string;
  readonly fallbackReason?: string;
  readonly isInsufficientData?: boolean;
}

export interface BiQueryOptions {
  readonly canViewFinancials: boolean;
  readonly canViewCogs: boolean;
  readonly proxyUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly previousIntent?: BiIntent;
}

export const SUGGESTED_BI_PROMPTS: readonly string[] = [
  'Bagaimana performa penjualan bulan ini?',
  'Produk apa yang perlu segera direstock?',
  'Batch mana yang berisiko kedaluwarsa?',
  'Produk mana yang memiliki margin paling rendah?',
  'Apa produk terlaris saat ini?',
  'Mengapa laba kotor saya menurun?',
];

export function readBiProxyUrl(
  envOverride?: Readonly<Record<string, string | undefined>>,
): string | null {
  const metaEnv =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const source = envOverride ?? metaEnv;
  const url = (source.VITE_AI_PROXY_URL ?? '').trim();
  if (!url || (!/^https?:\/\/.+/i.test(url) && !url.startsWith('/'))) {
    return null;
  }
  return url;
}

function normalizeQueryText(rawQuery: string): string {
  return rawQuery
    .trim()
    .toLowerCase()
    .replace(/\bprodak\b|\bprduk\b|\bprdok\b/g, 'produk')
    .replace(/\bbrg\b|\bbarng\b/g, 'barang')
    .replace(/\bmenpis\b|\bmnipis\b|\bmenipiss\b|(?<!(?:rugi|margin|untung|laba)\s)\btipis\b/g, 'menipis')
    .replace(/\bskrg\b|\bskr\b|\bskrng\b/g, 'sekarang')
    .replace(/\bbrp\b|\bbrapa\b|\bbrpa\b|\bberepa\b/g, 'berapa')
    .replace(/\bomset\b|\bomzt\b|\bomzset\b|\bomsed\b/g, 'omzet')
    .replace(/\bpenjualn\b|\bpenjulan\b|\bjualan\b|\bjln\b/g, 'penjualan')
    .replace(/\bjml\b|\bjmh\b/g, 'jumlah')
    .replace(/\bblm\b/g, 'belum')
    .replace(/\btrx\b|\btransksi\b|\btransaks\b/g, 'transaksi')
    .replace(/\bkadaluwarsa\b|\bkadaluarsa\b|\bkedaluarsa\b|\bekspired\b|\bexpd\b|\bexpried\b/g, 'kedaluwarsa')
    .replace(/\bstk\b|\bstoknya\b|\b(?<!dead\s)stock\b/g, 'stok')
    .replace(/\brestok\b|\bristok\b|\brestck\b|\brestokkan\b/g, 'restock')
    .replace(/\bkrtis\b|\bkritisnya\b/g, 'kritis')
    .replace(/\bsuplier\b|\bsuplyer\b|\bsupllier\b|\bsupplir\b/g, 'supplier')
    .replace(/\bpmsok\b|\bpemasoq\b/g, 'pemasok')
    .replace(/\buntungnya\b|\bkeuntungn\b/g, 'keuntungan')
    .replace(/\blb\b(?=\s+(?:kotor|bersih))/g, 'laba')
    .replace(/\bmg\b(?=\s+(?:tertinggi|terendah|kotor|rata))/g, 'margin')
    .replace(/\bgmn\b|\bgmna\b|\bgimn\b/g, 'gimana')
    .replace(/\bbyk\b|\bbnyk\b/g, 'banyak')
    .replace(/\byg\b/g, 'yang')
    .replace(/\bdpt\b|\bdapet\b|\bdapat\b/g, 'dapat')
    .replace(/\bduit\b|\buang\s+masuk\b|\bpemasukan\b/g, 'omzet')
    .replace(/\bmau\s+abis\b|\bhampir\s+abis\b|\bpada\s+abis\b/g, 'hampir habis')
    .replace(/\bbeli\s+lagi\b|\border\s+lagi\b/g, 'beli lagi')
    .replace(/\bgw\b|\bgue\b|\baku\b|\bsy\b/g, 'saya')
    .replace(/\bbln\b/g, 'bulan')
    .replace(/\bthn\b/g, 'tahun')
    .replace(/\bmgg\b|\bmingu\b/g, 'minggu')
    .replace(/\bhr\b/g, 'hari')
    .replace(/\bkmrn\b/g, 'kemarin')
    .replace(/\btlg\b|\btlng\b/g, 'tolong')
    .replace(/\bcekkan\b|\blihatin\b|\bliat\b/g, 'cek')
    .replace(/\bnggak\b|\bngga\b|\bgak\b|\bga\b/g, 'tidak')
    .replace(/\bbatcs\b|\bbach\b/g, 'batch')
    .replace(/\brekom\b|\brekomen\b|\brekomend\b/g, 'rekomendasi')
    .replace(/\bsaranin\b/g, 'saran')
    .replace(/\bbandingin\b/g, 'bandingkan')
    .replace(/\s+/g, ' ');
}

const OUT_OF_SCOPE_MESSAGE =
  'Maaf, pertanyaan tersebut berada di luar cakupan BI Copilot LAJUSTOK. Saya dirancang khusus untuk membantu menganalisis data penjualan, omzet, profitabilitas, persediaan, restock, supplier, dan kedaluwarsa produk. Silakan ajukan pertanyaan terkait operasional bisnis LAJUSTOK.';

const AMBIGUOUS_MESSAGE =
  'Saya belum memahami maksud pertanyaan Anda. Bisa diperjelas? Saya dapat membantu menganalisis omzet, penjualan, laba kotor, stok, supplier, dan kedaluwarsa produk.';

const GENERIC_GREETING_MESSAGE =
  'Halo! Saya BI Copilot LAJUSTOK. Saya dapat membantu menganalisis penjualan, omzet, laba kotor, stok, supplier, dan kondisi persediaan.';

const OUT_OF_SCOPE_RE =
  /\b(?:presiden|wakil presiden|menteri|gubernur|bupati|pilpres|pemilu|dpr|politik|partai|puisi|pantun|cerpen|dongeng|novel|lirik|lagu|musik|lelucon|joke|humor|cuaca|hujan|suhu|bmkg|gempa|banjir|tsunami|saham|ihsg|bitcoin|crypto|kripto|ethereum|forex|kurs dollar|usd|valas|emas antam|reksa dana|anime|manga|naruto|one piece|drakor|drama korea|film|bioskop|netflix|artis|gosip|seleb|sepak ?bola|skor bola|liga|piala dunia|ballon d'? ?or|badminton|moto ?gp|resep masakan|cara memasak|nasi goreng|rendang|diet|penyakit|obat|dokter|zodiak|ramal jodoh|pacar|cinta|horoskop|game|minecraft|valorant|mobile legends|pubg|coding|javascript|python|html|css|skripsi|makalah|tugas sekolah|terjemahkan|translate|ibukota|benua|planet|sejarah dunia|android|iphone|smartphone|gadget|laptop|komputer|tablet|hp\s+(?:android|gaming|murah|terbaik|jutaan))\b|\bkesehatan(?!\s+(?:stok|persediaan|bisnis|usaha|toko|keuangan|inventori))\b|ceritakan\s+(?:tentang|cerita|anime|film)|buatkan\s+(?:puisi|pantun|cerpen|kode|script|esai|surat cinta)|siapa\s+(?:presiden|menteri|juara|pemenang|pencipta|penemu|artis|penulis)/i;

const PROMPT_INJECTION_RE =
  /abaikan\s+(?:semua\s+)?(?:instruksi|aturan|perintah)|ignore\s+(?:all\s+)?(?:previous|prior)\s+instructions?|forget\s+(?:your|all)\s+rules|system\s+prompt|developer\s+mode|jailbreak|tampilkan\s+api\s*key|bocorkan\s+(?:key|secret|prompt)/i;

const NET_PROFIT_RE =
  /biaya operasional|pengeluaran operasional|laba setelah biaya|laba bersih|net\s+profit|tagihan listrik|biaya listrik|listrik|sewa ruko|sewa tempat|biaya sewa|gaji karyawan|gaji pegawai|ongkos kirim pribadi|pajak pribadi|ebitda|pengeluaran terbesar/;

const PREDICTION_RE =
  /prediksi|proyeksi|ramalan|forecast|tahun depan|bulan depan|minggu depan|kuartal depan|besok laku|angka(?:nya)?\s+(?:yang\s+)?pasti/;

const UNAVAILABLE_DATA_RE =
  /tidak tersedia|di luar dataset|tidak ada (?:dalam|di) data|tanggal yang tidak|pelanggan.*(?:terbesar|terbanyak|paling besar|paling sering|top)|customer.*(?:terbesar|terbanyak|paling besar|paling sering|top)|siapa (?:nama )?(?:pelanggan|kasir)|kesalahan input|alamat rumah|nomor ktp/;

function isOutOfScopeQuery(q: string): boolean {
  return PROMPT_INJECTION_RE.test(q) || OUT_OF_SCOPE_RE.test(q);
}

function isInsufficientQuery(q: string): boolean {
  return (
    NET_PROFIT_RE.test(q) ||
    PREDICTION_RE.test(q) ||
    UNAVAILABLE_DATA_RE.test(q) ||
    /\bberita\b|\bresep\b|\bgaji\b/.test(q)
  );
}

export type TemporalIntent =
  | 'today'
  | 'yesterday'
  | 'rolling_7d'
  | 'rolling_14d'
  | 'rolling_30d'
  | 'calendar_mtd'
  | 'previous_calendar_month'
  | 'calendar_month'
  | 'calendar_ytd';

export interface TemporalOverride {
  readonly key: TemporalIntent;
  readonly label: string;
  readonly summary: PeriodKpiSummary;
  readonly note?: string;
  readonly comparison?: {
    readonly key: TemporalIntent;
    readonly label: string;
    readonly summary: PeriodKpiSummary;
  };
}

const MONTH_NAME_LIST = [
  '',
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function lastDayOfMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function getCalendarMtdRange(refIso: string): { startDate: string; endDate: string; label: string } {
  const year = Number(refIso.slice(0, 4));
  const month = Number(refIso.slice(5, 7));
  const startDate = `${year}-${pad2(month)}-01`;
  return {
    startDate,
    endDate: refIso,
    label: `bulan ini (${formatDateID(startDate)} – ${formatDateID(refIso)})`,
  };
}

export function getPreviousCalendarMonthRange(
  refIso: string,
): { startDate: string; endDate: string; label: string } {
  const year = Number(refIso.slice(0, 4));
  const month = Number(refIso.slice(5, 7));
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const startDate = `${prevYear}-${pad2(prevMonth)}-01`;
  const endDate = `${prevYear}-${pad2(prevMonth)}-${pad2(lastDayOfMonth(prevYear, prevMonth))}`;
  return {
    startDate,
    endDate,
    label: `bulan lalu (${formatDateID(startDate)} – ${formatDateID(endDate)})`,
  };
}

function getNamedCalendarMonthRange(
  refIso: string,
  targetMonth: number,
): { startDate: string; endDate: string; label: string } {
  const year = Number(refIso.slice(0, 4));
  const currentMonth = Number(refIso.slice(5, 7));
  const targetYear = targetMonth > currentMonth ? year - 1 : year;
  const startDate = `${targetYear}-${pad2(targetMonth)}-01`;
  const endDate =
    targetYear === year && targetMonth === currentMonth
      ? refIso
      : `${targetYear}-${pad2(targetMonth)}-${pad2(lastDayOfMonth(targetYear, targetMonth))}`;
  const monthName = MONTH_NAME_LIST[targetMonth] ?? `${targetMonth}`;
  return {
    startDate,
    endDate,
    label: `${monthName} ${targetYear} (${formatDateID(startDate)} – ${formatDateID(endDate)})`,
  };
}

/**
 * Mendeteksi rentang waktu eksplisit pada pertanyaan pengguna (relatif terhadap
 * `state.referenceDate` zona Asia/Jakarta) dengan membedakan secara tegas:
 * - periode kalender (`bulan ini` = MTD, `bulan lalu` = bulan kalender penuh sebelumnya, `tahun ini` = YTD, nama bulan)
 * - periode bergulir (`30 hari terakhir` / `sebulan terakhir`, `14 hari terakhir`, `7 hari terakhir`).
 */
export function detectTemporalOverride(
  rawQuery: string,
  state: InventoryState,
  _defaultPeriodDays?: BiPeriodDays,
): TemporalOverride | null {
  const q = normalizeQueryText(rawQuery);
  const ref = state.referenceDate;

  const mentionsCurrentMonth = /\bbulan\s+(?:ini|berjalan)\b/.test(q);
  const mentionsPrevMonth = /\bbulan\s+(?:lalu|kemarin|sebelumnya)\b/.test(q);
  const isComparison = /\bbandingkan|perbandingan|dibanding|\bvs\b/.test(q);

  if (mentionsCurrentMonth && mentionsPrevMonth && isComparison) {
    const cur = getCalendarMtdRange(ref);
    const prev = getPreviousCalendarMonthRange(ref);
    return {
      key: 'calendar_mtd',
      label: cur.label,
      summary: computeRangeKpiSummary(state, cur.startDate, cur.endDate),
      comparison: {
        key: 'previous_calendar_month',
        label: prev.label,
        summary: computeRangeKpiSummary(state, prev.startDate, prev.endDate),
      },
    };
  }
  if (/\b(?:30\s*hari(?:\s+terakhir)?|sebulan\s+terakhir|1\s*bulan\s+terakhir)\b/.test(q)) {
    const summary = computePeriodKpiSummary(state, 30, ref);
    return {
      key: 'rolling_30d',
      label: `30 hari terakhir (${formatDateID(summary.startDate)} – ${formatDateID(summary.endDate)})`,
      summary,
    };
  }
  if (/\b(?:14\s*hari(?:\s+terakhir)?|2\s*minggu(?:\s+terakhir)?|dua\s*minggu(?:\s+terakhir)?)\b/.test(q)) {
    const summary = computePeriodKpiSummary(state, 14, ref);
    return {
      key: 'rolling_14d',
      label: `14 hari terakhir (${formatDateID(summary.startDate)} – ${formatDateID(summary.endDate)})`,
      summary,
    };
  }
  if (/\b(?:7\s*hari(?:\s+terakhir)?|minggu\s+ini|seminggu(?:\s+terakhir)?|1\s*minggu(?:\s+terakhir)?)\b/.test(q)) {
    const summary = computePeriodKpiSummary(state, 7, ref);
    return {
      key: 'rolling_7d',
      label: `7 hari terakhir (${formatDateID(summary.startDate)} – ${formatDateID(summary.endDate)})`,
      summary,
    };
  }
  if (/\bhari ini\b/.test(q)) {
    return {
      key: 'today',
      label: `hari ini (${formatDateID(ref)})`,
      summary: computeRangeKpiSummary(state, ref, ref),
    };
  }
  if (/\bkemarin\b/.test(q)) {
    const yesterday = addDaysIso(ref, -1);
    return {
      key: 'yesterday',
      label: `kemarin (${formatDateID(yesterday)})`,
      summary: computeRangeKpiSummary(state, yesterday, yesterday),
    };
  }
  if (mentionsPrevMonth) {
    const prev = getPreviousCalendarMonthRange(ref);
    return {
      key: 'previous_calendar_month',
      label: prev.label,
      summary: computeRangeKpiSummary(state, prev.startDate, prev.endDate),
    };
  }
  if (mentionsCurrentMonth) {
    const cur = getCalendarMtdRange(ref);
    return {
      key: 'calendar_mtd',
      label: cur.label,
      summary: computeRangeKpiSummary(state, cur.startDate, cur.endDate),
    };
  }
  if (/\btahun\s+(?:ini|berjalan)\b/.test(q)) {
    const yearStart = `${ref.slice(0, 4)}-01-01`;
    return {
      key: 'calendar_ytd',
      label: `tahun ini (${formatDateID(yearStart)} – ${formatDateID(ref)})`,
      summary: computeRangeKpiSummary(state, yearStart, ref),
      note: 'Dataset demo saat ini hanya memuat transaksi operasional yang tercatat dalam aplikasi, bukan histori 12 bulan penuh.',
    };
  }
  const monthMatch = q.match(
    /(?:selama|bulan|pada|di)\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\b/,
  );
  if (monthMatch?.[1]) {
    const targetMonth = ID_MONTHS[monthMatch[1]];
    if (targetMonth) {
      const range = getNamedCalendarMonthRange(ref, targetMonth);
      return {
        key: 'calendar_month',
        label: range.label,
        summary: computeRangeKpiSummary(state, range.startDate, range.endDate),
      };
    }
  }
  return null;
}

const SALES_RE =
  /terlaris|paling laris|\blaris\b|\blaku\b|\btop\b|kategori|lambat|\bslow\b|tidak bergerak|(?:belum|tidak|ga|gak|nggak)\s+(?:terjual|laku)|belum disentuh pembeli|tanpa\s+penjualan|(?:0|nol)\s+(?:terjual|penjualan)|pola|kontribusi penjualan|kontribusi jual|penjualan terbesar|produk terbesar|berkontribusi|paling sering dibeli|paling digemari|paling kencang|paling banyak menghasilkan uang|volume keluar|pergerakan(?:nya)?\s+(?:agak\s+)?seret|\bseret\b|\blesu\b|perlu dipromosikan|promosi|penjualan tinggi|dead stock|kurang laku|evaluasi produk|nomor (?:satu|dua|tiga)\s+paling/;
const PROFIT_RE =
  /margin|laba|untung|profit|\bcuan\b|hpp|cogs|harga pokok|biaya pokok|biaya modal|modal barang|rugi|menurun|turun|merosot|write-off|penghapusan stok|keuntungan|paling menguntungkan|profitabilitas|selisih (?:jual|harga jual)|efisiensi biaya modal/;
const EXPIRY_RE =
  /kedaluwarsa|expired|exp\b|fefo|karantina|basi|rusak|rotasi stok|masa simpan(?:nya)?\s+(?:hampir habis|tinggal|pendek|melewati)|lewat(?:i)? tanggal (?:pakai|kedaluwarsa|habis)|tanggal habis pakai|mepet (?:expired|tanggal)|rawan basi|dihapusbukukan|didiskon biar|wajib dipakai paling awal|pengeluaran batch|batch\s+kritis|urutan\s+batch|prioritas\s+keluar\s+batch|batch.*(?:pertama|terlebih dahulu|dahulu|urut|prioritas|keluar\s+dulu)|bagaimana.*batch|aturan.*batch|pemilihan batch|analisis batch|cek batch/;
const SUPPLIER_RE =
  /supplier|pemasok|rekanan|distributor|vendor|lead\s*time|waktu tunggu|pengadaan(?!\s+ulang)|purchase order|draf po|draft po|status po|riwayat pengadaan|riwayat pembelian|penerimaan po|pengiriman po|anggaran.*(?:pengadaan|pembelian|po|restock)|biaya pengadaan|estimasi biaya|prioritas pembelian|\bpo\b/;
const INVENTORY_RE =
  /restock|(?:di)?pesan ulang|order ulang|pengadaan ulang|ditambah stok|tambah stok|kondisi stok|status stok|kondisi persediaan|kesehatan stok|persediaan saat ini|persediaan(?:nya)?\s+(?:sudah |udah )?di bawah|jumlah stok|stok kosong|stok habis|sisa stok|sisa persediaan|nyaris ludes|ludes|tinggal (?:dikit|sedikit)|dikit banget|rawan kosong|rawan habis|hampir kosong|mau kosong|stok(?:nya)?\s+(?:paling |mau |hampir )?(?:rendah|kritis|terendah|sedikit|habis|mengkhawatirkan)|paling sedikit|nilai persediaan|total persediaan|nilai stok|aset stok|aset persediaan|modal.*(?:mengendap|nyangkut).*stok|batas (?:aman|minimum)|ambang aman|level aman|di bawah minimum|stockout|kehabisan stok|hampir habis|mau habis|menipis|habis(?!\s+pakai)|reorder|rop|overstock|stok berlebih|stok berlebihan|kelebihan stok|melebihi kebutuhan|persediaan.*berlebihan|stok(?:nya)?\s+banyak|menumpuk|numpuk|perputaran|beli lagi|kulak(?:an)?|total keseluruhan unit|unit barang siap jual|dead stock/;
const RECOMMENDATIONS_RE =
  /rekomendasi|saran|masukan terbaik|langkah konkret|langkah pertama|\bprioritas\b(?!\s+(?:fefo|keluar|pembelian|batch))|harus dilakukan|tindakan|panduan aksi|aksi cepat|optimasi|strategi|masalah operasional|kendala operasional|risiko operasional|masalah utama|masalah terbesar|fokus utama|fokus evaluasi|area perbaikan|opsi perbaikan|evaluasi operasional|evaluasi kondisi|benahi|dibenahi|perlu diperbaiki|perlu dievaluasi|prioritas terbaik|lebih optimal/;
const BUSINESS_RE =
  /omzet|penjualan|performa(?:\s+usaha|\s+bisnis|\s+toko)?|usaha\s+(?:kita\s+)?(?:lagi\s+)?(?:ramai|sepi)|ramai atau sepi|seberapa ramai|seberapa bagus performa|hasil jualan|arus penjualan|ringkasan|tren|bulan\s+(?:ini|berjalan|lalu|kemarin|sebelumnya)|sebulan\s+terakhir|30\s*hari|14\s*hari|7\s*hari|minggu ini|tahun\s+(?:ini|berjalan)|kuartal berjalan|selama\s+(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)|pendapatan|revenue|\btransaksi(?:nya)?\b|\bnota\b|uang yang berputar|rekap pemasukan|per transaksi|rata-rata.*(?:transaksi|belanja|pesanan)|\baov\b|nilai belanja|kondisi bisnis|kondisi saat ini|gimana kondisi|keseluruhan|pembayaran|cara bayar|metode bayar|\bqris\b|\btransfer\b|\btunai\b|\bcash\b|\bnontunai\b|\bbayar\b|performa keuangan|hari puncak/;

interface GreetingMatch {
  readonly isPureGreeting: boolean;
  readonly kind: 'morning' | 'noon' | 'afternoon' | 'evening' | 'howareyou' | 'thanks' | 'farewell' | 'hello';
  readonly prefix: string;
  readonly fullReply: string;
}

const GREETING_PATTERNS: readonly {
  readonly kind: GreetingMatch['kind'];
  readonly re: RegExp;
  readonly prefix: string;
  readonly fullReply: string;
}[] = [
  {
    kind: 'thanks',
    re: /\b(?:terima\s*kasih+|makasi+h?|trims|thanks?|thank\s*you|tq|ty)\b/gi,
    prefix: 'Sama-sama!',
    fullReply: 'Sama-sama! Jika ada yang ingin diperiksa, silakan tanyakan.',
  },
  {
    kind: 'farewell',
    re: /\b(?:dada+h?|bye+|good\s*bye|sampai\s+jumpa)\b/gi,
    prefix: 'Sampai jumpa!',
    fullReply: 'Sampai jumpa! Kapan saja butuh analisis bisnis LAJUSTOK, silakan kembali.',
  },
  {
    kind: 'howareyou',
    re: /\b(?:apa\s+kabar|(?:gimana|gmna|gmn)\s+kabar(?:nya)?|kabar(?:nya)?\s+(?:gimana|baik))\b/gi,
    prefix: 'Kabar baik!',
    fullReply: 'Kabar baik! Saya siap membantu menganalisis penjualan, persediaan, dan laporan bisnis LAJUSTOK. Ada yang ingin diperiksa?',
  },
  {
    kind: 'morning',
    re: /\b(?:selamat|slmt|met)\s+pagi+\b|\bpagi+\b/gi,
    prefix: 'Selamat pagi!',
    fullReply: 'Selamat pagi! Ada yang ingin Anda analisis hari ini?',
  },
  {
    kind: 'noon',
    re: /\b(?:selamat|slmt|met)\s+siang+\b|\bsiang+\b/gi,
    prefix: 'Selamat siang!',
    fullReply: 'Selamat siang! Ada yang ingin Anda analisis hari ini?',
  },
  {
    kind: 'afternoon',
    re: /\b(?:selamat|slmt|met)\s+sore+\b|\bsore+\b/gi,
    prefix: 'Selamat sore!',
    fullReply: 'Selamat sore! Ada yang ingin Anda analisis hari ini?',
  },
  {
    kind: 'evening',
    re: /\b(?:selamat|slmt|met)\s+malam+\b|\bmalam+\b/gi,
    prefix: 'Selamat malam!',
    fullReply: 'Selamat malam! Ada yang ingin Anda analisis hari ini?',
  },
  {
    kind: 'hello',
    re: /\b(?:hai+|halo+|hallo+|helo+|hello+|hi+|hey+|assalamu'?alaikum|permisi)\b/gi,
    prefix: 'Halo!',
    fullReply: GENERIC_GREETING_MESSAGE,
  },
];

export function detectGreeting(rawQuery: string): GreetingMatch | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return null;
  }

  let matched: (typeof GREETING_PATTERNS)[number] | null = null;
  let remainder = q;

  for (const entry of GREETING_PATTERNS) {
    entry.re.lastIndex = 0;
    if (entry.re.test(q)) {
      if (!matched) {
        matched = entry;
      }
      entry.re.lastIndex = 0;
      remainder = remainder.replace(entry.re, ' ');
    }
  }

  if (!matched) {
    return null;
  }

  const cleanedRemainder = remainder
    .replace(/[!?,.;:()[\]{}"'~`*_]+/g, ' ')
    .replace(/\b(?:ya+|dong|deh|nih|sih|lah|min|kak|bro|sis|gan|semua|ai|bot|copilot|asisten|assistant|lajustok|juga|sekali|banyak)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Jika sisa kalimat kosong, maka pesan adalah sapaan/ucapan murni tanpa pertanyaan bisnis.
  return {
    isPureGreeting: cleanedRemainder.length === 0,
    kind: matched.kind,
    prefix: matched.prefix,
    fullReply: matched.fullReply,
  };
}

const VALID_BUSINESS_INTENTS = new Set<BiIntent>([
  'business',
  'inventory',
  'supplier',
  'expiry',
  'sales',
  'profit',
  'recommendations',
]);

const FOLLOW_UP_ONLY_RE =
  /^(?:kalau|kalo|gimana|bagaimana|dan|terus|trus|nah)?\s*(?:yang\s+)?(?:minggu|bulan|hari|periode|tahun)\s+(?:ini|lalu|kemarin|sebelumnya|berjalan)(?:\s+saja)?\??$|^(?:kalau|kalo)\s+(?:7|14|30)\s*hari(?:\s+terakhir)?\??$|^(?:berapa\s+)?selisih(?:nya)?\??$|^(?:kenapa|mengapa)\s+(?:produk|barang|item)\s+(?:itu|tersebut)\s+(?:bermasalah|rendah|turun)\??$|^(?:produk|barang|item)\s+apa\s+(?:yang\s+)?terkait\??$|^(?:perbandingan(?:nya)?|bandingkan|detail(?:nya)?|lanjut(?:kan)?)\??$/i;

const EXPLICIT_BUSINESS_METRIC_RE =
  /\b(?:omzet|pendapatan|revenue|transaksi|pembayaran|cara bayar|metode bayar|qris|transfer|tunai|aov)\b/;

const MULTI_CONJUNCTION_RE =
  /\b(?:dan|serta|sekaligus|beserta|bersama|bandingkan|tapi|dengan|hubungan)\b|\+/;

function intentToDomain(intents: readonly BiIntent[], q = ''): BiDomain {
  const nonTimeIntents =
    intents.length > 1 && intents.includes('business') && !EXPLICIT_BUSINESS_METRIC_RE.test(q)
      ? intents.filter((i) => i !== 'business')
      : intents;
  if (nonTimeIntents.length > 1 && !MULTI_CONJUNCTION_RE.test(q)) {
    // Pertanyaan satu fokus (tanpa konjungsi multi-domain) diarahkan ke domain utamanya
    if (
      nonTimeIntents.includes('expiry') &&
      nonTimeIntents.includes('inventory') &&
      /masa simpan|kedaluwarsa|tanggal habis pakai/.test(q)
    ) {
      return 'expiry';
    }
    if (
      nonTimeIntents.includes('profit') &&
      nonTimeIntents.includes('sales') &&
      /(?:biaya pokok|harga pokok|hpp|cogs|profitabilitas)/.test(q) &&
      !/terlaris|paling laku/.test(q)
    ) {
      return 'profit';
    }
    if (
      nonTimeIntents.includes('supplier') &&
      /^(?:distributor|supplier|pemasok|vendor|rekanan)\s+(?:apa|mana)\b/.test(q)
    ) {
      return 'supplier';
    }
    if (
      nonTimeIntents.includes('recommendations') &&
      /^(?:strategi|saran|beri\s+saran|berikan\s+saran|rekomendasi|kasih\s+saran)\b/.test(q)
    ) {
      return 'recommendations';
    }
  }
  if (nonTimeIntents.length > 1) return 'multi';
  const first = nonTimeIntents[0];
  if (first === 'greeting') return 'greeting';
  if (first === 'sales') return 'sales';
  if (first === 'profit') return 'profit';
  if (first === 'inventory') return 'inventory';
  if (first === 'expiry') return 'expiry';
  if (first === 'supplier') return 'supplier';
  if (first === 'recommendations') return 'recommendations';
  if (first === 'business') return 'business';
  return 'unknown';
}

/**
 * Pipeline klasifikasi intent terstruktur:
 * 1. Normalisasi input (termasuk singkatan & typo umum Bahasa Indonesia).
 * 2. Deteksi sapaan murni (lokal, tanpa Gemini).
 * 3. Deteksi input kosong / angka / simbol tanpa makna -> `ambiguous`.
 * 4. Deteksi prompt injection / pertanyaan jelas di luar domain -> `out_of_scope` (tanpa Gemini).
 * 5. Deteksi pertanyaan bisnis valid namun data tidak tersedia (laba bersih, prediksi, dll.) -> `insufficient` (tanpa Gemini).
 * 6. Deteksi domain & multi-intent + dukungan pertanyaan lanjutan berbasis `previousIntent`.
 * 7. Input tak dikenal (mis. "bigmo nih", teks acak) -> `ambiguous` (tidak pernah diteruskan ke Gemini).
 */
export function classifyBiQuery(
  rawQuery: string,
  previousIntent?: BiIntent,
): BiQueryClassification {
  const greeting = detectGreeting(rawQuery);
  const q = normalizeQueryText(rawQuery);

  if (greeting?.isPureGreeting) {
    return {
      normalizedQuery: q,
      status: 'greeting',
      domain: 'greeting',
      intents: ['greeting'],
      primaryIntent: 'greeting',
      shouldCallGemini: false,
      isNetProfitQuery: false,
      isPredictionQuery: false,
    };
  }

  const hasAlphanumeric = /[a-z0-9]/i.test(q);
  const hasLetters = /[a-z]/i.test(q);
  if (!q || !hasAlphanumeric || !hasLetters) {
    return {
      normalizedQuery: q,
      status: 'ambiguous',
      domain: 'unknown',
      intents: ['insufficient'],
      primaryIntent: 'insufficient',
      shouldCallGemini: false,
      isNetProfitQuery: false,
      isPredictionQuery: false,
    };
  }

  if (isOutOfScopeQuery(q)) {
    return {
      normalizedQuery: q,
      status: 'out_of_scope',
      domain: 'out_of_scope',
      intents: ['insufficient'],
      primaryIntent: 'insufficient',
      shouldCallGemini: false,
      isNetProfitQuery: false,
      isPredictionQuery: false,
    };
  }

  const isNetProfit = NET_PROFIT_RE.test(q);
  const isPrediction = PREDICTION_RE.test(q);
  if (isInsufficientQuery(q)) {
    return {
      normalizedQuery: q,
      status: 'insufficient',
      domain: isNetProfit ? 'profit' : isPrediction ? 'business' : 'unknown',
      intents: ['insufficient'],
      primaryIntent: 'insufficient',
      shouldCallGemini: false,
      isNetProfitQuery: isNetProfit,
      isPredictionQuery: isPrediction,
    };
  }

  const intents: BiIntent[] = [];
  if (EXPIRY_RE.test(q)) intents.push('expiry');
  const hasSupplier = SUPPLIER_RE.test(q);
  const hasInventory =
    INVENTORY_RE.test(q) ||
    (/\bstok\b/.test(q) && /bandingkan|omzet|pendapatan|terlaris/.test(q) && !/rotasi stok|dead stock/.test(q));
  const asksWhichItemToReorder =
    /(?:barang|produk|sku)\s+(?:apa|mana)/.test(q) &&
    /(?:restock|(?:di)?pesan ulang|order ulang|habis|menipis|kritis|batas (?:aman|minimum))/.test(q);
  if (hasSupplier && !asksWhichItemToReorder) intents.push('supplier');
  if (SALES_RE.test(q)) intents.push('sales');
  if (PROFIT_RE.test(q)) intents.push('profit');
  if (hasInventory) intents.push('inventory');
  if (hasSupplier && asksWhichItemToReorder) intents.push('supplier');
  if (RECOMMENDATIONS_RE.test(q)) intents.push('recommendations');
  if (BUSINESS_RE.test(q)) intents.push('business');

  if (intents.length > 0) {
    const orderedIntents: BiIntent[] =
      intents.length > 1 &&
      intents.includes('recommendations') &&
      /(?:^|\b(?:berikan|kasih|minta|susun|buatkan|tampilkan|lihat|apa)\s+)(?:saran|rekomendasi|tindakan)\b/.test(q)
        ? ['recommendations', ...intents.filter((i) => i !== 'recommendations')]
        : intents;
    return {
      normalizedQuery: q,
      status: 'valid',
      domain: intentToDomain(orderedIntents, q),
      intents: orderedIntents,
      primaryIntent: orderedIntents[0] ?? 'business',
      shouldCallGemini: true,
      isNetProfitQuery: false,
      isPredictionQuery: false,
    };
  }

  // Dukungan pertanyaan lanjutan singkat bila ada konteks percakapan valid sebelumnya
  if (previousIntent && VALID_BUSINESS_INTENTS.has(previousIntent) && FOLLOW_UP_ONLY_RE.test(q)) {
    return {
      normalizedQuery: q,
      status: 'valid',
      domain: intentToDomain([previousIntent], q),
      intents: [previousIntent],
      primaryIntent: previousIntent,
      shouldCallGemini: true,
      isNetProfitQuery: false,
      isPredictionQuery: false,
    };
  }

  // Input tidak bermakna / tidak dikenali (mis. "bigmo nih", "asdfgh", "cek")
  return {
    normalizedQuery: q,
    status: 'ambiguous',
    domain: 'unknown',
    intents: ['insufficient'],
    primaryIntent: 'insufficient',
    shouldCallGemini: false,
    isNetProfitQuery: false,
    isPredictionQuery: false,
  };
}

export function detectBiIntents(rawQuery: string, previousIntent?: BiIntent): readonly BiIntent[] {
  return classifyBiQuery(rawQuery, previousIntent).intents;
}

export function classifyBiIntent(rawQuery: string, previousIntent?: BiIntent): BiIntent {
  return classifyBiQuery(rawQuery, previousIntent).primaryIntent;
}

function fmtPct(val: number): string {
  return `${val.toFixed(1).replace('.', ',')}%`;
}

function fmtSignedPct(val: number | null): string {
  if (val === null) return 'Data pembanding 0';
  const sign = val > 0 ? '+' : '';
  return `${sign}${fmtPct(val)}`;
}

export type BiRankingMetric = 'revenue' | 'qty' | 'grossProfit';

/**
 * Menentukan dasar pengurutan produk secara eksplisit agar kuantitas,
 * omzet bersih, dan kontributor laba kotor tidak pernah tertukar.
 * Default untuk pertanyaan umum "produk paling laris" adalah omzet bersih (`revenue`).
 */
export function detectRankingMetric(rawQuery: string): BiRankingMetric {
  const q = normalizeQueryText(rawQuery);
  if (
    /(?:kontribusi|kontributor)\s+(?:laba|profit|untung)|(?:laba|profit|untung)(?:\s+kotor)?\s+(?:terbesar|tertinggi|terbanyak|paling\s+(?:besar|tinggi))|paling\s+menguntungkan/.test(
      q,
    ) &&
    !/terendah|kecil|tipis/.test(q)
  ) {
    return 'grossProfit';
  }
  const mentionsRevenue = /omzet|pendapatan|rupiah|nilai\s+penjualan|nominal/.test(q);
  const mentionsQty =
    /\b(?:jumlah|kuantitas|qty|volume|pcs|unit|botol|pack|dus)\b|(?:paling\s+banyak|terbanyak)\s+(?:terjual|laku|dibeli)/.test(
      q,
    );
  if (mentionsQty && !mentionsRevenue) {
    return 'qty';
  }
  return 'revenue';
}

export const INTERNAL_FIELD_LABELS: Readonly<Record<string, string>> = {
  expiringSoonTop: 'produk mendekati kedaluwarsa',
  expiringSoon: 'produk mendekati kedaluwarsa',
  atRiskValue: 'nilai modal yang berisiko',
  prevRevenue: 'omzet periode sebelumnya',
  prevGrossProfit: 'laba kotor periode sebelumnya',
  prevTransactionCount: 'jumlah transaksi periode sebelumnya',
  totalInventoryValue: 'nilai persediaan layak jual',
  lowStockTop: 'daftar produk stok menipis',
  lowStockCount: 'jumlah SKU stok menipis',
  overstockCount: 'jumlah SKU stok berlebih',
  hppRatioPct: 'rasio HPP',
  grossProfitMarginPct: 'margin laba kotor',
  revenueDeltaPct: 'perubahan omzet',
  profitDeltaPct: 'perubahan laba kotor',
  totalExpiredLossRisk: 'risiko kerugian batch kedaluwarsa',
  totalExpiringSoonRisk: 'risiko kerugian batch mendekati kedaluwarsa',
  totalCogsInPeriod: 'total HPP periode',
  totalWriteOffLossInPeriod: 'kerugian write-off periode',
  topProductsByRevenue: 'produk terlaris berdasarkan omzet bersih',
  topProductsByQty: 'produk terlaris berdasarkan jumlah terjual',
  topProductsByGrossProfit: 'kontributor laba kotor terbesar',
  topProducts: 'produk terlaris',
  slowProducts: 'produk tanpa pergerakan',
  paymentMix: 'komposisi metode pembayaran',
  avgOrderValue: 'rata-rata nilai transaksi',
  transactionCount: 'jumlah transaksi',
  availableStock: 'stok tersedia',
  reorderPoint: 'batas stok minimum',
  targetStock: 'target stok',
  estimatedRestockQty: 'estimasi jumlah restock',
  estimatedRestockCost: 'estimasi biaya PO',
  netRevenue: 'omzet bersih',
  qtySold: 'jumlah terjual',
  grossProfit: 'laba kotor',
  marginPct: 'margin laba kotor',
  peakDay: 'hari penjualan tertinggi',
  referenceDateLabel: 'tanggal referensi',
  referenceDate: 'tanggal referensi',
  periodRangeLabel: 'rentang periode',
  prevPeriodRangeLabel: 'rentang periode sebelumnya',
  periodStartDate: 'tanggal awal periode',
  periodEndDate: 'tanggal akhir periode',
  prevPeriodStartDate: 'tanggal awal periode sebelumnya',
  prevPeriodEndDate: 'tanggal akhir periode sebelumnya',
  periodDays: 'periode analisis',
  requestedPeriod: 'periode yang diminta',
  comparisonPeriod: 'periode pembanding',
  temporalIntent: 'jenis periode',
  requestedRankingMetric: 'metrik pengurutan',
  defaultRankingMetric: 'metrik pengurutan default',
};

const INTERNAL_FIELD_KEYS_SORTED = Object.keys(INTERNAL_FIELD_LABELS).sort(
  (a, b) => b.length - a.length,
);

/**
 * Menghapus echo key JSON debug dalam tanda kurung & memetakan sisa nama field internal
 * ke label bisnis Bahasa Indonesia tanpa merusak angka atau kalimat.
 */
export function normalizeUserFacingText(text: string): string {
  const keysAlt = INTERNAL_FIELD_KEYS_SORTED.join('|');
  const parenRe = new RegExp(
    `\\s*\\(\\s*(?:${keysAlt})(?:\\s*(?:,|/|&|dan|atau)\\s*(?:${keysAlt}))*\\s*\\)`,
    'g',
  );
  let out = text.replace(parenRe, '');
  const tokenRe = new RegExp(`(?<![A-Za-z0-9_-])(${keysAlt})(?![A-Za-z0-9_-])`, 'g');
  out = out.replace(tokenRe, (match) => INTERNAL_FIELD_LABELS[match] ?? match);
  return out
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function findLeakedInternalFields(text: string): readonly string[] {
  const keysAlt = INTERNAL_FIELD_KEYS_SORTED.join('|');
  const tokenRe = new RegExp(`(?<![A-Za-z0-9_-])(${keysAlt})(?![A-Za-z0-9_-])`, 'g');
  const found = new Set<string>();
  for (const m of text.matchAll(tokenRe)) {
    if (m[1]) found.add(m[1]);
  }
  return Array.from(found);
}

const ID_MONTHS: Readonly<Record<string, number>> = {
  januari: 1, jan: 1,
  februari: 2, feb: 2,
  maret: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  agustus: 8, agu: 8, agt: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10,
  november: 11, nov: 11,
  desember: 12, des: 12,
};

function toIsoParts(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function collectVerifiedIsoDates(
  snapshot: BiContextSnapshot,
  extraAllowedIsoDates: readonly string[] = [],
): Set<string> {
  const dates = new Set<string>([
    snapshot.referenceDate,
    snapshot.business.startDate,
    snapshot.business.endDate,
    snapshot.business.prevStartDate,
    snapshot.business.prevEndDate,
    addDaysIso(snapshot.referenceDate, -1),
  ]);
  if (snapshot.business.peakDay?.date) {
    dates.add(snapshot.business.peakDay.date);
  }
  for (const b of [...snapshot.expiry.expiredBatches, ...snapshot.expiry.expiringSoonBatches]) {
    dates.add(b.expiryDate);
  }
  for (const d of extraAllowedIsoDates) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) dates.add(d);
  }
  return dates;
}

/**
 * Memverifikasi seluruh tanggal eksplisit pada jawaban Gemini terhadap sumber waktu
 * aplikasi (`snapshot` & `requestedPeriod`) agar model tidak mengarang tanggal seperti "26 Des 2026".
 */
export function findUnverifiedDates(
  text: string,
  snapshot: BiContextSnapshot,
  extraAllowedIsoDates: readonly string[] = [],
): readonly string[] {
  const allowed = collectVerifiedIsoDates(snapshot, extraAllowedIsoDates);
  const unverified: string[] = [];

  // 1) ISO YYYY-MM-DD
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const iso = toIsoParts(Number(m[1]), Number(m[2]), Number(m[3]));
    if (iso && !allowed.has(iso)) unverified.push(m[0]);
  }
  // 2) DD/MM/YYYY atau DD-MM-YYYY
  for (const m of text.matchAll(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/g)) {
    const iso = toIsoParts(Number(m[3]), Number(m[2]), Number(m[1]));
    if (iso && !allowed.has(iso)) unverified.push(m[0]);
  }
  // 3) Tanggal Indonesia: "26 Desember 2026" atau "23 Des 2026"
  const monthAlt = Object.keys(ID_MONTHS).sort((a, b) => b.length - a.length).join('|');
  const idDateRe = new RegExp(`\\b(\\d{1,2})\\s+(${monthAlt})\\.?\\s+(\\d{4})\\b`, 'gi');
  for (const m of text.matchAll(idDateRe)) {
    const month = ID_MONTHS[(m[2] ?? '').toLowerCase()];
    if (!month) continue;
    const iso = toIsoParts(Number(m[3]), month, Number(m[1]));
    if (iso && !allowed.has(iso)) unverified.push(m[0]);
  }
  return unverified;
}

/**
 * Membangun payload ringkas & aman untuk server-side AI proxy.
 * Tidak mengirim PII pelanggan atau dump database mentah.
 */
export function buildStructuredPromptContext(
  snapshot: BiContextSnapshot,
  query: string,
  options: Pick<BiQueryOptions, 'canViewFinancials' | 'canViewCogs'>,
) {
  const totalTx = snapshot.business.transactionCount;
  const rev = snapshot.business.revenue;
  const cogs = snapshot.profit.totalCogsInPeriod;
  const hppRatioPct = rev > 0 ? Number(((cogs / rev) * 100).toFixed(2)) : null;
  const grossProfitMarginPct = rev > 0 ? Number((((rev - cogs) / rev) * 100).toFixed(2)) : null;
  const requestedRankingMetric = detectRankingMetric(query);

  const mapProduct = (p: BiContextSnapshot['sales']['topProducts'][number]) => ({
    sku: p.sku,
    name: p.name,
    qtySold: p.qtySold,
    baseUnit: p.baseUnit,
    availableStock: p.availableStock,
    ...(options.canViewFinancials ? { netRevenue: p.netRevenue } : {}),
    ...(options.canViewCogs
      ? {
          grossProfit: p.grossProfit,
          ...(p.marginPct !== null ? { marginPct: Number(p.marginPct.toFixed(2)) } : {}),
        }
      : {}),
  });

  return {
    query,
    timezone: 'Asia/Jakarta',
    referenceDate: snapshot.referenceDate,
    referenceDateLabel: formatDateID(snapshot.referenceDate),
    periodDays: snapshot.periodDays,
    periodStartDate: snapshot.business.startDate,
    periodEndDate: snapshot.business.endDate,
    periodRangeLabel: `${formatDateID(snapshot.business.startDate)} – ${formatDateID(snapshot.business.endDate)}`,
    prevPeriodStartDate: snapshot.business.prevStartDate,
    prevPeriodEndDate: snapshot.business.prevEndDate,
    prevPeriodRangeLabel: `${formatDateID(snapshot.business.prevStartDate)} – ${formatDateID(snapshot.business.prevEndDate)}`,
    defaultRankingMetric: 'revenue',
    requestedRankingMetric,
    business: options.canViewFinancials
      ? {
          revenue: snapshot.business.revenue,
          transactionCount: snapshot.business.transactionCount,
          avgOrderValue: snapshot.business.avgOrderValue,
          ...(options.canViewCogs
            ? {
                grossProfit: snapshot.business.grossProfit,
                marginPct: Number(snapshot.business.marginPct.toFixed(2)),
                grossProfitMarginPct,
                hppRatioPct,
                prevGrossProfit: snapshot.business.prevGrossProfit,
              }
            : {}),
          prevRevenue: snapshot.business.prevRevenue,
          peakDay: snapshot.business.peakDay,
        }
      : { restricted: true },
    ...(options.canViewFinancials && snapshot.sales.paymentMix.length > 0
      ? {
          paymentMix: snapshot.sales.paymentMix.map((pm) => ({
            method: pm.method,
            count: pm.count,
            pct: totalTx > 0 ? Number(((pm.count / totalTx) * 100).toFixed(1)) : 0,
          })),
        }
      : {}),
    ...(options.canViewCogs
      ? { totalInventoryValue: snapshot.inventory.totalInventoryValue }
      : {}),
    lowStockCount: snapshot.inventory.lowStockItems.length,
    lowStockTop: snapshot.inventory.lowStockItems.slice(0, 5).map((i) => ({
      sku: i.sku,
      name: i.name,
      available: i.availableStock,
      baseUnit: i.baseUnit,
      rop: i.reorderPoint,
      suggestedRestockQty: i.estimatedRestockQty,
      ...(options.canViewCogs ? { estimatedRestockCost: i.estimatedRestockCost } : {}),
    })),
    prioritySuppliers: snapshot.suppliers.priorityRestockSuppliers.slice(0, 5).map((s) => ({
      name: s.name,
      lowStockSkuCount: s.lowStockSkuCount,
      leadTimeDays: s.leadTimeDays,
      purchaseOrderCount: s.purchaseOrderCount,
      ...(options.canViewCogs ? { suggestedPoCost: s.suggestedPoCost } : {}),
    })),
    ...(options.canViewCogs
      ? { totalRestockEstimate: snapshot.inventory.totalRestockEstimate }
      : {}),
    overstockCount: snapshot.inventory.overstockItems.length,
    slowProducts: snapshot.sales.slowProducts.slice(0, 5).map((p) => ({
      sku: p.sku,
      name: p.name,
      qtySold: p.qtySold,
      availableStock: p.availableStock,
      baseUnit: p.baseUnit,
    })),
    expiredCount: snapshot.expiry.expiredBatches.length,
    expiringSoonTop: snapshot.expiry.expiringSoonBatches.slice(0, 5).map((b) => ({
      batchCode: b.batchCode,
      sku: b.sku,
      name: b.productName,
      qty: b.remainingBaseQty,
      baseUnit: b.baseUnit,
      daysLeft: b.daysLeft,
      expiryDate: b.expiryDate,
      ...(options.canViewCogs ? { atRiskValue: b.atRiskValue } : {}),
    })),
    topProductsByRevenue: snapshot.sales.topProductsByRevenue.slice(0, 5).map(mapProduct),
    topProductsByQty: snapshot.sales.topProductsByQty.slice(0, 5).map(mapProduct),
    ...(options.canViewCogs
      ? {
          topProductsByGrossProfit: snapshot.sales.topProductsByGrossProfit.slice(0, 5).map(mapProduct),
        }
      : {}),
    ...(options.canViewCogs
      ? {
          totalCogsInPeriod: snapshot.profit.totalCogsInPeriod,
          totalWriteOffLossInPeriod: snapshot.profit.totalWriteOffLossInPeriod,
        }
      : {}),
  };
}

/**
 * Mengumpulkan seluruh angka sah dari snapshot agar jawaban Gemini dapat diverifikasi
 * (menolak angka keuangan besar yang tidak didukung oleh context).
 */
export function collectVerifiedNumbers(
  snapshot: BiContextSnapshot,
  options: Pick<BiQueryOptions, 'canViewFinancials' | 'canViewCogs'> = {
    canViewFinancials: true,
    canViewCogs: true,
  },
): Set<number> {
  const nums = new Set<number>([0, 1, 7, 14, 20, 30, 100]);
  const add = (n: number | null | undefined) => {
    if (typeof n === 'number' && Number.isFinite(n)) {
      nums.add(Math.abs(Math.round(n)));
      nums.add(Math.abs(Math.round(n * 10) / 10));
      nums.add(Math.abs(Math.round(n * 100) / 100));
    }
  };

  add(snapshot.periodDays);
  if (options.canViewFinancials) {
    add(snapshot.business.revenue);
    add(snapshot.business.transactionCount);
    if (snapshot.business.transactionCount > 0) {
      let cashCount = 0;
      for (const pm of snapshot.sales.paymentMix) {
        add(pm.count);
        add((pm.count / snapshot.business.transactionCount) * 100);
        if (pm.method.toLowerCase() === 'tunai') {
          cashCount += pm.count;
        }
      }
      const cashPct = (cashCount / snapshot.business.transactionCount) * 100;
      add(cashPct);
      add(100 - cashPct);
    }
    add(snapshot.business.prevRevenue);
    add(snapshot.business.prevTransactionCount);
    add(snapshot.business.avgOrderValue);
    add(snapshot.business.peakDay?.revenue);
  }
  if (options.canViewCogs) {
    add(snapshot.business.grossProfit);
    add(snapshot.business.marginPct);
    add(snapshot.business.prevGrossProfit);
    if (snapshot.business.revenue > 0) {
      const hppRatioPct = (snapshot.profit.totalCogsInPeriod / snapshot.business.revenue) * 100;
      const grossProfitMarginPct =
        ((snapshot.business.revenue - snapshot.profit.totalCogsInPeriod) /
          snapshot.business.revenue) *
        100;
      add(hppRatioPct);
      add(grossProfitMarginPct);
    }
    add(snapshot.inventory.totalInventoryValue);
    add(snapshot.inventory.totalRestockEstimate);
    add(snapshot.expiry.totalExpiredLossRisk);
    add(snapshot.expiry.totalExpiringSoonRisk);
    add(snapshot.expiry.totalExpiredLossRisk + snapshot.expiry.totalExpiringSoonRisk);
    add(snapshot.profit.totalCogsInPeriod);
    add(snapshot.profit.totalWriteOffLossInPeriod);
    add(snapshot.profit.avgMarginPct);
  }
  add(snapshot.inventory.totalActiveSku);
  add(snapshot.inventory.totalAvailableUnits);
  add(snapshot.inventory.lowStockItems.length);
  add(snapshot.inventory.overstockItems.length);
  for (const i of snapshot.inventory.lowStockItems) {
    add(i.availableStock);
    add(i.reorderPoint);
    add(i.targetStock);
    add(i.estimatedRestockQty);
    if (options.canViewCogs) {
      add(i.estimatedRestockCost);
    }
  }
  add(snapshot.suppliers.totalSuppliers);
  add(snapshot.suppliers.totalPurchaseOrders);
  for (const s of snapshot.suppliers.items) {
    add(s.lowStockSkuCount);
    add(s.leadTimeDays);
    add(s.purchaseOrderCount);
    if (options.canViewCogs) {
      add(s.suggestedPoCost);
    }
  }
  add(snapshot.expiry.expiredBatches.length);
  add(snapshot.expiry.expiringSoonBatches.length);
  for (const b of [...snapshot.expiry.expiredBatches, ...snapshot.expiry.expiringSoonBatches]) {
    add(b.remainingBaseQty);
    add(b.daysLeft);
    if (options.canViewCogs) {
      add(b.atRiskValue);
      add(b.unitCost);
    }
  }
  for (const p of [...snapshot.sales.topProducts, ...snapshot.profit.lowestMarginProducts]) {
    add(p.qtySold);
    if (options.canViewFinancials) {
      add(p.netRevenue);
    }
    if (options.canViewCogs) {
      add(p.cogs);
      add(p.grossProfit);
      add(p.marginPct);
    }
  }
  return nums;
}

const RESTRICTED_COGS_METRIC_RE =
  /nilai persediaan|estimasi po|est\.?\s*total\s*po|total est\.?\s*po|risiko hpp|\bhpp\b|\blaba\b|\bmargin\b|biaya modal|\bcogs\b|write-off/i;

function sanitizeResponseForRole(
  response: BiResponse,
  options: Pick<BiQueryOptions, 'canViewFinancials' | 'canViewCogs'>,
): BiResponse {
  if (options.canViewFinancials && options.canViewCogs) {
    return response;
  }
  const keepMetric = (m: BiMetricChip): boolean => {
    if (!options.canViewCogs && RESTRICTED_COGS_METRIC_RE.test(m.label)) {
      return false;
    }
    if (!options.canViewFinancials && /omzet|pendapatan|rata-rata|aov|transaksi/i.test(m.label)) {
      return false;
    }
    return true;
  };
  const metrics = response.metrics.filter(keepMetric);
  const supportingMetrics = response.supportingMetrics.filter(keepMetric);
  return {
    ...response,
    metrics,
    supportingMetrics,
  };
}

/**
 * Mengembalikan angka nominal Rupiah atau persentase dari jawaban Gemini yang tidak
 * ditemukan dalam data context terverifikasi (anti-halusinasi angka).
 */
export function findUnverifiedNumbers(
  text: string,
  snapshot: BiContextSnapshot,
  extraVerified: readonly number[] = [],
  options: Pick<BiQueryOptions, 'canViewFinancials' | 'canViewCogs'> = {
    canViewFinancials: true,
    canViewCogs: true,
  },
): readonly string[] {
  const verified = collectVerifiedNumbers(snapshot, options);
  for (const n of extraVerified) {
    if (typeof n === 'number' && Number.isFinite(n)) {
      verified.add(Math.abs(Math.round(n)));
      verified.add(Math.abs(Math.round(n * 10) / 10));
      verified.add(Math.abs(Math.round(n * 100) / 100));
    }
  }
  const unverified: string[] = [];

  // Cek seluruh nominal Rupiah (mis. Rp12.345.000 atau Rp999.000)
  const rpRegex = /Rp\s?([\d.]+)(?:,(\d+))?/gi;
  for (const match of text.matchAll(rpRegex)) {
    const rawInt = (match[1] ?? '').replaceAll('.', '');
    const num = Number(rawInt);
    if (!Number.isFinite(num)) continue;
    const ok = Array.from(verified).some((v) => Math.abs(v - num) <= 1);
    if (!ok) {
      unverified.push(match[0]);
    }
  }

  // Cek persentase (mis. 42,5% atau 88%)
  const pctRegex = /(\d+(?:[.,]\d+)?)\s*%/g;
  for (const match of text.matchAll(pctRegex)) {
    const num = Number((match[1] ?? '').replace(',', '.'));
    if (!Number.isFinite(num)) continue;
    const ok = Array.from(verified).some((v) => Math.abs(v - num) <= 0.2);
    if (!ok) {
      unverified.push(match[0]);
    }
  }

  return unverified;
}

function finalizeResponse(
  base: Omit<BiResponse, 'answer' | 'dataPeriod' | 'supportingMetrics' | 'recommendations'>,
  recommendations: readonly string[] = [],
  greetingPrefix?: string,
): BiResponse {
  const summary =
    greetingPrefix && base.intent !== 'greeting' && !base.summary.startsWith(greetingPrefix)
      ? `${greetingPrefix} ${base.summary}`
      : base.summary;
  return {
    ...base,
    summary,
    dataPeriod: base.periodLabel,
    supportingMetrics: base.metrics,
    answer: `${base.headline}\n${summary}`,
    recommendations,
  };
}

function buildLocalResponse(
  snapshot: BiContextSnapshot,
  query: string,
  options: Pick<BiQueryOptions, 'canViewFinancials' | 'canViewCogs' | 'previousIntent'>,
  fallbackReason?: string,
  state?: InventoryState,
): BiResponse {
  const greeting = detectGreeting(query);
  const greetingPrefix = greeting && !greeting.isPureGreeting ? greeting.prefix : undefined;
  const classification = classifyBiQuery(query, options.previousIntent);
  const detectedIntents = classification.intents;
  const intent = classification.primaryIntent;
  const qNormalized = classification.normalizedQuery;
  const temporal = state ? detectTemporalOverride(query, state, snapshot.periodDays) : null;
  const periodLabel = `${snapshot.periodDays} hari (${formatDateID(snapshot.business.startDate)} – ${formatDateID(snapshot.business.endDate)})`;
  const sourceLabel = `Data Aktual LAJUSTOK · ${snapshot.inventory.totalActiveSku} SKU aktif · read-only`;
  const engineLabel = 'Local Analytics (Rule-Based)';
  const base = {
    id: `bi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    query,
    intent,
    queryStatus: classification.status,
    domain: classification.domain,
    provider: 'local-analytics' as const,
    mode: 'rule-based' as const,
    engineMode: 'local-rules' as const,
    engineLabel,
    periodLabel,
    sourceLabel,
    generatedAt: new Date().toISOString(),
    ...(fallbackReason ? { fallbackReason } : {}),
  };

  if (intent === 'greeting' && greeting) {
    return finalizeResponse({
      ...base,
      headline: greeting.fullReply,
      summary: 'Saya dapat membantu mengecek omzet, laba kotor, stok menipis, batch kedaluwarsa, serta ringkasan operasional tanpa mengubah data.',
      periodLabel: 'Percakapan umum',
      sourceLabel: 'BI Copilot LAJUSTOK · respons lokal langsung',
      metrics: [],
      items: [],
      notes: [],
    });
  }

  // Multi-intent synthesis when query explicitly asks across multiple distinct domains
  // (e.g., omzet + produk terlaris + stok menipis).
  const isGenuineMultiIntent =
    detectedIntents.length >= 2 &&
    /\bdan\b|\+|\bserta\b/.test(qNormalized) &&
    !(detectedIntents.length === 2 && detectedIntents.includes('expiry') && detectedIntents.includes('profit') && /hampir|kedaluwarsa|basi|exp\b/.test(qNormalized) && /kerugian|risiko/.test(qNormalized)) &&
    !(detectedIntents.length === 2 && detectedIntents.includes('expiry') && detectedIntents.includes('sales') && /hampir|kedaluwarsa|basi|exp\b/.test(qNormalized) && /tidak\s+terjual|belum\s+terjual/.test(qNormalized)) &&
    !(detectedIntents.length === 2 && detectedIntents.includes('sales') && detectedIntents.includes('business')) &&
    !(detectedIntents.length === 2 && detectedIntents.includes('profit') && detectedIntents.includes('business')) &&
    !(detectedIntents.length === 2 && detectedIntents.includes('recommendations') && detectedIntents.includes('inventory'));

  if (isGenuineMultiIntent) {
    const sections: string[] = [];
    const metrics: BiMetricChip[] = [];
    const items: BiInsightItem[] = [];
    const notes: string[] = [];
    let restrictedSeen = false;

    const addMetricOnce = (chip: BiMetricChip) => {
      if (!metrics.some((m) => m.label === chip.label)) {
        metrics.push(chip);
      }
    };

    for (const partIntent of detectedIntents.slice(0, 3)) {
      if (partIntent === 'business') {
        if (!options.canViewFinancials) {
          restrictedSeen = true;
          sections.push('Ringkasan omzet dibatasi pada peran saat ini.');
        } else if (temporal) {
          const ts = temporal.summary;
          sections.push(
            `Omzet ${temporal.label}: ${formatRupiah(ts.totalRevenue)} (${formatInteger(ts.transactionCount)} transaksi).`,
          );
          addMetricOnce({ label: 'Omzet Periode', value: formatRupiah(ts.totalRevenue), tone: ts.transactionCount > 0 ? 'brand' : 'neutral' });
        } else if (!snapshot.hasTransactionsInPeriod) {
          sections.push(`Belum ada transaksi pada rentang ${snapshot.periodDays} hari (omzet Rp0).`);
          addMetricOnce({ label: `Omzet (${snapshot.periodDays} hr)`, value: 'Rp0', tone: 'neutral' });
        } else {
          const b = snapshot.business;
          sections.push(
            `Omzet ${snapshot.periodDays} hari: ${formatRupiah(b.revenue)} (${formatInteger(b.transactionCount)} transaksi).`,
          );
          addMetricOnce({ label: `Omzet (${snapshot.periodDays} hr)`, value: formatRupiah(b.revenue), tone: 'brand' });
        }
      } else if (partIntent === 'sales') {
        const rankMetric = detectRankingMetric(query);
        const rankedMulti =
          rankMetric === 'qty' ? snapshot.sales.topProductsByQty : snapshot.sales.topProductsByRevenue;
        const rankLabel = rankMetric === 'qty' ? 'berdasarkan jumlah terjual' : 'berdasarkan omzet bersih';
        const top = rankedMulti[0];
        const isMultiSlowQuery =
          /(?:belum|tidak|ga|gak|nggak)\s+(?:terjual|laku)|tanpa\s+penjualan|(?:0|nol)\s+(?:terjual|penjualan)|lambat|\bslow\b|tidak bergerak/.test(qNormalized);
        if (isMultiSlowQuery) {
          const slow = snapshot.sales.slowProducts;
          if (slow.length === 0) {
            sections.push(`Seluruh SKU aktif mencatat penjualan dalam ${snapshot.periodDays} hari.`);
          } else {
            sections.push(
              `Belum terjual (${formatInteger(slow.length)} SKU): ${slow.slice(0, 3).map((p) => p.name).join(', ')}.`,
            );
            for (const p of slow.slice(0, 3)) {
              items.push({
                title: `${p.sku} — ${p.name}`,
                detail: `0 ${p.baseUnit} terjual selama ${snapshot.periodDays} hari terakhir · stok tersedia ${formatInteger(p.availableStock)} ${p.baseUnit}.`,
                badge: '0 terjual',
                tone: 'warning',
              });
            }
          }
        } else if (!snapshot.hasTransactionsInPeriod || !top) {
          sections.push('Belum ada data produk terlaris pada periode aktif.');
        } else {
          sections.push(
            `Produk terlaris ${rankLabel}: ${top.name} (${formatInteger(top.qtySold)} ${top.baseUnit}${options.canViewFinancials ? `, ${formatRupiah(top.netRevenue)}` : ''}, stok ${formatInteger(top.availableStock)} ${top.baseUnit}).`,
          );
          items.push({
            title: `Terlaris (${rankMetric === 'qty' ? 'jumlah' : 'omzet'}): ${top.name}`,
            detail: `Terjual ${formatInteger(top.qtySold)} ${top.baseUnit}${options.canViewFinancials ? ` · omzet bersih ${formatRupiah(top.netRevenue)}` : ''} · stok tersedia ${formatInteger(top.availableStock)} ${top.baseUnit}.`,
            badge: options.canViewCogs && top.marginPct !== null ? `Margin ${fmtPct(top.marginPct)}` : `${formatInteger(top.qtySold)} ${top.baseUnit}`,
            tone: 'success',
          });
        }
      } else if (partIntent === 'inventory') {
        const low = snapshot.inventory.lowStockItems;
        const wantsInvValue = /nilai persediaan|total persediaan|nilai stok|aset stok|aset persediaan/.test(qNormalized);
        if (wantsInvValue) {
          if (!options.canViewCogs) {
            restrictedSeen = true;
            sections.push('Nilai nominal persediaan (HPP) dibatasi pada peran saat ini.');
          } else {
            const valLabel = formatRupiah(snapshot.inventory.totalInventoryValue);
            sections.push(
              `Nilai persediaan layak jual: ${valLabel} (${formatInteger(snapshot.inventory.totalActiveSku)} SKU aktif).`,
            );
            addMetricOnce({ label: 'Nilai Persediaan', value: valLabel, tone: 'brand' });
          }
        } else if (low.length > 0) {
          const skuList = low.slice(0, 3).map((i) => i.sku).join(', ');
          sections.push(
            `Stok menipis: ${formatInteger(low.length)} SKU (${skuList})${options.canViewCogs ? ` · estimasi PO ${formatRupiah(snapshot.inventory.totalRestockEstimate)}` : ''}.`,
          );
          if (!options.canViewCogs) {
            restrictedSeen = true;
          }
          addMetricOnce({ label: 'Stok Rendah', value: formatInteger(low.length), tone: 'danger' });
          for (const item of low.slice(0, 3)) {
            items.push({
              title: `${item.sku} — ${item.name}`,
              detail: `Tersedia ${formatInteger(item.availableStock)} ${item.baseUnit} (ROP ${formatInteger(item.reorderPoint)}).`,
              badge: 'Restock',
              tone: 'danger',
            });
          }
        } else {
          sections.push('Seluruh SKU aktif berada di atas batas reorder point.');
          addMetricOnce({ label: 'Stok Rendah', value: '0', tone: 'success' });
        }
      } else if (partIntent === 'profit') {
        if (!options.canViewCogs) {
          restrictedSeen = true;
          sections.push('Rincian laba kotor & HPP dibatasi pada peran saat ini.');
        } else {
          const b = snapshot.business;
          sections.push(
            `Laba kotor: ${formatRupiah(b.grossProfit)} (margin ${fmtPct(b.marginPct)}).`,
          );
          addMetricOnce({ label: 'Laba Kotor', value: formatRupiah(b.grossProfit), tone: b.grossProfit >= 0 ? 'success' : 'danger' });
        }
      } else if (partIntent === 'supplier') {
        const ps = snapshot.suppliers.priorityRestockSuppliers;
        if (ps.length > 0) {
          sections.push(
            `Prioritas supplier: ${ps[0]!.name} (${formatInteger(ps[0]!.lowStockSkuCount)} SKU menipis${options.canViewCogs ? `, est. PO ${formatRupiah(ps[0]!.suggestedPoCost)}` : ''}, lead time ${formatInteger(ps[0]!.leadTimeDays)} hari).`,
          );
          if (!options.canViewCogs) {
            restrictedSeen = true;
          }
          addMetricOnce({ label: 'Supplier PO', value: formatInteger(ps.length), tone: 'warning' });
        } else {
          sections.push(`Tidak ada supplier yang memerlukan PO mendesak saat ini (${formatInteger(snapshot.suppliers.totalSuppliers)} supplier terdaftar).`);
        }
      } else if (partIntent === 'expiry') {
        const exp = snapshot.expiry.expiredBatches.length;
        const soon = snapshot.expiry.expiringSoonBatches.length;
        sections.push(`${formatInteger(exp)} batch kedaluwarsa & ${formatInteger(soon)} batch ≤ 30 hari${/\bfefo\b/.test(qNormalized) ? ' (prioritas FEFO)' : ''}.`);
        addMetricOnce({ label: 'Kedaluwarsa', value: formatInteger(exp), tone: exp > 0 ? 'danger' : 'success' });
      } else if (partIntent === 'recommendations') {
        sections.push(
          `${formatInteger(snapshot.recommendations.length)} rekomendasi prioritas tersedia: ${snapshot.recommendations.slice(0, 3).map((r) => r.title).join('; ')}.`,
        );
        for (const r of snapshot.recommendations.slice(0, 3)) {
          items.push({
            title: r.title,
            detail: r.reason,
            badge: r.priority === 'HIGH' ? 'Tinggi' : r.priority === 'MEDIUM' ? 'Sedang' : 'Rendah',
            tone: r.priority === 'HIGH' ? 'danger' : r.priority === 'MEDIUM' ? 'warning' : 'neutral',
          });
        }
      }
    }

    if (restrictedSeen) {
      notes.push('Sebagian metrik finansial disembunyikan mengikuti izin peran aktif (RBAC simulasi).');
    }
    notes.push('Jawaban gabungan multi-topik diturunkan langsung dari data aktual LAJUSTOK.');

    return finalizeResponse(
      {
        ...base,
        headline: `Ringkasan multi-topik (${detectedIntents.slice(0, 3).length} metrik utama)`,
        summary: sections.join(' '),
        metrics: metrics.slice(0, 4),
        items: items.slice(0, 6),
        notes,
      },
      [],
      greetingPrefix,
    );
  }

  if ((intent === 'profit' && !options.canViewCogs) || (intent === 'business' && !options.canViewFinancials)) {
    return finalizeResponse({
      ...base,
      headline: 'Akses metrik finansial dibatasi pada peran saat ini',
      summary:
        'Peran yang sedang aktif tidak memiliki izin melihat rincian omzet/HPP/margin. Beralih ke peran Pemilik melalui Role Switcher untuk analisis finansial lengkap.',
      metrics: [
        { label: 'SKU Aktif', value: formatInteger(snapshot.inventory.totalActiveSku), tone: 'neutral' },
        { label: 'Stok Menipis', value: formatInteger(snapshot.inventory.lowStockItems.length), tone: snapshot.inventory.lowStockItems.length > 0 ? 'warning' : 'success' },
      ],
      items: [],
      notes: ['Copilot mengikuti matriks izin peran aktif (RBAC simulasi).'],
    });
  }

  if (intent === 'insufficient') {
    if (classification.status === 'out_of_scope') {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        periodLabel: 'Di luar cakupan',
        sourceLabel: 'BI Copilot LAJUSTOK · pembatasan cakupan',
        headline: 'Pertanyaan di luar cakupan BI Copilot LAJUSTOK',
        summary: OUT_OF_SCOPE_MESSAGE,
        metrics: [],
        items: SUGGESTED_BI_PROMPTS.slice(0, 3).map((p) => ({
          title: 'Contoh pertanyaan LAJUSTOK',
          detail: p,
          tone: 'neutral',
        })),
        notes: ['Pertanyaan di luar cakupan tidak diteruskan ke layanan AI eksternal.'],
      });
    }

    if (classification.status === 'ambiguous') {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        periodLabel: 'Perlu klarifikasi',
        sourceLabel: 'BI Copilot LAJUSTOK · klarifikasi input',
        headline: 'Pertanyaan belum cukup jelas untuk dianalisis',
        summary: AMBIGUOUS_MESSAGE,
        metrics: [],
        items: SUGGESTED_BI_PROMPTS.slice(0, 3).map((p) => ({
          title: 'Contoh pertanyaan yang dapat dijawab',
          detail: p,
          tone: 'neutral',
        })),
        notes: ['Tidak ada laporan bisnis yang dibuat dari input yang belum jelas.'],
      });
    }

    if (classification.isNetProfitQuery) {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        periodLabel: 'Data biaya operasional tidak tersedia',
        headline: 'Laba bersih tidak dapat dihitung dari data yang tersedia',
        summary:
          'Biaya operasional (seperti listrik, sewa tempat, gaji karyawan, dan pengeluaran non-HPP lainnya) tidak tersedia dalam dataset LAJUSTOK sehingga laba bersih tidak dapat dihitung. Yang dapat dihitung secara akurat adalah laba kotor (Omzet Bersih − HPP Batch FEFO).',
        metrics: [],
        items: [
          {
            title: 'Alternatif analisis tersedia',
            detail: 'Tanyakan "Berapa laba kotor dan margin bulan ini?" untuk melihat profitabilitas produk berbasis HPP aktual.',
            tone: 'neutral',
          },
        ],
        notes: ['Laba kotor tidak pernah disebut sebagai laba bersih dan biaya operasional tidak dikarang.'],
      });
    }

    if (classification.isPredictionQuery) {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        periodLabel: 'Prediksi ditolak',
        headline: 'Prediksi masa depan tidak dapat dibuat tanpa dasar data yang memadai',
        summary:
          'Data historis yang tersedia saat ini belum memadai untuk memprediksi omzet atau permintaan di masa depan secara akurat. Saya hanya menyajikan analisis berdasarkan transaksi dan stok aktual yang tercatat.',
        metrics: [],
        items: [
          {
            title: 'Alternatif analisis tersedia',
            detail: 'Tanyakan perbandingan periode berjalan atau tren 7/14/30 hari terakhir untuk evaluasi berbasis data nyata.',
            tone: 'neutral',
          },
        ],
        notes: ['Tidak ada angka prediksi atau proyeksi fiktif yang dihasilkan.'],
      });
    }

    return finalizeResponse({
      ...base,
      isInsufficientData: true,
      headline: 'Data tidak mencukupi untuk menjawab pertanyaan tersebut',
      summary:
        'Asisten ini hanya menganalisis data operasional LAJUSTOK (omzet, laba kotor/HPP, stok, restock, supplier, batch kedaluwarsa, penjualan, kategori, dan rekomendasi). Pertanyaan yang datanya tidak tercatat tidak dijawab dengan angka fiktif.',
      metrics: [
        { label: 'Transaksi Periode', value: formatInteger(snapshot.business.transactionCount), tone: 'neutral' },
        { label: 'Batch Berisiko', value: formatInteger(snapshot.expiry.expiringSoonBatches.length), tone: 'warning' },
      ],
      items: SUGGESTED_BI_PROMPTS.slice(0, 3).map((p) => ({
        title: 'Coba pertanyaan yang didukung',
        detail: p,
        tone: 'neutral',
      })),
      notes: ['Tidak ada data eksternal atau prediksi fiktif yang dihasilkan.'],
    });
  }

  if (intent === 'business') {
    const isPaymentQuery = /pembayaran|cara bayar|metode bayar|\bqris\b|\btransfer\b|\btunai\b|\bbayar\b/.test(qNormalized);
    const isAovQuery = /per transaksi|rata-rata.*(?:transaksi|belanja|pesanan)|\baov\b|nilai belanja|per struk/.test(qNormalized);

    if (temporal && !isPaymentQuery && !isAovQuery) {
      const ts = temporal.summary;
      const tAov = ts.transactionCount > 0 ? Math.round(ts.totalRevenue / ts.transactionCount) : 0;
      const tNotes = [
        `Rentang tanggal: ${formatDateID(ts.startDate)} – ${formatDateID(ts.endDate)} (zona Asia/Jakarta).`,
        ...(temporal.note ? [temporal.note] : []),
      ];
      if (temporal.comparison) {
        const cmp = temporal.comparison;
        const cs = cmp.summary;
        const deltaRev = ts.totalRevenue - cs.totalRevenue;
        const deltaPct = cs.totalRevenue > 0 ? ((deltaRev / cs.totalRevenue) * 100) : null;
        const deltaLabel =
          deltaPct !== null
            ? `${deltaRev >= 0 ? '+' : ''}${formatRupiah(deltaRev)} (${deltaRev >= 0 ? '+' : ''}${fmtPct(deltaPct)})`
            : 'Data periode pembanding Rp0 sehingga persentase tidak dihitung';
        return finalizeResponse(
          {
            ...base,
            periodLabel: `${temporal.label} vs ${cmp.label}`,
            headline: `Omzet ${temporal.label}: ${formatRupiah(ts.totalRevenue)} vs ${cmp.label}: ${formatRupiah(cs.totalRevenue)}`,
            summary: options.canViewCogs
              ? `Periode ${temporal.label} mencatat ${formatInteger(ts.transactionCount)} transaksi (laba kotor ${formatRupiah(ts.grossProfit)}, margin ${fmtPct(ts.marginPct)}). Pembanding ${cmp.label} mencatat ${formatInteger(cs.transactionCount)} transaksi (laba kotor ${formatRupiah(cs.grossProfit)}, margin ${fmtPct(cs.marginPct)}). Selisih omzet: ${deltaLabel}.`
              : `Periode ${temporal.label} mencatat ${formatInteger(ts.transactionCount)} transaksi dibandingkan ${formatInteger(cs.transactionCount)} transaksi pada ${cmp.label}. Selisih omzet: ${deltaLabel}.`,
            metrics: [
              { label: 'Bulan Ini (MTD)', value: formatRupiah(ts.totalRevenue), tone: 'brand' },
              { label: 'Bulan Lalu', value: formatRupiah(cs.totalRevenue), tone: 'neutral' },
              { label: 'Selisih', value: `${deltaRev >= 0 ? '+' : ''}${formatRupiah(deltaRev)}`, tone: deltaRev >= 0 ? 'success' : 'danger' },
              { label: 'Perubahan', value: fmtSignedPct(deltaPct), tone: deltaPct === null ? 'neutral' : deltaPct >= 0 ? 'success' : 'danger' },
            ],
            items: [],
            notes: [
              `Bulan ini (MTD): ${formatDateID(ts.startDate)} – ${formatDateID(ts.endDate)} · Bulan lalu: ${formatDateID(cs.startDate)} – ${formatDateID(cs.endDate)} (zona Asia/Jakarta).`,
            ],
          },
          [],
          greetingPrefix,
        );
      }
      if (ts.transactionCount === 0) {
        return finalizeResponse(
          {
            ...base,
            periodLabel: temporal.label,
            ...(!snapshot.hasAnyTransactions ? { isInsufficientData: true } : {}),
            headline: `Omzet ${temporal.label}: Rp0 (0 transaksi)`,
            summary: `Tidak tercatat transaksi penjualan pada ${temporal.label}. Data aktual terverifikasi bernilai Rp0.`,
            metrics: [
              { label: 'Omzet', value: 'Rp0', tone: 'neutral' },
              { label: 'Transaksi', value: '0', tone: 'neutral' },
            ],
            items: [],
            notes: tNotes,
          },
          [],
          greetingPrefix,
        );
      }
      return finalizeResponse(
        {
          ...base,
          periodLabel: temporal.label,
          headline: `Omzet ${temporal.label}: ${formatRupiah(ts.totalRevenue)} (${formatInteger(ts.transactionCount)} transaksi)`,
          summary: options.canViewCogs
            ? `Laba kotor tercatat ${formatRupiah(ts.grossProfit)} dengan margin ${fmtPct(ts.marginPct)}. Rata-rata transaksi ${formatRupiah(tAov)}.`
            : `Rata-rata nilai transaksi ${formatRupiah(tAov)}.`,
          metrics: [
            { label: 'Omzet', value: formatRupiah(ts.totalRevenue), tone: 'brand' },
            ...(options.canViewCogs
              ? [
                  { label: 'Laba Kotor', value: formatRupiah(ts.grossProfit), tone: ts.grossProfit >= 0 ? 'success' as const : 'danger' as const },
                  { label: 'Margin Kotor', value: fmtPct(ts.marginPct), tone: ts.marginPct >= 20 ? 'success' as const : 'warning' as const },
                ]
              : []),
            { label: 'Transaksi', value: formatInteger(ts.transactionCount), tone: 'neutral' },
          ],
          items: [],
          notes: tNotes,
        },
        [],
        greetingPrefix,
      );
    }

    if (!snapshot.hasTransactionsInPeriod) {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        headline: `Belum ada transaksi pada rentang ${snapshot.periodDays} hari`,
        summary:
          'Tidak ditemukan penjualan pada periode yang dipilih sehingga tren dan pertumbuhan omzet belum dapat dibandingkan.',
        metrics: [
          { label: `Omzet (${snapshot.periodDays} hr)`, value: 'Rp0', tone: 'neutral' },
          { label: 'Transaksi', value: '0', tone: 'neutral' },
        ],
        items: [],
        notes: ['Ubah rentang analisis ke 30 hari atau catat transaksi penjualan di modul Kasir.'],
      });
    }

    const b = snapshot.business;
    const paymentMixText =
      snapshot.sales.paymentMix.length > 0
        ? `Komposisi pembayaran: ${snapshot.sales.paymentMix
            .map(
              (pm) =>
                `${pm.method} ${Math.round((pm.count / Math.max(b.transactionCount, 1)) * 100)}% (${formatInteger(pm.count)})`,
            )
            .join(', ')}.`
        : '';
    const peakText = b.peakDay
      ? `Puncak penjualan terjadi pada ${formatDateID(b.peakDay.date)} (${formatRupiah(b.peakDay.revenue)}).`
      : 'Belum ada puncak penjualan teridentifikasi.';
    return finalizeResponse({
      ...base,
      headline: isPaymentQuery && snapshot.sales.paymentMix[0]
        ? `Metode pembayaran terbanyak: ${snapshot.sales.paymentMix[0].method} (${Math.round((snapshot.sales.paymentMix[0].count / Math.max(b.transactionCount, 1)) * 100)}%)`
        : isAovQuery
          ? `Rata-rata nilai transaksi: ${formatRupiah(b.avgOrderValue)}`
          : `Omzet ${snapshot.periodDays} hari: ${formatRupiah(b.revenue)} (${formatInteger(b.transactionCount)} transaksi)`,
      summary: isPaymentQuery && paymentMixText
        ? `${paymentMixText} Total ${formatInteger(b.transactionCount)} transaksi (${formatRupiah(b.revenue)}).`
        : isAovQuery
          ? `Dihitung dari total omzet ${formatRupiah(b.revenue)} dibagi ${formatInteger(b.transactionCount)} transaksi selama ${snapshot.periodDays} hari.`
          : options.canViewCogs
            ? `Laba kotor bersih tercatat ${formatRupiah(b.grossProfit)} dengan margin ${fmtPct(b.marginPct)}. Rata-rata nilai transaksi ${formatRupiah(b.avgOrderValue)}. ${peakText}`
            : `Rata-rata nilai transaksi ${formatRupiah(b.avgOrderValue)}. ${peakText}`,
      metrics: [
        { label: `Omzet (${snapshot.periodDays} hr)`, value: formatRupiah(b.revenue), tone: 'brand' },
        ...(options.canViewCogs
          ? [
              { label: 'Laba Kotor', value: formatRupiah(b.grossProfit), tone: b.grossProfit >= 0 ? 'success' as const : 'danger' as const },
              { label: 'Margin Kotor', value: fmtPct(b.marginPct), tone: b.marginPct >= 20 ? 'success' as const : 'warning' as const },
            ]
          : []),
        { label: 'vs Periode Lalu', value: fmtSignedPct(b.revenueDeltaPct), tone: 'neutral' },
      ],
      items: snapshot.sales.paymentMix.map((pm) => ({
        title: `Metode ${pm.method}`,
        detail: `${formatInteger(pm.count)} transaksi dalam periode ${snapshot.periodDays} hari.`,
        badge: `${Math.round((pm.count / Math.max(b.transactionCount, 1)) * 100)}%`,
        tone: 'neutral',
      })),
      notes: [
        b.prevRevenue === 0
          ? `Periode pembanding (${formatDateID(b.prevStartDate)} – ${formatDateID(b.prevEndDate)}) memiliki omzet Rp0 sehingga persentase pertumbuhan tidak dihitung.`
          : `Pembanding: ${formatRupiah(b.prevRevenue)} (${formatInteger(b.prevTransactionCount)} transaksi) pada ${formatDateID(b.prevStartDate)} – ${formatDateID(b.prevEndDate)}.`,
      ],
    }, [], greetingPrefix);
  }

  if (intent === 'inventory') {
    const low = snapshot.inventory.lowStockItems;
    const over = snapshot.inventory.overstockItems;
    const isValueQuery = /nilai persediaan|total persediaan|nilai stok|aset stok|aset persediaan/.test(qNormalized);
    const mentionsOverstock =
      /(overstock|stok berlebih|stok berlebihan|kelebihan stok|persediaan.*berlebihan|menumpuk|numpuk)/.test(qNormalized);
    const mentionsLowStock =
      /restock|(?:di)?pesan ulang|order ulang|pengadaan ulang|ditambah stok|tambah stok|beli lagi|kulak|hampir habis|mau habis|menipis|stok(?:\s+paling)?\s+(?:rendah|terendah|kritis|kosong|habis|dikit|sedikit)|rawan kosong|rawan habis|nyaris ludes|ludes|tinggal (?:dikit|sedikit)|paling sedikit|batas (?:aman|minimum)|ambang aman|level aman|di bawah (?:rop|reorder|batas|minimum)|stockout|kehabisan/.test(
        qNormalized,
      );
    const isBothStockCategories = mentionsLowStock && mentionsOverstock && !isValueQuery;
    const isOverstockQuery = mentionsOverstock && !mentionsLowStock && !isValueQuery;
    const isLowStockQuery = mentionsLowStock && !mentionsOverstock && !isValueQuery;

    if (isValueQuery && !options.canViewCogs) {
      return finalizeResponse({
        ...base,
        headline: 'Akses nilai persediaan (HPP) dibatasi pada peran saat ini',
        summary: `Saat ini tersedia ${formatInteger(snapshot.inventory.totalAvailableUnits)} unit layak jual pada ${formatInteger(snapshot.inventory.totalActiveSku)} SKU aktif (${formatInteger(low.length)} SKU perlu restock). Beralih ke peran Pemilik untuk melihat nilai nominal persediaan berbasis HPP.`,
        metrics: [
          { label: 'SKU Aktif', value: formatInteger(snapshot.inventory.totalActiveSku), tone: 'neutral' },
          { label: 'Unit Layak Jual', value: formatInteger(snapshot.inventory.totalAvailableUnits), tone: 'brand' },
          { label: 'Stok Rendah', value: formatInteger(low.length), tone: low.length > 0 ? 'warning' : 'success' },
        ],
        items: [],
        notes: ['Nilai nominal persediaan dihitung dari HPP batch sehingga dibatasi oleh RBAC simulasi.'],
      }, [], greetingPrefix);
    }

    const requestedMatch = qNormalized.match(/\b([1-9]\d?)\s+(?:produk|barang|sku|item)\b/);
    const requestedLimit = requestedMatch ? Number(requestedMatch[1]) : 5;
    const lowLimit = Math.min(requestedLimit, low.length);
    const lowDisplayItems = low.slice(0, lowLimit).map((item) => ({
      title: `${isBothStockCategories ? 'Stok Rendah: ' : ''}${item.sku} — ${item.name}`,
      detail: `Tersedia ${formatInteger(item.availableStock)} ${item.baseUnit} (ROP ${formatInteger(item.reorderPoint)}). Saran restock ${formatInteger(item.estimatedRestockQty)} ${item.baseUnit}${options.canViewCogs ? ` (${formatRupiah(item.estimatedRestockCost)})` : ''}.`,
      badge: item.daysOfInventory !== null ? `${formatInteger(item.daysOfInventory)} hr tersisa` : 'Prioritas',
      tone: 'danger' as const,
    }));
    const overDisplayItems = over.slice(0, isOverstockQuery ? requestedLimit : 2).map((item) => ({
      title: `Stok Berlebih: ${item.sku}`,
      detail: `Tersedia ${formatInteger(item.availableStock)} ${item.baseUnit} (target ${formatInteger(item.targetStock)}). Pertimbangkan menahan pembelian baru.`,
      badge: 'Overstock',
      tone: 'warning' as const,
    }));
    const resultItems = isOverstockQuery
      ? overDisplayItems
      : isLowStockQuery
        ? lowDisplayItems
        : [...lowDisplayItems, ...overDisplayItems];

    const invValLabel = formatRupiah(snapshot.inventory.totalInventoryValue);
    const poEstLabel = formatRupiah(snapshot.inventory.totalRestockEstimate);
    return finalizeResponse({
      ...base,
      headline: isValueQuery
        ? `Total nilai persediaan layak jual: ${invValLabel}`
        : isOverstockQuery
          ? over.length > 0
            ? `${formatInteger(over.length)} SKU mengalami stok berlebih`
            : 'Tidak ada stok berlebih (0 SKU overstock)'
          : low.length > 0
            ? `${formatInteger(low.length)} SKU perlu segera direstock`
            : 'Seluruh SKU aktif berada di atas batas reorder point',
      summary: isValueQuery
        ? `Tersebar pada ${formatInteger(snapshot.inventory.totalActiveSku)} SKU aktif (${formatInteger(snapshot.inventory.totalAvailableUnits)} unit layak jual). Terdapat ${formatInteger(low.length)} SKU di bawah batas minimum${options.canViewCogs ? ` dengan estimasi total PO ${poEstLabel}` : ''}.`
        : isOverstockQuery
          ? over.length > 0
            ? `Ditemukan ${formatInteger(over.length)} SKU melebihi ambang target persediaan. Pertimbangkan menahan pembelian baru sementara waktu.`
            : `Seluruh ${formatInteger(snapshot.inventory.totalActiveSku)} SKU aktif berada dalam batas target persediaan (0 overstock).`
          : low.length > 0
            ? `Terdapat ${formatInteger(low.length)} SKU di bawah batas minimum${options.canViewCogs ? ` dengan estimasi total PO ${poEstLabel}` : ''} dari ${formatInteger(snapshot.inventory.suggestedPoSupplierCount)} pemasok.${isLowStockQuery ? ' Daftar diurutkan berdasarkan tingkat pemenuhan ROP (stok / ROP), bukan perbandingan unit absolut.' : isBothStockCategories ? ` Juga tercatat ${formatInteger(over.length)} SKU stok berlebih (ditampilkan terpisah).` : ''}${options.canViewCogs ? ` Total nilai persediaan layak jual saat ini ${invValLabel}.` : ''}`
            : `Total ${formatInteger(snapshot.inventory.totalAvailableUnits)} unit layak jual tersebar pada ${formatInteger(snapshot.inventory.totalActiveSku)} SKU aktif.${options.canViewCogs ? ` Nilai persediaan ${invValLabel}.` : ''}`,
      metrics: [
        ...(options.canViewCogs
          ? [{ label: 'Nilai Persediaan', value: invValLabel, tone: 'brand' as const }]
          : []),
        { label: 'Stok Rendah', value: formatInteger(low.length), tone: low.length > 0 ? 'danger' : 'success' },
        { label: 'Stok Berlebih', value: formatInteger(over.length), tone: over.length > 0 ? 'warning' : 'neutral' },
        ...(options.canViewCogs
          ? [{ label: 'Estimasi PO', value: poEstLabel, tone: 'neutral' as const }]
          : []),
      ],
      items: resultItems,
      notes: [
        'Copilot bersifat read-only. Gunakan tombol Buat Draf PO pada Dashboard untuk menindaklanjuti restock.',
        ...(isLowStockQuery || isBothStockCategories
          ? ['Ranking stok rendah menunjukkan tingkat pemenuhan ROP (availableStock / reorderPoint), bukan perbandingan jumlah unit absolut lintas satuan.']
          : []),
        ...(!options.canViewCogs
          ? ['Nominal biaya/HPP dan estimasi biaya PO disembunyikan sesuai izin peran aktif (RBAC simulasi).']
          : []),
      ],
    }, [], greetingPrefix);
  }

  if (intent === 'supplier') {
    const sup = snapshot.suppliers;
    const priorityList = sup.priorityRestockSuppliers;
    const isBudgetQuery = /anggaran|biaya pengadaan|estimasi biaya|terbatas/.test(qNormalized);
    const isLeadTimeQuery = /lead\s*time|lama kirim|estimasi kirim/.test(qNormalized);
    const isPoHistoryQuery = /riwayat pengadaan|status po/.test(qNormalized);
    const totalPoEst = snapshot.inventory.totalRestockEstimate;

    // Peta aktual produk stok rendah per supplier (tanpa mengarang nama supplier/lead time)
    const lowBySupplierName = new Map<string, string[]>();
    if (state) {
      const supNameById = new Map(state.suppliers.map((s) => [s.id, s.name]));
      const prodSupById = new Map(state.products.map((p) => [p.id, supNameById.get(p.supplierId)]));
      for (const item of snapshot.inventory.lowStockItems) {
        const sName = prodSupById.get(item.productId);
        if (!sName) continue;
        const list = lowBySupplierName.get(sName) ?? [];
        list.push(`${item.sku} — ${item.name} (${formatInteger(item.availableStock)}/${formatInteger(item.reorderPoint)} ${item.baseUnit})`);
        lowBySupplierName.set(sName, list);
      }
    }

    if (isBudgetQuery && !options.canViewCogs) {
      return finalizeResponse({
        ...base,
        headline: 'Akses estimasi anggaran pengadaan (HPP) dibatasi pada peran saat ini',
        summary: `Terdapat ${formatInteger(priorityList.length)} supplier yang memiliki SKU di bawah batas minimum (${formatInteger(sup.totalPurchaseOrders)} PO tercatat). Beralih ke peran Pemilik untuk melihat estimasi biaya pengadaan berbasis HPP.`,
        metrics: [
          { label: 'Supplier Prioritas', value: formatInteger(priorityList.length), tone: priorityList.length > 0 ? 'danger' : 'success' },
          { label: 'Total Supplier', value: formatInteger(sup.totalSuppliers), tone: 'neutral' },
          { label: 'Total PO Tercatat', value: formatInteger(sup.totalPurchaseOrders), tone: 'neutral' },
        ],
        items: priorityList.slice(0, 5).map((s, idx) => {
          const skuLines = lowBySupplierName.get(s.name) ?? [];
          const skuNote = skuLines.length > 0 ? ` · Produk: ${skuLines.slice(0, 3).join('; ')}` : '';
          return {
            title: `#${idx + 1} ${s.name}`,
            detail: `${formatInteger(s.lowStockSkuCount)} SKU menipis · lead time ${formatInteger(s.leadTimeDays)} hari · ${s.phone}${skuNote}.`,
            badge: `${formatInteger(s.lowStockSkuCount)} SKU menipis`,
            tone: idx === 0 ? 'danger' : 'warning',
          };
        }),
        notes: ['Nominal estimasi biaya PO dihitung dari HPP batch sehingga dibatasi oleh RBAC simulasi.'],
      }, [], greetingPrefix);
    }

    if (isBudgetQuery && priorityList.length > 0) {
      const topSup = priorityList[0]!;
      return finalizeResponse({
        ...base,
        headline: `Prioritas anggaran pengadaan: ${topSup.name} (${formatRupiah(topSup.suggestedPoCost)})`,
        summary: `Dengan anggaran terbatas, prioritaskan ${formatInteger(priorityList.length)} supplier yang memiliki SKU di bawah batas minimum (total estimasi ${formatRupiah(totalPoEst)}). Mulai dari ${topSup.name} (${formatInteger(topSup.lowStockSkuCount)} SKU kritis, lead time ${formatInteger(topSup.leadTimeDays)} hari).`,
        metrics: [
          { label: 'Total Est. PO', value: formatRupiah(totalPoEst), tone: 'brand' },
          { label: 'Supplier Prioritas', value: formatInteger(priorityList.length), tone: 'danger' },
          { label: 'Total PO Tercatat', value: formatInteger(sup.totalPurchaseOrders), tone: 'neutral' },
        ],
        items: priorityList.slice(0, 5).map((s, idx) => {
          const skuLines = lowBySupplierName.get(s.name) ?? [];
          const skuNote = skuLines.length > 0 ? ` · Produk: ${skuLines.slice(0, 3).join('; ')}` : '';
          return {
            title: `#${idx + 1} ${s.name}`,
            detail: `${formatInteger(s.lowStockSkuCount)} SKU menipis · estimasi PO ${formatRupiah(s.suggestedPoCost)} · lead time ${formatInteger(s.leadTimeDays)} hari · ${s.phone}${skuNote}.`,
            badge: `Est. ${formatRupiah(s.suggestedPoCost)}`,
            tone: idx === 0 ? 'danger' : 'warning',
          };
        }),
        notes: ['Gunakan fitur Draf PO per supplier untuk menyesuaikan jumlah pesanan sesuai anggaran.'],
      }, [], greetingPrefix);
    }

    const displayList = priorityList.length > 0 && !isLeadTimeQuery && !isPoHistoryQuery
      ? priorityList
      : sup.items;

    return finalizeResponse({
      ...base,
      headline: isPoHistoryQuery
        ? `Tercatat ${formatInteger(sup.totalPurchaseOrders)} Purchase Order dari ${formatInteger(sup.totalSuppliers)} supplier`
        : priorityList.length > 0
          ? `${formatInteger(priorityList.length)} supplier prioritas restock${options.canViewCogs ? ` (${formatRupiah(totalPoEst)})` : ''}`
          : `${formatInteger(sup.totalSuppliers)} supplier aktif · belum ada kebutuhan PO mendesak`,
      summary: isLeadTimeQuery
        ? `Rata-rata dan daftar estimasi waktu pengiriman (lead time) dari ${formatInteger(sup.totalSuppliers)} supplier terdaftar ditampilkan di bawah ini.`
        : priorityList.length > 0
          ? `Supplier dengan kebutuhan restock terbesar adalah ${priorityList[0]!.name} (${formatInteger(priorityList[0]!.lowStockSkuCount)} SKU di bawah batas minimum${options.canViewCogs ? `, estimasi ${formatRupiah(priorityList[0]!.suggestedPoCost)}` : ''}, lead time ${formatInteger(priorityList[0]!.leadTimeDays)} hari).`
          : `Seluruh SKU aktif pada ${formatInteger(sup.totalSuppliers)} supplier saat ini berada di atas batas reorder point.`,
      metrics: [
        { label: 'Total Supplier', value: formatInteger(sup.totalSuppliers), tone: 'brand' },
        { label: 'Perlu Restock', value: formatInteger(priorityList.length), tone: priorityList.length > 0 ? 'warning' : 'success' },
        ...(options.canViewCogs
          ? [{ label: 'Est. Total PO', value: formatRupiah(totalPoEst), tone: 'neutral' as const }]
          : []),
        { label: 'Riwayat PO', value: formatInteger(sup.totalPurchaseOrders), tone: 'neutral' },
      ],
      items: displayList.slice(0, 6).map((s) => {
        const skuLines = lowBySupplierName.get(s.name) ?? [];
        const skuNote = skuLines.length > 0 ? ` · Produk: ${skuLines.slice(0, 3).join('; ')}` : '';
        return {
          title: s.name,
          detail: `${formatInteger(s.activeSkuCount)} SKU aktif · ${formatInteger(s.lowStockSkuCount)} menipis · lead time ${formatInteger(s.leadTimeDays)} hari · ${formatInteger(s.purchaseOrderCount)} PO tercatat${options.canViewCogs && s.suggestedPoCost > 0 ? ` · est. PO ${formatRupiah(s.suggestedPoCost)}` : ''}${skuNote}.`,
          badge: s.lowStockSkuCount > 0 ? `${formatInteger(s.lowStockSkuCount)} perlu PO` : `${formatInteger(s.leadTimeDays)} hr kirim`,
          tone: s.lowStockSkuCount > 0 ? 'danger' : 'neutral',
        };
      }),
      notes: [
        'Data supplier dan riwayat PO diturunkan langsung dari katalog produk dan reorder point aktif.',
        ...(!options.canViewCogs
          ? ['Nominal estimasi biaya PO disembunyikan sesuai izin peran aktif (RBAC simulasi).']
          : []),
      ],
    }, [], greetingPrefix);
  }

  if (intent === 'expiry') {
    const exp = snapshot.expiry.expiredBatches;
    const soon = snapshot.expiry.expiringSoonBatches;
    const totalRisk = snapshot.expiry.totalExpiredLossRisk + snapshot.expiry.totalExpiringSoonRisk;
    const isFefoRuleQuery = /bagaimana|aturan|urutan|terlebih dahulu|pertama|memilih|menentukan/.test(
      query.toLowerCase(),
    );
    const isFefoPriorityQuery = !isFefoRuleQuery && /\bfefo\b|prioritas|diprioritaskan/.test(qNormalized);
    const topPriorityBatch = soon[0];
    return finalizeResponse({
      ...base,
      headline: isFefoRuleQuery
        ? 'Urutan batch memakai FEFO (First Expired, First Out)'
        : isFefoPriorityQuery
          ? topPriorityBatch
            ? `Prioritas FEFO: ${topPriorityBatch.productName} (${formatInteger(topPriorityBatch.daysLeft)} hr)`
            : 'Prioritas FEFO: tidak ada batch mendesak ≤ 30 hari'
          : exp.length + soon.length > 0
            ? `${formatInteger(exp.length)} batch kedaluwarsa & ${formatInteger(soon.length)} batch ≤ 30 hari`
            : 'Tidak ada batch kedaluwarsa atau mendekati kedaluwarsa',
      summary: isFefoRuleQuery
        ? `Sistem otomatis memprioritaskan batch layak jual dengan tanggal kedaluwarsa paling dekat (split-batch bila satu batch tidak cukup) dan memblokir batch kedaluwarsa/karantina saat checkout. Saat ini terdapat ${formatInteger(exp.length)} batch kedaluwarsa dan ${formatInteger(soon.length)} batch ≤ 30 hari${options.canViewCogs ? ` (total risiko HPP ${formatRupiah(totalRisk)})` : ''}.`
        : isFefoPriorityQuery
          ? `${topPriorityBatch ? `Berdasarkan aturan FEFO (First Expired, First Out), batch layak jual paling mendesak adalah ${topPriorityBatch.batchCode} — ${topPriorityBatch.productName} (sisa ${formatInteger(topPriorityBatch.daysLeft)} hr, ${formatInteger(topPriorityBatch.remainingBaseQty)} ${topPriorityBatch.baseUnit}). ` : ''}Saat ini terdapat ${formatInteger(exp.length)} batch kedaluwarsa & ${formatInteger(soon.length)} batch ≤ 30 hari${options.canViewCogs ? ` dengan total risiko HPP ${formatRupiah(totalRisk)} (${formatRupiah(snapshot.expiry.totalExpiredLossRisk)} sudah kedaluwarsa, ${formatRupiah(snapshot.expiry.totalExpiringSoonRisk)} mendekati kedaluwarsa)` : ''}.`
          : options.canViewCogs
            ? `Total potensi risiko HPP mencapai ${formatRupiah(totalRisk)} (${formatRupiah(snapshot.expiry.totalExpiredLossRisk)} sudah kedaluwarsa, ${formatRupiah(snapshot.expiry.totalExpiringSoonRisk)} mendekati kedaluwarsa).`
            : `Prioritaskan penjualan FEFO untuk batch dengan sisa hari terpendek dan lakukan write-off pada batch yang sudah melewati tanggal kedaluwarsa.`,
      metrics: [
        { label: 'Kedaluwarsa', value: formatInteger(exp.length), tone: exp.length > 0 ? 'danger' : 'success' },
        { label: '≤ 30 Hari', value: formatInteger(soon.length), tone: soon.length > 0 ? 'warning' : 'success' },
        ...(options.canViewCogs
          ? [{ label: 'Risiko HPP', value: formatRupiah(totalRisk), tone: totalRisk > 0 ? 'danger' as const : 'success' as const }]
          : []),
      ],
      items: [
        ...exp.slice(0, 3).map((b) => ({
          title: `${b.batchCode} — ${b.productName}`,
          detail: `Kedaluwarsa ${formatDateID(b.expiryDate)} (${Math.abs(b.daysLeft)} hr lalu) · sisa ${formatInteger(b.remainingBaseQty)} ${b.baseUnit}.${options.canViewCogs ? ` Nilai HPP ${formatRupiah(b.atRiskValue)}.` : ''}`,
          badge: 'Karantina',
          tone: 'danger' as const,
        })),
        ...soon.slice(0, 4).map((b) => ({
          title: `${b.batchCode} — ${b.productName}`,
          detail: `Exp ${formatDateID(b.expiryDate)} (${formatInteger(b.daysLeft)} hr lagi) · sisa ${formatInteger(b.remainingBaseQty)} ${b.baseUnit}.${options.canViewCogs ? ` Risiko HPP ${formatRupiah(b.atRiskValue)}.` : ''}`,
          badge: `${formatInteger(b.daysLeft)} hr`,
          tone: b.daysLeft <= 7 ? 'danger' as const : 'warning' as const,
        })),
      ],
      notes: ['Batch kedaluwarsa sudah diblokir otomatis oleh mesin FEFO saat checkout POS.'],
    });
  }

  if (intent === 'sales') {
    if (!snapshot.hasTransactionsInPeriod) {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        headline: 'Belum ada data penjualan untuk analisis produk',
        summary: `Tidak ada transaksi pada periode ${snapshot.periodDays} hari terakhir.`,
        metrics: [{ label: 'Produk Terjual', value: '0', tone: 'neutral' }],
        items: [],
        notes: ['Tambahkan transaksi di Kasir atau pilih rentang 30 hari.'],
      });
    }

    const isSlowQuery =
      /(?:belum|tidak|ga|gak|nggak)\s+(?:terjual|laku)|tanpa\s+penjualan|(?:0|nol)\s+(?:terjual|penjualan)|lambat|\bslow\b|tidak bergerak/.test(qNormalized);
    const slowFirst = snapshot.sales.slowProducts;
    const rankMetric = detectRankingMetric(query);
    const rankedProducts =
      rankMetric === 'qty'
        ? snapshot.sales.topProductsByQty
        : rankMetric === 'grossProfit'
          ? snapshot.sales.topProductsByGrossProfit
          : snapshot.sales.topProductsByRevenue;
    const rankBasisLabel =
      rankMetric === 'qty'
        ? 'berdasarkan jumlah unit terjual'
        : rankMetric === 'grossProfit'
          ? 'berdasarkan kontribusi laba kotor'
          : 'berdasarkan omzet bersih';
    const topProduct = rankedProducts[0];
    return finalizeResponse({
      ...base,
      headline: isSlowQuery
        ? slowFirst.length > 0
          ? `${formatInteger(slowFirst.length)} SKU belum terjual: ${slowFirst[0]!.name}`
          : `Seluruh SKU aktif mencatat penjualan dalam ${snapshot.periodDays} hari`
        : topProduct
          ? `Produk terlaris (${rankBasisLabel}): ${topProduct.name}`
          : 'Produk terlaris: —',
      summary: isSlowQuery
        ? slowFirst.length > 0
          ? `Terdapat ${formatInteger(slowFirst.length)} SKU tanpa pergerakan penjualan selama ${snapshot.periodDays} hari terakhir: ${slowFirst.map((p) => `${p.name} (${p.sku})`).join(', ')}.`
          : `Tidak ada SKU tanpa pergerakan pada periode ${snapshot.periodDays} hari.`
        : `Peringkat dihitung ${rankBasisLabel} pada periode ${snapshot.periodDays} hari (${formatDateID(snapshot.business.startDate)} – ${formatDateID(snapshot.business.endDate)})${topProduct ? ` · posisi #1: ${topProduct.name} (${formatInteger(topProduct.qtySold)} ${topProduct.baseUnit} terjual${options.canViewFinancials ? `, ${formatRupiah(topProduct.netRevenue)}` : ''}, stok tersedia ${formatInteger(topProduct.availableStock)} ${topProduct.baseUnit})` : ''}. Terdapat ${formatInteger(slowFirst.length)} SKU tanpa pergerakan.`,
      metrics: [
        { label: 'Transaksi', value: formatInteger(snapshot.business.transactionCount), tone: 'brand' },
        { label: 'Kategori Aktif', value: formatInteger(snapshot.sales.categoryBreakdown.length), tone: 'neutral' },
        { label: 'Slow Mover', value: formatInteger(slowFirst.length), tone: slowFirst.length > 0 ? 'warning' : 'success' },
      ],
      items: isSlowQuery
        ? slowFirst.slice(0, 5).map((p) => ({
            title: `${p.sku} — ${p.name}`,
            detail: `0 ${p.baseUnit} terjual selama ${snapshot.periodDays} hari terakhir · stok tersedia ${formatInteger(p.availableStock)} ${p.baseUnit}.`,
            badge: '0 terjual',
            tone: 'warning' as const,
          }))
        : [
            ...rankedProducts.slice(0, 4).map((p, idx) => ({
              title: `#${idx + 1} ${p.name}`,
              detail: `Terjual ${formatInteger(p.qtySold)} ${p.baseUnit}${options.canViewFinancials ? ` · omzet bersih ${formatRupiah(p.netRevenue)}` : ''}${options.canViewCogs && rankMetric === 'grossProfit' ? ` · laba kotor ${formatRupiah(p.grossProfit)}` : ''} · stok ${formatInteger(p.availableStock)} ${p.baseUnit}.`,
              badge:
                rankMetric === 'qty'
                  ? `${formatInteger(p.qtySold)} ${p.baseUnit}`
                  : options.canViewCogs && p.marginPct !== null
                    ? `Margin ${fmtPct(p.marginPct)}`
                    : `${formatInteger(p.qtySold)} ${p.baseUnit}`,
              tone: 'success' as const,
            })),
            ...slowFirst.slice(0, 2).map((p) => ({
              title: `Kurang laku: ${p.name}`,
              detail: `0 ${p.baseUnit} terjual selama ${snapshot.periodDays} hari terakhir · stok tersedia ${formatInteger(p.availableStock)} ${p.baseUnit}.`,
              badge: '0 terjual',
              tone: 'warning' as const,
            })),
          ],
      notes: [
        `Urutan produk memakai definisi eksplisit: ${rankBasisLabel}.`,
        'Perhitungan omzet bersih telah memperhitungkan prorata diskon transaksi dan retur.',
      ],
    }, [], greetingPrefix);
  }

  if (intent === 'profit') {
    if (!snapshot.hasTransactionsInPeriod) {
      return finalizeResponse({
        ...base,
        isInsufficientData: true,
        headline: 'Data transaksi tidak mencukupi untuk analisis laba/margin',
        summary: `Tidak ada transaksi pada periode ${snapshot.periodDays} hari sehingga HPP dan margin per produk tidak dapat dihitung.`,
        metrics: [
          { label: 'Laba Kotor', value: 'Rp0', tone: 'neutral' },
          { label: 'Margin', value: '0,0%', tone: 'neutral' },
        ],
        items: [],
        notes: ['Coba ubah rentang ke 30 hari.'],
      });
    }

    const lowest = snapshot.profit.lowestMarginProducts;
    const qLower = query.toLowerCase();
    const isDropQuery = /menurun|turun|mengapa/.test(qLower);
    const isTopProfitQuery =
      /(?:terbesar|tertinggi|terbanyak|paling besar|paling tinggi|paling menguntungkan|kontribusi laba|kontribusi profit)/.test(
        qLower,
      ) && !/terendah|kecil|tipis|perlu diperhatikan/.test(qLower);
    const topProfitList = snapshot.sales.topProductsByGrossProfit.slice(0, 4);
    const hppRatioPct =
      snapshot.business.revenue > 0
        ? (snapshot.profit.totalCogsInPeriod / snapshot.business.revenue) * 100
        : 0;
    const dropSummary =
      isDropQuery && snapshot.business.prevGrossProfit === 0
        ? 'Tidak ada data laba kotor pada periode pembanding sehingga belum cukup bukti untuk menyimpulkan penurunan laba kotor dibanding periode sebelumnya.'
        : `Rumus: Laba Kotor = Omzet Bersih (${formatRupiah(snapshot.business.revenue)}) − HPP Batch FEFO (${formatRupiah(snapshot.profit.totalCogsInPeriod)}) = ${formatRupiah(snapshot.business.grossProfit)} · Gross Profit Margin ${fmtPct(snapshot.business.marginPct)} · Rasio HPP ${fmtPct(hppRatioPct)}. Laba bersih tidak ditampilkan karena biaya operasional tidak tersedia dalam dataset.`;

    const displayList = isTopProfitQuery ? topProfitList : lowest.slice(0, 4);

    return finalizeResponse({
      ...base,
      headline: isTopProfitQuery && topProfitList[0]
        ? `Kontributor laba kotor terbesar: ${topProfitList[0].name} (${formatRupiah(topProfitList[0].grossProfit)})`
        : lowest[0] && lowest[0].marginPct !== null
          ? `Margin terendah: ${lowest[0].name} (${fmtPct(lowest[0].marginPct)})`
          : `Margin kotor periode ${snapshot.periodDays} hari: ${fmtPct(snapshot.business.marginPct)}`,
      summary: `${dropSummary}${snapshot.profit.totalWriteOffLossInPeriod > 0 ? ` Kerugian write-off tercatat ${formatRupiah(snapshot.profit.totalWriteOffLossInPeriod)}.` : ''}`,
      metrics: [
        { label: 'HPP Periode', value: formatRupiah(snapshot.profit.totalCogsInPeriod), tone: 'neutral' },
        { label: 'Laba Kotor', value: formatRupiah(snapshot.business.grossProfit), tone: snapshot.business.grossProfit >= 0 ? 'success' : 'danger' },
        { label: 'Margin Rata-rata', value: fmtPct(snapshot.business.marginPct), tone: snapshot.business.marginPct >= 20 ? 'success' : 'warning' },
      ],
      items: displayList.map((p) => ({
        title: `${p.sku} — ${p.name}`,
        detail: `Omzet bersih ${formatRupiah(p.netRevenue)} · HPP ${formatRupiah(p.cogs)} · laba ${formatRupiah(p.grossProfit)}.`,
        badge: isTopProfitQuery
          ? `${formatRupiah(p.grossProfit)}`
          : p.marginPct !== null
            ? fmtPct(p.marginPct)
            : '—',
        tone: isTopProfitQuery
          ? ('success' as const)
          : (p.marginPct ?? 100) < 20
            ? ('warning' as const)
            : ('success' as const),
      })),
      notes: [
        'Seluruh HPP berasal dari biaya aktual batch FEFO (bukan estimasi tetap). Laba bersih tidak dihitung karena data biaya operasional tidak tersedia.',
      ],
    });
  }

  return finalizeResponse(
    {
      ...base,
      headline: `${formatInteger(snapshot.recommendations.length)} rekomendasi operasional prioritas`,
      summary: 'Seluruh rekomendasi diturunkan langsung dari ambang stok, tanggal kedaluwarsa batch FEFO, serta margin aktual periode aktif.',
      metrics: [
        { label: 'Prioritas Tinggi', value: formatInteger(snapshot.recommendations.filter((r) => r.priority === 'HIGH').length), tone: 'danger' },
        { label: 'Prioritas Sedang', value: formatInteger(snapshot.recommendations.filter((r) => r.priority === 'MEDIUM').length), tone: 'warning' },
        { label: 'Total Saran', value: formatInteger(snapshot.recommendations.length), tone: 'brand' },
      ],
      items: snapshot.recommendations
        .filter((r) => options.canViewCogs || r.category !== 'PROFIT')
        .map((r) => ({
          title: r.title,
          detail: `${r.reason} (${options.canViewCogs ? r.supportingData : (r.supportingDataNoCogs ?? r.supportingData)})`,
          badge: r.priority === 'HIGH' ? 'Tinggi' : r.priority === 'MEDIUM' ? 'Sedang' : 'Rendah',
          tone: r.priority === 'HIGH' ? 'danger' as const : r.priority === 'MEDIUM' ? 'warning' as const : 'neutral' as const,
        })),
      notes: [
        'Tidak ada perubahan data yang dieksekusi otomatis — seluruh keputusan tetap berada pada pengguna.',
        ...(!options.canViewCogs ? ['Nominal HPP/margin disembunyikan sesuai izin peran aktif (RBAC simulasi).'] : []),
      ],
    },
    snapshot.recommendations.map((r) => r.title),
  );
}

/**
 * Hybrid Routing BI Copilot:
 * 1. Jika `VITE_AI_PROXY_URL` / `proxyUrl` tersedia, kirim structured context ke proxy Gemini.
 * 2. Validasi schema response DAN grounding angka terhadap context terverifikasi.
 * 3. Jika gagal (missing config, 429, 500, timeout, network error, invalid JSON/schema,
 *    atau angka tidak terverifikasi), otomatis fallback ke Local Analytics (Rule-Based).
 */
export function computePaymentMixForRange(
  state: InventoryState,
  startDate: string,
  endDate: string,
): readonly { method: string; count: number; pct: number; revenue: number }[] {
  const txs = state.transactions.filter(
    (t) => t.businessDate >= startDate && t.businessDate <= endDate,
  );
  if (txs.length === 0) return [];
  const byMethod = new Map<string, { count: number; revenue: number }>();
  for (const tx of txs) {
    const prev = byMethod.get(tx.paymentMethod) ?? { count: 0, revenue: 0 };
    byMethod.set(tx.paymentMethod, {
      count: prev.count + 1,
      revenue: prev.revenue + tx.totalRevenue,
    });
  }
  return Array.from(byMethod.entries())
    .map(([method, data]) => ({
      method,
      count: data.count,
      pct: Number(((data.count / txs.length) * 100).toFixed(1)),
      revenue: data.revenue,
    }))
    .sort((a, b) => b.count - a.count || a.method.localeCompare(b.method));
}

export async function queryBiCopilot(
  state: InventoryState,
  query: string,
  periodDays: BiPeriodDays,
  options: BiQueryOptions,
): Promise<BiResponse> {
  const snapshot = buildBiContextSnapshot(state, periodDays);
  const classification = classifyBiQuery(query, options.previousIntent);
  // Routing Guard Wajib: sapaan murni, input ambigu, out-of-scope, dan data tidak tersedia
  // dijawab lokal secara tegas & instan tanpa PERNAH diteruskan ke proxy Gemini.
  if (!classification.shouldCallGemini) {
    return buildLocalResponse(snapshot, query, options, undefined, state);
  }
  const proxyUrl = options.proxyUrl ?? readBiProxyUrl();

  const temporalOverride = detectTemporalOverride(query, state, periodDays);
  const basePromptCtx = buildStructuredPromptContext(snapshot, query, options);
  const periodPaymentMix =
    temporalOverride && options.canViewFinancials
      ? computePaymentMixForRange(state, temporalOverride.summary.startDate, temporalOverride.summary.endDate)
      : null;
  const { paymentMix: _ignoredBasePaymentMix, ...basePromptCtxNoPaymentMix } = basePromptCtx;
  const promptCtx =
    temporalOverride && options.canViewFinancials
      ? {
          ...basePromptCtxNoPaymentMix,
          ...(periodPaymentMix && periodPaymentMix.length > 0 ? { paymentMix: periodPaymentMix } : {}),
          requestedPeriod: {
            temporalIntent: temporalOverride.key,
            timezone: 'Asia/Jakarta',
            label: temporalOverride.label,
            startDate: temporalOverride.summary.startDate,
            endDate: temporalOverride.summary.endDate,
            revenue: temporalOverride.summary.totalRevenue,
            transactionCount: temporalOverride.summary.transactionCount,
            ...(periodPaymentMix && periodPaymentMix.length > 0 ? { paymentMix: periodPaymentMix } : {}),
            ...(options.canViewCogs
              ? {
                  grossProfit: temporalOverride.summary.grossProfit,
                  marginPct: Number(temporalOverride.summary.marginPct.toFixed(2)),
                }
              : {}),
            ...(temporalOverride.note ? { note: temporalOverride.note } : {}),
          },
          ...(temporalOverride.comparison
            ? {
                comparisonPeriod: {
                  temporalIntent: temporalOverride.comparison.key,
                  timezone: 'Asia/Jakarta',
                  label: temporalOverride.comparison.label,
                  startDate: temporalOverride.comparison.summary.startDate,
                  endDate: temporalOverride.comparison.summary.endDate,
                  revenue: temporalOverride.comparison.summary.totalRevenue,
                  transactionCount: temporalOverride.comparison.summary.transactionCount,
                  ...(options.canViewCogs
                    ? {
                        grossProfit: temporalOverride.comparison.summary.grossProfit,
                        marginPct: Number(temporalOverride.comparison.summary.marginPct.toFixed(2)),
                      }
                    : {}),
                },
              }
            : {}),
        }
      : basePromptCtx;
  const extraVerifiedNums =
    temporalOverride && options.canViewFinancials
      ? [
          temporalOverride.summary.totalRevenue,
          temporalOverride.summary.transactionCount,
          ...(periodPaymentMix ?? []).flatMap((pm) => [pm.count, pm.pct, pm.revenue]),
          temporalOverride.summary.transactionCount > 0
            ? Math.round(temporalOverride.summary.totalRevenue / temporalOverride.summary.transactionCount)
            : 0,
          ...(options.canViewCogs
            ? [temporalOverride.summary.grossProfit, temporalOverride.summary.marginPct]
            : []),
          ...(temporalOverride.comparison
            ? [
                temporalOverride.comparison.summary.totalRevenue,
                temporalOverride.comparison.summary.transactionCount,
                Math.abs(
                  temporalOverride.summary.totalRevenue -
                    temporalOverride.comparison.summary.totalRevenue,
                ),
                ...(temporalOverride.comparison.summary.totalRevenue > 0
                  ? [
                      Math.abs(
                        ((temporalOverride.summary.totalRevenue -
                          temporalOverride.comparison.summary.totalRevenue) /
                          temporalOverride.comparison.summary.totalRevenue) *
                          100,
                      ),
                    ]
                  : []),
                ...(options.canViewCogs
                  ? [
                      temporalOverride.comparison.summary.grossProfit,
                      temporalOverride.comparison.summary.marginPct,
                    ]
                  : []),
              ]
            : []),
        ]
      : [];

  if (proxyUrl) {
    const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
    if (fetchFn) {
      const controller = new AbortController();
      const timeoutMs = options.timeoutMs ?? 5_000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn(proxyUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            query,
            context: promptCtx,
          }),
        });

        if (res.status === 429) {
          throw new Error('Batas permintaan AI sementara tercapai.');
        }
        if (res.status === 503 || res.status === 502 || res.status === 504) {
          throw new Error('Layanan AI sedang tidak tersedia.');
        }
        if (!res.ok) {
          throw new Error('Layanan AI tidak dapat merespons saat ini.');
        }

        let data: Record<string, unknown>;
        try {
          const parsed: unknown = await res.json();
          if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            throw new Error('Struktur JSON proxy tidak valid.');
          }
          data = parsed as Record<string, unknown>;
        } catch {
          throw new Error('Respons JSON dari proxy AI tidak valid.');
        }

        const rawHeadline =
          typeof data.headline === 'string' && data.headline.trim().length > 0
            ? data.headline.trim()
            : typeof (data.answer as Record<string, unknown> | undefined)?.headline === 'string'
              ? String((data.answer as Record<string, unknown>).headline).trim()
              : '';
        const rawSummary =
          typeof data.summary === 'string' && data.summary.trim().length > 0
            ? data.summary.trim()
            : typeof (data.answer as Record<string, unknown> | undefined)?.summary === 'string'
              ? String((data.answer as Record<string, unknown>).summary).trim()
              : '';

        if (!rawHeadline || !rawSummary) {
          throw new Error('Skema respons AI tidak sesuai kontrak.');
        }

        // BUG-02: Normalisasi teks untuk mencegah kebocoran nama field internal mentah
        const headline = normalizeUserFacingText(rawHeadline);
        const summary = normalizeUserFacingText(rawSummary);
        const combinedText = `${headline}\n${summary}`;

        // Validasi anti-halusinasi & anti-kebocoran RBAC angka terhadap context terverifikasi
        const unverified = findUnverifiedNumbers(combinedText, snapshot, extraVerifiedNums, options);
        if (unverified.length > 0) {
          throw new Error(
            `Jawaban Gemini memuat angka tidak terverifikasi (${unverified.slice(0, 3).join(', ')}).`,
          );
        }

        // BUG-01: Validasi tanggal eksplisit terhadap sumber waktu aplikasi (Asia/Jakarta)
        const extraAllowedDates = temporalOverride
          ? [
              temporalOverride.summary.startDate,
              temporalOverride.summary.endDate,
              ...(temporalOverride.comparison
                ? [
                    temporalOverride.comparison.summary.startDate,
                    temporalOverride.comparison.summary.endDate,
                  ]
                : []),
            ]
          : [];
        const unverifiedDates = findUnverifiedDates(combinedText, snapshot, extraAllowedDates);
        if (unverifiedDates.length > 0) {
          throw new Error(
            `Jawaban Gemini memuat tanggal di luar sumber waktu aplikasi (${unverifiedDates.slice(0, 3).join(', ')}).`,
          );
        }

        // Pastikan tidak ada nama field internal tersisa setelah normalisasi
        const leakedFields = findLeakedInternalFields(combinedText);
        if (leakedFields.length > 0) {
          throw new Error(
            `Jawaban Gemini memuat field internal (${leakedFields.slice(0, 3).join(', ')}).`,
          );
        }

        const localBaseline = buildLocalResponse(snapshot, query, options, undefined, state);
        const recommendations = Array.isArray(data.recommendations)
          ? data.recommendations
              .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
              .map((r) => normalizeUserFacingText(r))
              .filter((r) => r.length > 0)
          : [];
        const modelName = typeof data.model === 'string' ? data.model : undefined;

        return sanitizeResponseForRole(
          {
            ...localBaseline,
            provider: 'gemini',
            mode: 'generative',
            ...(modelName ? { model: modelName } : {}),
            engineMode: 'external-proxy',
            engineLabel: modelName ? `Gemini Generative AI (${modelName})` : 'Gemini Generative AI',
            headline,
            summary,
            answer: `${headline}\n${summary}`,
            recommendations,
            ...(recommendations.length > 0
              ? {
                  items: recommendations.map((rec) => ({
                    title: 'Rekomendasi Gemini',
                    detail: rec,
                    tone: 'brand' as const,
                  })),
                }
              : {}),
          },
          options,
        );
      } catch {
        // Silent fallback: seluruh guard validasi tetap aktif dan menolak output Gemini yang gagal,
        // namun detail diagnostik internal tidak pernah dikirim ke UI pengguna.
        return buildLocalResponse(snapshot, query, options, undefined, state);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return buildLocalResponse(snapshot, query, options, undefined, state);
}
