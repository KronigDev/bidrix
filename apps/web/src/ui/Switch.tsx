import { Switch as RSwitch } from 'radix-ui';
import { useId, type ReactNode } from 'react';

interface SwitchProps {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

export function Switch({ checked, onCheckedChange, label, hint, disabled }: SwitchProps) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-0.5">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        {hint ? <p className="text-[0.8125rem] text-muted">{hint}</p> : null}
      </div>
      <RSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        className="relative h-6 w-10 shrink-0 rounded-full border border-state bg-surface-2 transition-colors duration-(--lx-dur-fast) data-[state=checked]:border-accent data-[state=checked]:bg-accent disabled:opacity-50"
      >
        <RSwitch.Thumb className="block size-4.5 translate-x-0.5 rounded-full bg-state data-[state=checked]:bg-white shadow-plate transition-[translate,background-color] duration-(--lx-dur-fast) ease-out data-[state=checked]:translate-x-[1.125rem]" />
      </RSwitch.Root>
    </div>
  );
}
