/**
 * Barrierefreiheit und Layout-Grenzfälle (§24, §33): axe mit WCAG-2.2-AA-Regeln auf allen Hauptansichten in hellem
 * und dunklem Theme, kein horizontaler Überlauf bei 375 px, sichtbarer Fokus und vollständiger Tastaturweg zum
 * Beitritt. Grenzfälle: 12 Spieler mit langen Namen, lange Frage, 30 Listeneinträge.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startStack, type Stack } from '../apps/web/scripts/stack.ts';
import { HttpClient, LiveClient } from '../scripts/load/client.ts';
import { hostCommand, setFile } from './helpers.ts';

const PW = 'barrierefrei-e2e-2026';
const LONG_PROMPT =
  'Nenne alle erfundenen Monde des Planeten Xylarion, sortiert nach ihrer Entfernung zum Planeten, beginnend mit dem innersten, und achte auf die exakte Schreibweise';
const NAMES = [
  'Maximiliane-Theresia Hohenzoll',
  'Bartholomäus Wolkenschieber',
  'Anna',
  'Ben',
  'Cem',
  'Dora',
  'Emil',
  'Fatma',
  'Greta',
  'Hugo',
  'Ilse',
  'Jonas',
];

let stack: Stack;
let mod: HttpClient;
let room: { id: string; code: string; displayToken: string; spectatorToken: string };
let player: HttpClient;
let setId = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  stack = await startStack({ port: 8098 });
  mod = new HttpClient(stack.origin, stack.origin);
  await mod.request('POST', '/api/setup', { token: stack.setupToken, username: 'admin', password: PW });
  await mod.request('POST', '/api/auth/login', { username: 'admin', password: PW });
  const file = setFile();
  file.questions[0] = { ...file.questions[0], prompt: LONG_PROMPT } as (typeof file.questions)[0];
  setId = (await mod.request<{ id: string }>('POST', '/api/question-sets/import/json', file)).id;
  await mod.request('POST', `/api/question-sets/${setId}/publish`);
  const created = await mod.request<{ room: { id: string; code: string } }>('POST', '/api/rooms', {
    name: 'Barrierefreiheit',
    questionSetId: setId,
    spectatorsEnabled: true,
    config: { rounds: 1 },
  });
  const detail = await mod.request<{ room: { displayToken: string; spectatorToken: string } }>(
    'GET',
    `/api/rooms/${created.room.id}`,
  );
  room = { ...created.room, ...detail.room };
  for (const [i, name] of NAMES.entries()) {
    const p = new HttpClient(stack.origin, stack.origin, `10.9.0.${String(i + 1)}`);
    await p.request('POST', `/api/join/${room.code}`, { name, avatarSeed: name });
    if (i === 0) player = p;
  }
});

test.afterAll(async () => {
  await stack.stop();
});

const THEMES = ['light', 'dark'] as const;

async function open(browser: Browser, path: string, theme: string, cookies: HttpClient | null, width = 1440) {
  const ctx = await browser.newContext({
    baseURL: stack.origin,
    locale: 'de-DE',
    viewport: { width, height: width < 500 ? 812 : 900 },
  });
  await ctx.addInitScript((t) => {
    localStorage.setItem('bidrix.theme', t);
  }, theme);
  if (cookies) {
    const url = new URL(stack.origin);
    await ctx.addCookies(
      cookies
        .cookieHeader()
        .split('; ')
        .filter(Boolean)
        .map((c) => {
          const [name, ...v] = c.split('=');
          return { name: name ?? '', value: v.join('='), domain: url.hostname, path: '/' };
        }),
    );
  }
  const page = await ctx.newPage();
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  return page;
}

async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = r.violations.map(
    (v) =>
      `${v.id} (${v.impact ?? '?'}): ${v.nodes
        .map((n) => n.target.join(' '))
        .slice(0, 3)
        .join(' | ')}`,
  );
  expect(summary, `axe-Verstöße auf ${label}`).toEqual([]);
}

async function noOverflow(page: Page, label: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  // Verursacher: Elemente, die rechts über den Viewport ragen und von keinem Scroll-Container eingefangen werden.
  const culprits =
    over > 0
      ? await page.evaluate(() =>
          [...document.querySelectorAll('body *')]
            .filter((e) => {
              if (e.getBoundingClientRect().right <= window.innerWidth + 1) return false;
              for (let a = e.parentElement; a && a !== document.body; a = a.parentElement)
                if (getComputedStyle(a).overflowX !== 'visible') return false;
              return true;
            })
            .slice(-4)
            .map(
              (e) =>
                `${e.tagName}.${(e.getAttribute('class') ?? '').slice(0, 60)} «${e.textContent.slice(0, 30)}»`,
            ),
        )
      : [];
  expect(over, `horizontaler Überlauf auf ${label}: ${culprits.join(' | ')}`).toBeLessThanOrEqual(0);
}

const pages = () => [
  { label: 'Start', path: '/', auth: null },
  { label: 'Beitreten', path: `/join/${room.code}`, auth: null },
  { label: 'Anmelden', path: '/login', auth: null },
  { label: 'Übersicht', path: '/app', auth: mod },
  { label: 'Fragensets', path: '/app/sets', auth: mod },
  { label: 'Set-Details', path: `/app/sets/${setId}`, auth: mod },
  { label: 'Set-Editor', path: `/app/sets/${setId}/edit`, auth: mod },
  { label: 'Verlauf', path: '/app/history', auth: mod },
  { label: 'Einstellungen', path: '/app/settings', auth: mod },
  { label: 'Verwaltung', path: '/app/admin', auth: mod },
  { label: 'Lobby (Regie)', path: `/app/rooms/${room.id}`, auth: mod },
  { label: 'Lobby (Spieler)', path: `/play/${room.id}`, auth: player },
  { label: 'Präsentation', path: `/display/${room.displayToken}`, auth: null },
  { label: 'Zuschauer', path: `/watch/${room.spectatorToken}`, auth: null },
];

for (const theme of THEMES) {
  test(`axe ohne Verstöße vor Spielbeginn (${theme})`, async ({ browser }) => {
    for (const p of pages()) {
      const page = await open(browser, p.path, theme, p.auth);
      await axe(page, `${p.label} (${theme})`);
      await page.context().close();
    }
  });
}

test('kein horizontaler Überlauf bei 375 px', async ({ browser }) => {
  for (const p of pages().filter((x) => x.label !== 'Präsentation')) {
    const page = await open(browser, p.path, 'light', p.auth, 375);
    await noOverflow(page, p.label);
    await page.context().close();
  }
});

test('laufende Runde: Regie, Spieler mit 30 Einträgen, Präsentation – axe und Überlauf', async ({
  browser,
}) => {
  const host = await LiveClient.connect<{ version: number }>(
    stack.origin,
    stack.origin,
    { kind: 'host', roomId: room.id },
    mod.cookieHeader(),
  );
  for (const type of ['game.start', 'round.intro', 'thinking.start'])
    expect(await hostCommand(host, { type }), type).toMatchObject({ ok: true });
  host.close();
  const items = Array.from({ length: 30 }, (_, i) => ({
    id: crypto.randomUUID(),
    text: `Eintrag ${String(i + 1)} mit etwas längerem Text zur Probe`,
    used: i % 4 === 0,
  }));
  const ps = await LiveClient.connect(
    stack.origin,
    stack.origin,
    { kind: 'player', roomId: room.id },
    player.cookieHeader(),
  );
  expect(await ps.notes(items)).toMatchObject({ ok: true });
  ps.close();
  for (const theme of THEMES) {
    for (const [label, path, auth, width] of [
      ['Steuerpult', `/app/rooms/${room.id}`, mod, 1280],
      ['Spieler', `/play/${room.id}`, player, 375],
      ['Präsentation', `/display/${room.displayToken}`, null, 1920],
    ] as const) {
      const page = await open(browser, path, theme, auth, width);
      await expect(page.getByText(LONG_PROMPT).first()).toBeVisible();
      if (label === 'Spieler') await expect(page.getByText('Eintrag 30 mit etwas')).toBeVisible();
      await axe(page, `${label} in der Runde (${theme})`);
      if (label !== 'Präsentation') await noOverflow(page, `${label} (${String(width)} px)`);
      await page.context().close();
    }
  }
});

test('Tastatur: vom Start bis zur Spielerliste, Fokus immer sichtbar', async ({ browser }) => {
  const ctx = await browser.newContext({
    baseURL: stack.origin,
    locale: 'de-DE',
    viewport: { width: 1280, height: 900 },
  });
  // Eigener Raum: der Hauptraum läuft schon und nimmt keine neuen Spieler auf.
  const { room: r2 } = await mod.request<{ room: { id: string; code: string } }>('POST', '/api/rooms', {
    name: 'Tastatur',
    questionSetId: setId,
    config: { rounds: 1 },
  });
  const page = await ctx.newPage();
  await page.goto('/');
  // Die Startseite kommt als eigener Chunk nach: erst tabben, wenn sie steht (sonst verlässt der Fokus die Seite).
  await page.getByRole('textbox', { name: 'Raumcode' }).waitFor();
  const focusVisible = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return false;
      const s = getComputedStyle(el);
      return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || s.boxShadow !== 'none';
    });
  // Bis zum Codefeld tabben
  let found = false;
  for (let i = 0; i < 25 && !found; i++) {
    await page.keyboard.press('Tab');
    expect(await focusVisible(), `Fokus nach ${String(i + 1)}× Tab unsichtbar`).toBe(true);
    found = await page.evaluate(
      () => (document.activeElement as HTMLInputElement | null)?.tagName === 'INPUT',
    );
  }
  expect(found).toBe(true);
  await page.keyboard.type(r2.code);
  await page.keyboard.press('Enter');
  await page.waitForURL(`**/join/${r2.code}`);
  await page.getByLabel('Dein Name').focus();
  await page.keyboard.type('Tastatur-Tina');
  // Mit Tab zum Absenden, dann Enter
  for (let i = 0; i < 15; i++) {
    const name = await page.evaluate(() => document.activeElement?.textContent.trim() ?? '');
    if (name === 'Mitspielen') break;
    await page.keyboard.press('Tab');
    expect(await focusVisible()).toBe(true);
  }
  await page.keyboard.press('Enter');
  await page.waitForURL(`**/play/${r2.id}`);
  await expect(
    page.getByRole('heading', { name: 'Deine Liste' }).or(page.getByText('Gleich geht’s los')),
  ).toBeVisible();
  await ctx.close();
});
