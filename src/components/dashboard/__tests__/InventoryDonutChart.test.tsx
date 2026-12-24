import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ROLE_MATRIX } from '../../../state/RoleContext.tsx';
import { InventoryDonutChart } from '../InventoryDonutChart.tsx';

const SLICES = [
  { category: 'Kopi & Teh', value: 6_330_000, skuCount: 4 },
  { category: 'Susu & Dairy', value: 5_100_000, skuCount: 5 },
  { category: 'Sirup & Pemanis', value: 4_434_600, skuCount: 5 },
] as const;
const TOTAL_VALUE = 15_864_600;

describe('InventoryDonutChart RBAC accessibility & value protection', () => {
  it('Pemilik (canViewCogs: true) tetap melihat total & nominal nilai persediaan di aria-label dan label tengah', () => {
    const html = renderToStaticMarkup(
      <InventoryDonutChart
        slices={SLICES}
        totalValue={TOTAL_VALUE}
        showValues={ROLE_MATRIX.ADMIN.canViewCogs}
      />,
    );
    expect(html).toContain('aria-label="Komposisi nilai persediaan total Rp15.864.600:');
    expect(html).toContain('Kopi &amp; Teh 40% (Rp6.330.000)');
    expect(html).toContain('Total Stok');
  });

  it('Kasir (canViewCogs: false) tidak membocorkan nominal nilai persediaan pada aria-label maupun tampilan grafik', () => {
    const html = renderToStaticMarkup(
      <InventoryDonutChart
        slices={SLICES}
        totalValue={TOTAL_VALUE}
        showValues={ROLE_MATRIX.KASIR.canViewCogs}
      />,
    );
    expect(html).not.toMatch(/Rp\s?\d/);
    expect(html).not.toContain('15.864.600');
    expect(html).not.toContain('6.330.000');
    expect(html).toContain('aria-label="Komposisi kategori persediaan (14 SKU aktif):');
    expect(html).toContain('14 SKU');
  });

  it('Gudang (canViewCogs: false) tidak membocorkan nominal nilai persediaan pada aria-label maupun tampilan grafik', () => {
    const html = renderToStaticMarkup(
      <InventoryDonutChart
        slices={SLICES}
        totalValue={TOTAL_VALUE}
        showValues={ROLE_MATRIX.GUDANG.canViewCogs}
      />,
    );
    expect(html).not.toMatch(/Rp\s?\d/);
    expect(html).not.toContain('15.864.600');
    expect(html).not.toContain('5.100.000');
    expect(html).toContain('aria-label="Komposisi kategori persediaan (14 SKU aktif):');
    expect(html).toContain('SKU Aktif');
  });
});
