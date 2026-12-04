import { screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { INSTANCE, renderApp, stubFetch, UNAUTH } from './render.tsx';

describe('accessible names (axe findings)', () => {
  test('language buttons keep their visible text in the accessible name (WCAG 2.5.3)', async () => {
    stubFetch({ 'GET /api/instance': [200, INSTANCE], 'GET /api/auth/me': UNAUTH });
    renderApp('/');
    const de = await screen.findByRole('button', { name: /^DE\b/u });
    expect(de.getAttribute('aria-pressed')).not.toBeNull();
    expect(screen.getByRole('button', { name: /^EN\b/u })).toBeTruthy();
  });

  test('no repository link without a repository url', async () => {
    stubFetch({ 'GET /api/instance': [200, { ...INSTANCE, repositoryUrl: '' }], 'GET /api/auth/me': UNAUTH });
    renderApp('/');
    await screen.findByText(`v${INSTANCE.version}`);
    for (const a of document.querySelectorAll('a')) expect(a.getAttribute('href')).not.toBe('');
  });
});
