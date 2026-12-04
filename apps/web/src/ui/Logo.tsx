import { cx } from './cx.ts';

/** Logo aus den generierten Markenassets; Variante folgt dem Theme per CSS. */
export function Logo({ className, alt = 'Bidrix' }: { className?: string; alt?: string }) {
  return (
    <span className={cx('inline-flex', className)}>
      <img src="/brand/logo-light.svg" alt={alt} className="h-full w-auto dark:hidden" />
      <img src="/brand/logo-dark.svg" alt={alt} className="hidden h-full w-auto dark:block" />
    </span>
  );
}

export function LogoMark({ className }: { className?: string }) {
  return <img src="/brand/icon.svg" alt="" aria-hidden className={className} />;
}
