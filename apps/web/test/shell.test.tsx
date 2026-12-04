import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { renderApp } from './render.tsx';

function stubApi(routes: Record<string, [number, unknown]>) {
  vi.stubGlobal('fetch', (url: string) => {
    const hit = routes[url];
    const [status, body] = hit ?? [404, { error: { code: 'NOT_FOUND', message: 'nf', requestId: 'r' } }];
    return Promise.resolve(
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
    );
  });
}

const INSTANCE = {
  setupRequired: false,
  version: '1.0.0',
  authorName: 'Jane Doe',
  authorUrl: 'https://example.org',
  repositoryUrl: 'https://github.com/niklask52t/bidrix',
};

describe('app shell', () => {
  test('unknown route shows not found page', async () => {
    stubApi({ '/api/instance': [200, INSTANCE] });
    renderApp('/gibt-es-nicht');
    expect(await screen.findByRole('heading', { name: 'Seite nicht gefunden' })).toBeTruthy();
  });

  test('protected route redirects to login', async () => {
    stubApi({
      '/api/instance': [200, INSTANCE],
      '/api/auth/me': [401, { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } }],
    });
    const { router } = renderApp('/app/sets');
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(router.state.location.search).toContain('next=%2Fapp%2Fsets');
  });

  test('about dialog shows instance data', async () => {
    const user = userEvent.setup();
    stubApi({ '/api/instance': [200, INSTANCE] });
    renderApp('/gibt-es-nicht');
    await user.click(await screen.findByRole('button', { name: 'Über Bidrix' }));
    const dialog = await screen.findByRole('dialog');
    const d = within(dialog);
    expect(d.getByText('1.0.0')).toBeTruthy();
    expect(d.getByRole('link', { name: /^Jane Doe/u }).getAttribute('href')).toBe('https://example.org/');
    expect(d.getByRole('link', { name: /^github\.com\/niklask52t\/bidrix/u }).getAttribute('href')).toBe(
      'https://github.com/niklask52t/bidrix',
    );
    expect(d.getByRole('button', { name: 'MIT-Lizenz' })).toBeTruthy();
  });

  test('language switch changes texts and persists', async () => {
    const user = userEvent.setup();
    stubApi({ '/api/instance': [200, INSTANCE] });
    renderApp('/gibt-es-nicht');
    await screen.findByRole('heading', { name: 'Seite nicht gefunden' });
    await user.click(screen.getByRole('button', { name: /English/u }));
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
    expect(localStorage.getItem('bidrix.lang')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
