import { ArrowRight, Lock } from 'lucide-react';
import { useNav } from '../../state/NavContext.tsx';
import { useRole } from '../../state/RoleContext.tsx';
import { Button } from '../ui/Button.tsx';
import { Drawer } from '../ui/Modal.tsx';
import { DEMO_FLOW_STEPS, isDemoStepAllowed } from './DemoFlowMenu.tsx';

interface JudgeGuideDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpenCopilot?: () => void;
}

export function JudgeGuideDrawer({
  open,
  onClose,
  onOpenCopilot,
}: JudgeGuideDrawerProps) {
  const { view, navigate } = useNav();
  const { permissions } = useRole();

  return (
    <Drawer open={open} onClose={onClose} title="Jelajahi Fitur">
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {DEMO_FLOW_STEPS.map((step) => {
          const allowed = isDemoStepAllowed(step, permissions.allowedViews);
          const isActive = step.targetView === view;
          const numLabel = String(step.stepNumber).padStart(2, '0');
          return (
            <li
              key={step.id}
              className={`flex flex-col justify-between gap-3.5 rounded-2xl border p-4 transition-colors ${
                isActive
                  ? 'border-accent/40 bg-accent-soft/45'
                  : allowed
                    ? 'border-border bg-white'
                    : 'border-[#EFEFF6] bg-[#F6F6FA] opacity-75'
              }`}
            >
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-bold leading-snug text-ink">
                  <span
                    className={`mr-1.5 font-mono text-xs font-extrabold ${
                      isActive ? 'text-accent-accessible' : 'text-sidebar'
                    }`}
                  >
                    {numLabel}.
                  </span>
                  {step.title}
                </h3>
                <p className="text-xs leading-relaxed text-[#4B4B63]">
                  {step.description}
                </p>
              </div>
              <div>
                {allowed ? (
                  <Button
                    compact
                    onClick={() => {
                      onClose();
                      if (step.targetView) {
                        navigate(step.targetView);
                      } else {
                        onOpenCopilot?.();
                      }
                    }}
                    className="w-full justify-between"
                  >
                    <span>{step.actionLabel}</span>
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                  </Button>
                ) : (
                  <span className="inline-flex w-full items-center gap-1.5 rounded-lg bg-[#EAE9F2] px-2.5 py-2 text-xs font-semibold text-[#5B5B73]">
                    <Lock aria-hidden="true" className="size-3.5 shrink-0" />
                    {step.restrictedHint ?? 'Dibatasi'}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Drawer>
  );
}
