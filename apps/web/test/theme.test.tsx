import { act, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInThisContext } from 'node:vm';
import { describe, expect, test } from 'vitest';
import { ThemeProvider, useTheme } from '../src/lib/theme.tsx';
import { setMedia } from './setup.ts';

function Probe() {
  const { theme, resolved, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="state">{`${theme}/${resolved}`}</span>
      <button
        onClick={() => {
          setTheme('dark');
        }}
      >
        dark
      </button>
      <button
        onClick={() => {
          setTheme('system');
        }}
      >
        system
      </button>
    </div>
  );
}

describe('theme', () => {
  test('theme persists and resolves system', () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('state').textContent).toBe('system/light');
    act(() => {
      screen.getByText('dark').click();
    });
    expect(localStorage.getItem('bidrix.theme')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    act(() => {
      screen.getByText('system').click();
    });
    act(() => {
      setMedia('(prefers-color-scheme: dark)', true);
    });
    expect(screen.getByTestId('state').textContent).toBe('system/dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  test('theme-init applies stored theme before render', () => {
    localStorage.setItem('bidrix.theme', 'dark');
    const src = readFileSync(resolve(__dirname, '../public/theme-init.js'), 'utf8');
    runInThisContext(src);
    expect(document.documentElement.dataset.theme).toBe('dark');
    localStorage.setItem('bidrix.theme', 'system');
    setMedia('(prefers-color-scheme: dark)', false);
    runInThisContext(src);
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
