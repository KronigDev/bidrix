import { Tooltip as RTooltip } from 'radix-ui';
import type { ReactNode } from 'react';

export const TooltipProvider = ({ children }: { children: ReactNode }) => (
  <RTooltip.Provider delayDuration={400} skipDelayDuration={300}>
    {children}
  </RTooltip.Provider>
);

export function Tooltip({
  content,
  children,
  side = 'top',
}: {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
}) {
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          side={side}
          sideOffset={6}
          className="z-[70] origin-(--radix-tooltip-content-transform-origin) rounded-sm bg-ink px-2 py-1 text-xs font-medium text-bg shadow-pop transition-[opacity,scale] duration-(--lx-dur-fast) ease-out starting:scale-[0.97] starting:opacity-0"
        >
          {content}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
