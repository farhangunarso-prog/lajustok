import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right' | undefined;
  sortable?: boolean | undefined;
  /** Peran kolom pada tampilan kartu mobile. */
  cardRole?: 'title' | 'actions' | undefined;
}

export interface SortState {
  key: string;
  dir: 'asc' | 'desc';
}

interface ResponsiveTableProps<T> {
  caption: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  sort?: SortState | null | undefined;
  onSort?: ((key: string) => void) | undefined;
  /** Kelas tinggi maksimum area tabel desktop (header tetap sticky). */
  maxHeightClass?: string | undefined;
}

/** Desktop (>= 768px): tabel enterprise terang dengan header sticky. Mobile: daftar kartu terstruktur. */
export function ResponsiveTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  sort,
  onSort,
  maxHeightClass = 'max-h-[65dvh]',
}: ResponsiveTableProps<T>) {
  const titleColumn = columns.find((column) => column.cardRole === 'title') ?? columns[0];
  const actionColumn = columns.find((column) => column.cardRole === 'actions');
  const detailColumns = columns.filter((column) => column !== titleColumn && column !== actionColumn);

  return (
    <>
      <div
        className={`hidden overflow-auto rounded-2xl border border-border bg-white shadow-[0_1px_2px_rgb(23_20_50/0.04)] md:block ${maxHeightClass}`}
      >
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 z-10 bg-[#F4F3F9] shadow-[0_1px_0_#E8E7F0]">
            <tr>
              {columns.map((column) => {
                const active = sort?.key === column.key;
                const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined;
                const SortIcon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={column.sortable ? (ariaSort ?? 'none') : undefined}
                    className={`px-3.5 py-2.5 text-xs font-semibold tracking-wide text-[#5B5B73] ${
                      column.align === 'right' ? 'text-right' : 'text-left'
                    }`}
                  >
                    {column.sortable && onSort ? (
                      <button
                        type="button"
                        onClick={() => onSort(column.key)}
                        className={`-mx-2 inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg px-2 tracking-wide transition-colors hover:bg-[#E8E6F2] hover:text-ink ${
                          column.align === 'right' ? 'flex-row-reverse' : ''
                        } ${active ? 'font-bold text-accent-accessible' : ''}`}
                      >
                        {column.header}
                        <SortIcon aria-hidden="true" className="size-3.5" />
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFEFF6]">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className="align-top text-ink transition-colors duration-150 hover:bg-surface-hover"
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-3.5 py-3 ${column.align === 'right' ? 'text-right tabular-nums' : 'text-left'}`}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="grid gap-3 md:hidden" aria-label={caption}>
        {rows.map((row) => (
          <li
            key={rowKey(row)}
            className="enterprise-card rounded-2xl p-3.5"
          >
            {titleColumn ? <div className="mb-2 text-sm font-semibold text-ink">{titleColumn.render(row)}</div> : null}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
              {detailColumns.map((column) => (
                <div key={column.key} className="contents">
                  <dt className="text-[#5B5B73]">{column.header}</dt>
                  <dd className="min-w-0 wrap-break-word text-right tabular-nums text-ink">
                    {column.render(row)}
                  </dd>
                </div>
              ))}
            </dl>
            {actionColumn ? (
              <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-[#EFEFF6] pt-2.5">
                {actionColumn.render(row)}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}
