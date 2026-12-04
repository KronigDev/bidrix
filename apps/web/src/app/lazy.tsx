import { lazy, Suspense, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Spinner } from '../ui/index.ts';

/** Platzhalter, solange der Chunk eines Bereichs lädt. */
function RouteFallback() {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-[40dvh] place-items-center text-muted" role="status">
      <Spinner className="size-6" label={t('common.loading')} />
    </div>
  );
}

const preloaders: (() => Promise<void>)[] = [];

/**
 * Lädt eine Seite aus einem Bereichsmodul (eigener Chunk) erst bei Bedarf. Alle Seiten eines Bereichs teilen sich
 * denselben Import und damit denselben Chunk. Ist das Modul schon geladen (z. B. per `preloadPages`), rendert die
 * Seite ohne Zwischenzustand: React.lazy akzeptiert ein synchron erfülltes Thenable.
 */
export function lazyPage<M extends Record<K, ComponentType>, K extends keyof M>(
  load: () => Promise<M>,
  name: K,
): ComponentType {
  let loaded: { default: ComponentType } | undefined;
  const fetchPage = async () => {
    loaded ??= { default: (await load())[name] };
    return loaded;
  };
  preloaders.push(async () => {
    await fetchPage();
  });
  const Page = lazy(() => {
    if (!loaded) return fetchPage();
    const ready = loaded;
    const settled: PromiseLike<{ default: ComponentType }> = {
      then: (onFulfilled) => {
        onFulfilled?.(ready);
        return settled as never;
      },
    };
    return settled as Promise<{ default: ComponentType }>;
  });
  return function LazyPage() {
    return (
      <Suspense fallback={<RouteFallback />}>
        <Page />
      </Suspense>
    );
  };
}

/** Lädt alle Bereiche vorab (Tests; optional nach dem ersten Rendern). */
export async function preloadPages(): Promise<void> {
  await Promise.all(preloaders.map((p) => p()));
}
