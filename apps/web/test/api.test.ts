import { afterEach, describe, expect, test, vi } from 'vitest';
import { api, ApiError, resetCsrf } from '../src/lib/api.ts';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function clearCookie() {
  document.cookie = 'bx_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

afterEach(() => {
  clearCookie();
  resetCsrf();
});

describe('api client', () => {
  test('api sends csrf header on mutations', async () => {
    document.cookie = 'bx_csrf=abc; path=/';
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(json(200, { ok: true })));
    vi.stubGlobal('fetch', fetchMock);
    await api.post('/api/rooms', { a: 1 });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/rooms');
    expect(new Headers(init?.headers).get('x-bidrix-csrf')).toBe('abc');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.body).toBe('{"a":1}');
  });

  test('api fetches a csrf token when the cookie is missing', async () => {
    clearCookie();
    const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
      Promise.resolve(
        url === '/api/session/csrf' ? json(200, { token: 'zzz' }) : new Response(null, { status: 204 }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    await api.del('/api/rooms/1');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/session/csrf');
    expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get('x-bidrix-csrf')).toBe('zzz');
  });

  test('get requests send no csrf header', async () => {
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(json(200, { x: 1 })));
    vi.stubGlobal('fetch', fetchMock);
    expect(await api.get<{ x: number }>('/api/instance')).toEqual({ x: 1 });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).has('x-bidrix-csrf')).toBe(false);
  });

  test('api maps error body to ApiError', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        json(409, {
          error: {
            code: 'NAME_TAKEN',
            message: 'Name vergeben',
            requestId: 'r1',
            details: [{ path: 'name', message: 'taken' }],
          },
        }),
      ),
    );
    const err = await api.get('/api/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      code: 'NAME_TAKEN',
      status: 409,
      message: 'Name vergeben',
      details: [{ path: 'name', message: 'taken' }],
    });
  });

  test('network failure becomes NETWORK ApiError', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(api.get('/api/x')).rejects.toMatchObject({ code: 'NETWORK', status: 0 });
  });
});
