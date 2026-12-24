import { Suspense, lazy, useMemo, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import type { ActorRoleLabel, LedgerEntry, LedgerType } from '../../types/inventory.ts';
import type { StockCardTab, Tone } from '../../types/ui.ts';
import { formatDateTimeID } from '../../utils/format.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { ResponsiveTable } from '../ui/ResponsiveTable.tsx';
import type { Column } from '../ui/ResponsiveTable.tsx';
import { PageTransition } from '../ui/MotionPrimitives.tsx';
import { PageSkeleton } from '../ui/Skeleton.tsx';
import { TabPanel, Tabs } from '../ui/Tabs.tsx';
import { BatchTab } from './BatchTab.tsx';

const StockOpnameTab = lazy(() =>
  import('./StockOpnameTab.tsx').then((m) => ({ default: m.StockOpnameTab })),
);

const LEDGER_LABEL: Record<LedgerType, { text: string; tone: Tone }> = {
  PO_MASUK: { text: 'Stok masuk (PO)', tone: 'info' },
  JUAL_KELUAR: { text: 'Penjualan', tone: 'success' },
  RETUR_MASUK: { text: 'Retur layak jual', tone: 'success' },
  RETUR_RUSAK: { text: 'Retur rusak', tone: 'danger' },
  OPNAME_KOREKSI: { text: 'Koreksi opname', tone: 'warning' },
  WRITE_OFF: { text: 'Write-off', tone: 'danger' },
};

const ROLE_BADGE_TONE: Record<ActorRoleLabel, Tone> = {
  Pemilik: 'brand',
  Kasir: 'success',
  Gudang: 'warning',
};

const PAGE_SIZE = 100;
const TAB_PREFIX = 'stockcard';

function LedgerTab({ initialRefQuery }: { initialRefQuery?: string | undefined }) {
  const { state, productById } = useInventory();
  const [productId, setProductId] = useState('');
  const [type, setType] = useState<LedgerType | ''>('');
  const [roleFilter, setRoleFilter] = useState<ActorRoleLabel | ''>('');
  const [refQuery, setRefQuery] = useState(initialRefQuery ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);

  const filtered = useMemo(() => {
    const refNeedle = refQuery.trim().toLowerCase();
    return state.ledger
      .filter((entry) => {
        const entryRole: ActorRoleLabel = entry.actorRole ?? 'Pemilik';
        return (
          (productId === '' || entry.productId === productId) &&
          (type === '' || entry.type === type) &&
          (roleFilter === '' || entryRole === roleFilter) &&
          (refNeedle === '' || entry.referenceCode.toLowerCase().includes(refNeedle)) &&
          (from === '' || entry.businessDate >= from) &&
          (to === '' || entry.businessDate <= to)
        );
      })
      .toSorted((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id));
  }, [state.ledger, productId, type, roleFilter, refQuery, from, to]);

  const visible = filtered.slice(0, limit);

  function resetFilters() {
    setProductId('');
    setType('');
    setRoleFilter('');
    setRefQuery('');
    setFrom('');
    setTo('');
    setLimit(PAGE_SIZE);
  }

  const columns: readonly Column<LedgerEntry>[] = [
    { key: 'time', header: 'Waktu', cardRole: 'title', render: (entry) => formatDateTimeID(entry.timestamp) },
    {
      key: 'type',
      header: 'Jenis',
      render: (entry) => {
        const label = LEDGER_LABEL[entry.type];
        return <Badge tone={label.tone}>{label.text}</Badge>;
      },
    },
    {
      key: 'actor',
      header: 'Oleh / Peran',
      render: (entry) => {
        const role: ActorRoleLabel = entry.actorRole ?? 'Pemilik';
        return (
          <div className="flex flex-col items-end gap-0.5 md:items-start">
            <Badge tone={ROLE_BADGE_TONE[role]}>{role}</Badge>
            {entry.actorName ? <span className="text-[11px] text-[#5B5B73]">{entry.actorName}</span> : null}
          </div>
        );
      },
    },
    {
      key: 'product',
      header: 'Produk · batch',
      render: (entry) => (
        <span>
          <span className="font-semibold text-ink">
            {productById.get(entry.productId)?.name ?? entry.productId}
          </span>
          <span className="block text-xs text-[#5B5B73]">{entry.batchCode}</span>
        </span>
      ),
    },
    {
      key: 'delta',
      header: 'Mutasi',
      align: 'right',
      render: (entry) => (
        <span
          className={`font-bold ${
            entry.qtyDeltaBase > 0 ? 'text-mint-ink' : entry.qtyDeltaBase < 0 ? 'text-danger-ink' : 'text-[#5B5B73]'
          }`}
        >
          {entry.qtyDeltaBase > 0 ? `+${entry.qtyDeltaBase}` : entry.qtyDeltaBase}
        </span>
      ),
    },
    { key: 'balance', header: 'Saldo batch', align: 'right', render: (entry) => <span className="font-semibold text-ink">{entry.balanceAfterBatchBase}</span> },
    { key: 'ref', header: 'Referensi', render: (entry) => <span className="font-mono text-xs font-medium text-sidebar">{entry.referenceCode}</span> },
    { key: 'note', header: 'Catatan', render: (entry) => <span className="text-xs text-[#5B5B73]">{entry.note}</span> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Produk
            <select className="field-input" value={productId} onChange={(event) => setProductId(event.target.value)}>
              <option value="">Semua produk</option>
              {state.products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.sku} — {product.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Jenis mutasi
            <select
              className="field-input"
              value={type}
              onChange={(event) => setType(event.target.value as LedgerType | '')}
            >
              <option value="">Semua jenis</option>
              {(Object.keys(LEDGER_LABEL) as LedgerType[]).map((key) => (
                <option key={key} value={key}>
                  {LEDGER_LABEL[key].text}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Peran aktor
            <select
              className="field-input"
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value as ActorRoleLabel | '')}
            >
              <option value="">Semua peran</option>
              <option value="Pemilik">Pemilik</option>
              <option value="Kasir">Kasir</option>
              <option value="Gudang">Gudang</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Cari referensi
            <input
              type="search"
              className="field-input"
              value={refQuery}
              placeholder="INV- / PO- / OPN-"
              onChange={(event) => setRefQuery(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Dari tanggal
            <input
              type="date"
              className="field-input"
              value={from}
              max={to || undefined}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Sampai tanggal
            <input
              type="date"
              className="field-input"
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
        </div>

        <p role="status" className="mt-3 border-t border-[#EFEFF6] pt-2.5 text-xs font-medium text-[#5B5B73]">
          <strong className="text-ink">{filtered.length}</strong> mutasi ditemukan. Riwayat bersifat permanen dengan
          jejak audit peran otomatis (Pemilik, Kasir, Gudang).
        </p>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title="Tidak ada mutasi pada filter ini"
          description="Ubah SKU, peran, nomor referensi, atau rentang tanggal."
          action={<Button onClick={resetFilters}>Reset filter</Button>}
        />
      ) : (
        <>
          <ResponsiveTable
            caption="Kartu stok (ledger mutasi)"
            columns={columns}
            rows={visible}
            rowKey={(entry) => entry.id}
            maxHeightClass="max-h-[60dvh]"
          />
          {filtered.length > visible.length ? (
            <div>
              <Button onClick={() => setLimit((current) => current + PAGE_SIZE)}>
                Tampilkan {Math.min(PAGE_SIZE, filtered.length - visible.length)} mutasi lagi
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

const TABS = [
  { id: 'ledger', label: 'Riwayat Mutasi' },
  { id: 'batch', label: 'Stok Rusak / Kedaluwarsa' },
  { id: 'opname', label: 'Stock Opname' },
] as const;

const TAB_DESCRIPTIONS: Record<StockCardTab, string> = {
  ledger:
    'Catat dan lacak seluruh pergerakan stok masuk, penjualan, retur, dan penyesuaian secara permanen.',
  batch:
    'Pantau sisa tiap batch aktif serta bersihkan (write-off) batch rusak atau kedaluwarsa dari rak jual.',
  opname:
    'Cocokkan stok fisik gudang dengan catatan sistem; selisih stok wajib disertai alasan untuk audit.',
};

export function StockCard() {
  const { params } = useNav();
  const [tab, setTab] = useState<StockCardTab>(params.stockCardTab ?? 'ledger');
  return (
    <div className="flex flex-col">
      <Tabs
        tabs={TABS}
        value={tab}
        onChange={(id) =>
          setTab(id === 'batch' ? 'batch' : id === 'opname' ? 'opname' : 'ledger')
        }
        label="Bagian kartu stok"
        idPrefix={TAB_PREFIX}
        wrapOnMobile
      />
      <p className="mb-1 mt-2.5 text-xs font-medium text-[#5B5B73]">{TAB_DESCRIPTIONS[tab]}</p>
      <TabPanel idPrefix={TAB_PREFIX} id={tab}>
        {tab === 'ledger' ? (
          <PageTransition key="ledger-tab">
            <LedgerTab initialRefQuery={params.ledgerRefQuery} />
          </PageTransition>
        ) : null}
        {tab === 'batch' ? (
          <PageTransition key="batch-tab">
            <BatchTab />
          </PageTransition>
        ) : null}
        {tab === 'opname' ? (
          <Suspense fallback={<PageSkeleton label="Memuat Stock Opname…" />}>
            <PageTransition key="opname-tab">
              <StockOpnameTab />
            </PageTransition>
          </Suspense>
        ) : null}
      </TabPanel>
    </div>
  );
}
