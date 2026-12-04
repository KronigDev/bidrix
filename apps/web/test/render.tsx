import { QueryClient } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { Providers } from '../src/app/providers.tsx';
import { routes } from '../src/app/router.tsx';
import { SocketFactoryProvider } from '../src/lib/socket-context.tsx';
import type { SocketFactory } from '../src/lib/socket.ts';
import { FakeSocket } from './fake-socket.ts';

/** Rendert die ganze App an einer Route; jeder Test bekommt einen frischen Query-Cache. */
export function renderApp(
  path: string,
  socket: SocketFactory = () => new FakeSocket(),
): RenderResult & { router: ReturnType<typeof createMemoryRouter>; client: QueryClient } {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const utils = render(
    <Providers client={client}>
      <SocketFactoryProvider factory={socket}>
        <RouterProvider router={router} />
      </SocketFactoryProvider>
    </Providers>,
  );
  return { ...utils, router, client };
}

type Reply = [number, unknown] | ((body: unknown) => [number, unknown]);

/** Fetch-Stub: Schlüssel `"GET /api/x"` bzw. `"POST /api/x"`; protokolliert alle Aufrufe. */
export function stubFetch(routes: Record<string, Reply>) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  document.cookie = 'bx_csrf=test-csrf; path=/';
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    const r = routes[`${method} ${url}`];
    const [status, payload] =
      typeof r === 'function'
        ? r(body)
        : (r ?? [404, { error: { code: 'NOT_FOUND', message: 'nf', requestId: 'r' } }]);
    if (status === 204) return Promise.resolve(new Response(null, { status }));
    return Promise.resolve(
      new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } }),
    );
  });
  return calls;
}

export const INSTANCE = {
  setupRequired: false,
  version: '1.0.0',
  authorName: 'Jane Doe',
  authorUrl: 'https://example.org',
  repositoryUrl: 'https://github.com/niklask52t/bidrix',
};
export const UNAUTH: [number, unknown] = [
  401,
  { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } },
];
export const err = (status: number, code: string): [number, unknown] => [
  status,
  { error: { code, message: code, requestId: 'r' } },
];
