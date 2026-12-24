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
  wrapOnMobile?: boolean;
}

/**
 * Pola Tabs APG ringan berbasis transisi CSS dengan kontras terang-enterprise.
 * `aria-controls` hanya dipasang pada tab aktif agar tidak pernah menunjuk ke ID panel yang tidak ter-render.
 */
export function Tabs({ tabs, value, onChange, label, idPrefix, wrapOnMobile = false }: TabsProps) {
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
      className={`gap-1 rounded-2xl border border-border bg-[#EFEEF6] p-1 ${
        wrapOnMobile
          ? 'flex w-full flex-wrap sm:inline-flex sm:w-fit sm:max-w-full sm:flex-nowrap sm:overflow-x-auto'
          : 'inline-flex w-fit max-w-full overflow-x-auto'
      }`}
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
            className={`relative min-h-11 cursor-pointer rounded-xl text-sm font-semibold transition-[background-color,color,box-shadow] duration-150 ${
              wrapOnMobile
                ? 'flex-auto whitespace-normal px-3 py-2 text-center leading-snug sm:flex-none sm:whitespace-nowrap sm:px-4 sm:py-0'
                : 'whitespace-nowrap px-4'
            } ${
              selected
                ? 'bg-white text-sidebar shadow-[0_2px_8px_-2px_rgb(33_29_73/0.14)] ring-1 ring-[#E8E7F0]'
                : 'text-[#5B5B73] hover:text-ink'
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
