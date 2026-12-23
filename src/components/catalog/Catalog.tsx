import { useDeferredValue, useMemo, useState } from 'react';
import { PackageSearch, Plus, Search } from 'lucide-react';
import { DEMO_SPLIT_BATCH_PRODUCT_ID } from '../../data/seedData.ts';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { Product, ProductMetrics } from '../../types/inventory.ts';
import type { CatalogFilter } from '../../types/ui.ts';
import { formatDualUnit, formatInteger, formatRupiah } from '../../utils/format.ts';
import { isBatchSellable, toggleProductActive } from '../../utils/inventoryEngine.ts';
import { formatDaysOfInventory } from '../../utils/phase3Helpers.ts';
import { describeStock } from '../../utils/presentation.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { TextField } from '../ui/Fields.tsx';
import { ResponsiveTable } from '../ui/ResponsiveTable.tsx';
import type { Column, SortState } from '../ui/ResponsiveTable.tsx';
import { useToast } from '../ui/Toast.tsx';
import { BatchDetailModal } from './BatchDetailModal.tsx';
import { ProductFormModal } from './ProductFormModal.tsx';

interface CatalogRow {
  product: Product;
  metric: ProductMetrics;
  sellableBatches: number;
  isShowcase: boolean;
}

const FILTERS: readonly { id: CatalogFilter; label: string }[] = [
  { id: 'semua', label: 'Semua' },
  { id: 'restock', label: 'Menipis' },
  { id: 'hampir-exp', label: 'Hampir Kedaluwarsa' },
  { id: 'karantina', label: 'Karantina' },
  { id: 'nonaktif', label: 'Nonaktif' },
];

function sortValue(row: CatalogRow, key: string): string | number {
  switch (key) {
    case 'name':
      return row.product.name.toLowerCase();
    case 'category':
      return row.product.category.toLowerCase();
    case 'stock':
      return row.metric.availableStock;
    case 'price':
      return row.product.retailPrice;
    default:
      return 0;
  }
}

function matchesFilter(row: CatalogRow, filter: CatalogFilter): boolean {
  switch (filter) {
    case 'restock':
      return row.metric.isBelowReorderPoint;
    case 'hampir-exp':
      return row.metric.expiringSoonStock > 0;
    case 'karantina':
      return row.metric.quarantinedStock > 0;
    case 'nonaktif':
      return !row.product.isActive;
    default:
      return true;
  }
}

export function Catalog() {
  const { state, metrics, run } = useInventory();
  const { params } = useNav();
  const { permissions } = useRole();
  const { notify } = useToast();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<CatalogFilter>(params.catalogFilter ?? 'semua');
  const [sort, setSort] = useState<SortState | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [toggleTarget, setToggleTarget] = useState<Product | null>(null);

  function handleToggleActive(product: Product) {
    const result = run((current) => toggleProductActive(current, product.id));
    setToggleTarget(null);
    if (result.ok) {
      notify(
        'success',
        result.record.isActive
          ? `${result.record.name} diaktifkan kembali dan siap dijual di Kasir.`
          : `${result.record.name} dinonaktifkan. Riwayat batch & kartu stok tetap tersimpan aman.`,
      );
    } else {
      notify('error', result.errors[0]?.message ?? 'Gagal memperbarui status produk.');
    }
  }

  const rows = useMemo(() => {
    const sellableCount = new Map<string, number>();
    for (const batch of state.batches) {
      if (isBatchSellable(batch, state.referenceDate)) {
        sellableCount.set(batch.productId, (sellableCount.get(batch.productId) ?? 0) + 1);
      }
    }
    const needle = deferredQuery.trim().toLowerCase();
    const built: CatalogRow[] = [];
    for (const product of state.products) {
      const metric = metrics.byProduct.get(product.id);
      if (!metric) {
        continue;
      }
      const sellableBatches = sellableCount.get(product.id) ?? 0;
      const row: CatalogRow = {
        product,
        metric,
        sellableBatches,
        isShowcase: product.id === DEMO_SPLIT_BATCH_PRODUCT_ID,
      };
      const haystack = `${product.sku} ${product.name} ${product.category}`.toLowerCase();
      if ((needle === '' || haystack.includes(needle)) && matchesFilter(row, filter)) {
        built.push(row);
      }
    }
    if (sort) {
      const direction = sort.dir === 'asc' ? 1 : -1;
      return built.toSorted((a, b) => {
        const left = sortValue(a, sort.key);
        const right = sortValue(b, sort.key);
        const compare =
          typeof left === 'number' && typeof right === 'number'
            ? left - right
            : String(left).localeCompare(String(right), 'id-ID');
        return compare * direction;
      });
    }
    // Urutan awal: SKU demo split-batch FEFO paling atas, lalu alfabet.
    return built.toSorted(
      (a, b) =>
        Number(b.isShowcase) - Number(a.isShowcase) || a.product.name.localeCompare(b.product.name, 'id-ID'),
    );
  }, [state.products, state.batches, state.referenceDate, metrics, deferredQuery, filter, sort]);

  function toggleSort(key: string) {
    setSort((current) => {
      if (current?.key !== key) {
        return { key, dir: 'asc' };
      }
      return current.dir === 'asc' ? { key, dir: 'desc' } : null;
    });
  }

  function openForm(product: Product | null) {
    setEditing(product);
    setFormOpen(true);
  }

  const columns: readonly Column<CatalogRow>[] = [
    {
      key: 'name',
      header: 'Produk',
      sortable: true,
      cardRole: 'title',
      render: (row) => (
        <div>
          <p className="font-semibold text-ink">{row.product.name}</p>
          <p className="font-mono text-xs font-medium text-[#5B5B73]">{row.product.sku}</p>
          {row.isShowcase && row.sellableBatches >= 2 ? (
            <div className="mt-1">
              <Badge tone="brand">Demo split-batch FEFO · {row.sellableBatches} batch aktif</Badge>
            </div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Kategori',
      sortable: true,
      render: (row) => <span className="text-[#5B5B73]">{row.product.category}</span>,
    },
    {
      key: 'stock',
      header: 'Stok layak jual',
      align: 'right',
      sortable: true,
      render: (row) => (
        <span className="font-semibold text-ink">{formatDualUnit(row.metric.availableStock, row.product)}</span>
      ),
    },
    {
      key: 'doi',
      header: 'Est. sisa hari',
      align: 'right',
      render: (row) => (
        <span className={row.metric.daysOfInventory === null ? 'text-xs text-[#5B5B73]' : 'font-semibold text-ink'}>
          {formatDaysOfInventory(row.metric.daysOfInventory)}
        </span>
      ),
    },
    {
      key: 'price',
      header: 'Harga eceran / grosir',
      align: 'right',
      sortable: true,
      render: (row) => (
        <span className="tabular-nums">
          <span className="font-semibold text-ink">
            {formatRupiah(row.product.retailPrice)}
          </span>{' '}
          <span className="text-[#5B5B73]">/ {formatRupiah(row.product.wholesalePrice)}</span>
          <span className="block text-xs text-[#5B5B73]">per {row.product.baseUnit}</span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const status = describeStock(row.product, row.metric);
        return (
          <div className="flex flex-wrap justify-end gap-1 md:justify-start">
            <Badge tone={status.tone}>{status.text}</Badge>
            {row.metric.expiringSoonStock > 0 ? <Badge tone="warning">Hampir Kedaluwarsa</Badge> : null}
            {row.metric.quarantinedStock > 0 ? <Badge tone="danger">Karantina</Badge> : null}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Aksi',
      cardRole: 'actions',
      render: (row) => (
        <div className="flex flex-wrap gap-1.5">
          <Button compact onClick={() => setDetailId(row.product.id)} aria-label={`Rincian batch ${row.product.name}`}>
            Rincian batch
          </Button>
          {permissions.canManageCatalog ? (
            <>
              <Button compact onClick={() => openForm(row.product)} aria-label={`Ubah ${row.product.name}`}>
                Ubah
              </Button>
              <Button
                compact
                variant={row.product.isActive ? 'secondary' : 'primary'}
                onClick={() =>
                  row.product.isActive ? setToggleTarget(row.product) : handleToggleActive(row.product)
                }
                aria-label={`${row.product.isActive ? 'Nonaktifkan' : 'Aktifkan'} ${row.product.name}`}
              >
                {row.product.isActive ? 'Nonaktifkan' : 'Aktifkan'}
              </Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1 sm:max-w-md">
            <TextField
              label="Cari SKU, nama, atau kategori"
              type="search"
              value={query}
              placeholder="Contoh: kopi, SUS-UHT, sirup"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {permissions.canManageCatalog ? (
            <Button variant="primary" onClick={() => openForm(null)}>
              <Plus aria-hidden="true" className="size-4" />
              Tambah SKU
            </Button>
          ) : (
            <Badge tone="neutral">Mode Baca Saja (Kasir)</Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EFEFF6] pt-3">
          <div role="group" aria-label="Filter status" className="flex flex-wrap gap-2">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
                className={`min-h-11 cursor-pointer rounded-full border px-4 text-sm font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] lg:min-h-9 ${
                  filter === item.id
                    ? 'border-sidebar bg-sidebar text-white shadow-[0_4px_14px_-4px_rgb(33_29_73/0.45)]'
                    : 'border-border bg-[#FAFAFE] text-[#5B5B73] hover:border-[#C5C1DE] hover:bg-surface-subtle hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <p role="status" className="text-xs font-medium text-[#5B5B73]">
            Menampilkan <strong className="text-ink">{formatInteger(rows.length)}</strong> dari{' '}
            <strong className="text-ink">{formatInteger(state.products.length)}</strong> SKU
          </p>
        </div>
      </Card>

      {rows.length === 0 ? (
        <EmptyState
          icon={filter === 'semua' && query === '' ? PackageSearch : Search}
          title="Tidak ada SKU yang cocok"
          description="Ubah kata kunci pencarian atau hapus filter status untuk melihat semua produk."
          action={
            <Button
              onClick={() => {
                setQuery('');
                setFilter('semua');
              }}
            >
              Reset pencarian &amp; filter
            </Button>
          }
        />
      ) : (
        <ResponsiveTable
          caption="Daftar katalog produk"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.product.id}
          sort={sort}
          onSort={toggleSort}
        />
      )}

      <ProductFormModal open={formOpen} product={editing} onClose={() => setFormOpen(false)} />
      <BatchDetailModal productId={detailId} onClose={() => setDetailId(null)} />
      <ConfirmDialog
        open={toggleTarget !== null}
        title="Nonaktifkan produk ini?"
        message={
          toggleTarget
            ? `Produk "${toggleTarget.name}" (${toggleTarget.sku}) tidak akan muncul di pencarian Kasir, namun seluruh riwayat batch, transaksi, dan Kartu Stok tetap tersimpan permanen.`
            : ''
        }
        confirmLabel="Ya, nonaktifkan"
        tone="danger"
        onConfirm={() => {
          if (toggleTarget) {
            handleToggleActive(toggleTarget);
          }
        }}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
