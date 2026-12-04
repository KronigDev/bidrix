import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { App } from '../src/app/App.tsx';

test('renders the app shell', async () => {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })),
  );
  render(<App />);
  expect(await screen.findByRole('main')).toBeTruthy();
});
