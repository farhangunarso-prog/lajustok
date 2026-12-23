import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode | undefined;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-4 py-8 text-center">
      <div className="mb-1 flex size-12 items-center justify-center rounded-2xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-300">
        <Icon aria-hidden="true" className="size-6" />
      </div>
      <p className="text-sm font-semibold text-slate-100">{title}</p>
      <p className="max-w-sm text-sm text-slate-400">{description}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
