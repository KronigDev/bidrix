import type { InputHTMLAttributes, Ref, TextareaHTMLAttributes } from 'react';
import { cx } from './cx.ts';

export const inputClass = cx(
  // text-base: 16 px verhindert den Auto-Zoom von iOS beim Fokussieren.
  'w-full rounded-sm border border-state bg-surface px-3 text-base text-ink placeholder:text-faint',
  'transition-[border-color,box-shadow] duration-(--lx-dur-fast) hover:border-ink/70',
  'focus-visible:border-accent',
  'aria-invalid:border-danger disabled:cursor-not-allowed disabled:opacity-60',
);

export function Input({
  className,
  ref,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} className={cx(inputClass, 'h-10', className)} {...rest} />;
}

export function Textarea({
  className,
  ref,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return (
    <textarea ref={ref} className={cx(inputClass, 'min-h-24 py-2 leading-relaxed', className)} {...rest} />
  );
}
