import { ChevronDown } from 'lucide-react';
import type { Ref, SelectHTMLAttributes } from 'react';
import { cx } from './cx.ts';
import { inputClass } from './Input.tsx';

export interface SelectOption {
  value: string;
  label: string;
}

/** Natives Select: beste Tastatur- und Mobilbedienung, Optik über Token. */
export function Select({
  options,
  className,
  ref,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { options: SelectOption[]; ref?: Ref<HTMLSelectElement> }) {
  return (
    <div className={cx('relative', className)}>
      <select ref={ref} className={cx(inputClass, 'h-10 appearance-none pr-9')} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        strokeWidth={1.5}
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted"
      />
    </div>
  );
}
