import { useDeferredValue, useMemo, useState } from 'react';
import { PackageSearch, Plus, Search } from 'lucide-react';
import { DEMO_SPLIT_BATCH_PRODUCT_ID } from '../../data/seedData.ts';
import { useInventory } from '../../state/InventoryContext.tsx';
import { useNav } from '../../state/NavContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import type { Product, ProductMetrics } from '../../types/inventory.ts';
import type { CatalogFilter } from '../../types/ui.ts';
import { formatDualUnit, formatRupiah } from '../../utils/format.ts';
import { isBatchSellable, toggleProductActive } from '../../utils/inventoryEngine.ts';
import { formatDaysOfInventory } from '../../utils/phase3Helpers.ts';
import { describeStock } from '../../utils/presentation.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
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
  { id: 'restock', label: 'Perlu restock' },
  { id: 'hampir-exp', label: 'Hampir kedaluwarsa' },
  { id: 'karantina', label: 'Ada karantina' },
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
        const compare = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), 'id-ID');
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
          <p className="font-medium text-slate-100">{row.product.name}</p>
          <p className="text-xs text-slate-400">{row.product.sku}</p>
          {row.isShowcase && row.sellableBatches >= 2 ? (
            <div className="mt-1">
              <Badge tone="brand">Demo split-batch FEFO · {row.sellableBatches} batch aktif</Badge>
            </div>
          ) : null}
        </div>
      ),
    },
    { key: 'category', header: 'Kategori', sortable: true, render: (row) => row.product.category },
    {
      key: 'stock',
      header: 'Stok layak jual',
      align: 'right',
      sortable: true,
      render: (row) => formatDualUnit(row.metric.availableStock, row.product),
    },
    {
      key: 'doi',
      header: 'Est. sisa hari',
      align: 'right',
      render: (row) => (
        <span className={row.metric.daysOfInventory === null ? 'text-xs text-slate-400' : 'font-medium text-slate-100'}>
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
        <span>
          {formatRupiah(row.product.retailPrice)} / {formatRupiah(row.product.wholesalePrice)}
          <span className="block text-xs text-slate-400">per {row.product.baseUnit}</span>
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
            {row.metric.expiringSoonStock > 0 ? <Badge tone="warning">Hampir kedaluwarsa</Badge> : null}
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
        <div className="flex flex-wrap gap-1">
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
      <div className="flex flex-wrap items-end gap-3">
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

      <div role="group" aria-label="Filter status" className="flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
            className={`min-h-11 rounded-full border px-4 text-sm font-medium transition-all duration-150 active:scale-[0.97] lg:min-h-9 ${
              filter === item.id
                ? 'border-indigo-400/50 bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-[0_4px_16px_-4px_rgb(99_102_241/0.6)]'
                : 'border-white/12 bg-white/[0.04] text-slate-300 hover:border-indigo-400/40 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <p role="status" className="text-sm text-slate-400">
        {rows.length} dari {state.products.length} SKU ditampilkan.
      </p>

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
              Reset pencarian & filter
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
