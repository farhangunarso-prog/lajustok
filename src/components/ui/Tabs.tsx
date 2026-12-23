import { useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

export interface TabItem {
  id: string;
  label: string;
}

export function tabIds(idPrefix: string, id: string) {
  return { tab: `${idPrefix}-tab-${id}`, panel: `${idPrefix}-panel-${id}` };
}

interface TabsProps {
  tabs: readonly TabItem[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  idPrefix: string;
}

/**
 * Pola Tabs APG ringan berbasis transisi CSS.
 * `aria-controls` hanya dipasang pada tab aktif agar tidak pernah menunjuk ke ID panel yang tidak ter-render.
 */
export function Tabs({ tabs, value, onChange, label, idPrefix }: TabsProps) {
  const refs = useRef(new Map<string, HTMLButtonElement>());

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === value);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const target = tabs[next];
    if (target) {
      onChange(target.id);
      refs.current.get(target.id)?.focus();
    }
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="inline-flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#131726]/95 p-1"
    >
      {tabs.map((tab) => {
        const selected = tab.id === value;
        const ids = tabIds(idPrefix, tab.id);
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={ids.tab}
            aria-selected={selected}
            aria-controls={selected ? ids.panel : undefined}
            tabIndex={selected ? 0 : -1}
            ref={(element) => {
              if (element) {
                refs.current.set(tab.id, element);
              } else {
                refs.current.delete(tab.id);
              }
            }}
            onClick={() => onChange(tab.id)}
            className={`relative min-h-11 whitespace-nowrap rounded-xl px-4 text-sm font-medium transition-colors duration-150 ${
              selected
                ? 'border border-indigo-400/40 bg-gradient-to-r from-indigo-500/35 to-violet-500/30 text-white shadow-[0_0_20px_-6px_rgb(99_102_241/0.55)]'
                : 'border border-transparent text-slate-300 hover:text-white'
            }`}
          >
            <span className="relative z-10">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ idPrefix, id, children }: { idPrefix: string; id: string; children: ReactNode }) {
  const ids = tabIds(idPrefix, id);
  return (
    <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab} className="pt-4">
      {children}
    </div>
  );
}
