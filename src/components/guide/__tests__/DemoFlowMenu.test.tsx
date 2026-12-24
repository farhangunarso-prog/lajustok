import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ROLE_MATRIX } from '../../../state/RoleContext.tsx';
import {
  DEMO_FLOW_STEPS,
  DemoFlowMenu,
  isDemoStepAllowed,
} from '../DemoFlowMenu.tsx';

describe('DemoFlowMenu — Alur Demo Interaktif', () => {
  it('menyediakan tepat 4 tahapan berurutan dengan target navigasi yang valid', () => {
    expect(DEMO_FLOW_STEPS).toHaveLength(4);
    expect(DEMO_FLOW_STEPS.map((s) => s.stepNumber)).toEqual([1, 2, 3, 4]);
    expect(DEMO_FLOW_STEPS.map((s) => s.actionLabel)).toEqual([
      'Buka Dashboard',
      'Buka Stok',
      'Buka POS',
      'Buka BI Copilot',
    ]);
    expect(DEMO_FLOW_STEPS.every((s) => s.description.includes('→'))).toBe(true);
    expect(DEMO_FLOW_STEPS[0]?.targetView).toBe('dashboard');
    expect(DEMO_FLOW_STEPS[1]?.targetView).toBe('stok-masuk');
    expect(DEMO_FLOW_STEPS[2]?.targetView).toBe('kasir');
    expect(DEMO_FLOW_STEPS[3]?.targetView).toBeUndefined();
  });

  it('menghormati permission role aktif (Pemilik, Kasir, Gudang)', () => {
    const ownerAllowed = DEMO_FLOW_STEPS.map((s) =>
      isDemoStepAllowed(s, ROLE_MATRIX.ADMIN.allowedViews),
    );
    const kasirAllowed = DEMO_FLOW_STEPS.map((s) =>
      isDemoStepAllowed(s, ROLE_MATRIX.KASIR.allowedViews),
    );
    const gudangAllowed = DEMO_FLOW_STEPS.map((s) =>
      isDemoStepAllowed(s, ROLE_MATRIX.GUDANG.allowedViews),
    );

    expect(ownerAllowed).toEqual([true, true, true, true]);
    expect(kasirAllowed).toEqual([true, false, true, true]);
    expect(gudangAllowed).toEqual([true, true, false, true]);
  });

  it('merender tombol Alur Demo dengan atribut aksesibilitas tertutup saat awal', () => {
    const html = renderToStaticMarkup(
      <DemoFlowMenu
        currentView="dashboard"
        allowedViews={ROLE_MATRIX.ADMIN.allowedViews}
        onNavigate={() => {}}
        onOpenCopilot={() => {}}
      />,
    );
    expect(html).toContain('aria-label="Alur Demo"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Alur Demo');
  });
});
