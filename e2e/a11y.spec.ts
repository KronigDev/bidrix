/**
 * Barrierefreiheit: axe (WCAG 2.0/2.1/2.2 A+AA) auf allen Hauptansichten in hellem und dunklem Theme – Start,
 * Beitritt, Anmeldung, Übersicht, Verwaltung, Fragensets, Verlauf, Regie-Lobby, Regiepult je Phase, Spieler je Phase,
 * Präsentation, Zuschauer. Ernste und kritische Verstöße schlagen fehl; leichtere werden als Hinweis angehängt.
 * Keine Regel ist abgeschaltet.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  bootStack,
  createRoom,
  hostApi,
  hostSocket,
  HttpClient,
  importSet,
  LiveClient,
  newContext,
  PHONE,
  Q,
  setupAdmin,
  type RoomInfo,
  type Stack,
} from './helpers.ts';

const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];

let stack: Stack;
let admin: HttpClient;
let room: RoomInfo;
let setId = '';
const players: { name: string; http: HttpClient; id: string }[] = [];

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browserName: _b }, info) => {
  test.setTimeout(240_000);
  stack = await bootStack('a11y', info);
  admin = await setupAdmin(stack);
  setId = await importSet(admin, 'E2E Barrierefreiheit', [Q.monde]);
  room = await createRoom(admin, {
    name: 'E2E-Barrierefreiheit',
    questionSetId: setId,
    teamNames: ['Eulen', 'Füchse'],
    config: { rounds: 1 },
  });
  const api = hostApi(admin, room.id);
  for (const [i, name] of ['Anna', 'Cem'].entries()) {
    const http = new HttpClient(stack.origin, stack.origin);
    const { participantId } = await http.request<{ participantId: string }>(
      'POST',
      `/api/join/${room.code}`,
      {
        name,
        avatarSeed: name,
      },
    );
    const s = await api.state();
    await admin.request('PATCH', `/api/rooms/${room.id}/participants/${participantId}`, {
      teamId: s.sides[i]?.id,
    });
    players.push({ name, http, id: participantId });
  }
});
test.afterAll(async () => {
  await stack.stop();
});

async function open(browser: Browser, path: string, theme: Theme, auth: HttpClient | null, phone = false) {
  const ctx = await newContext(browser, stack.origin, {
    theme,
    ...(auth ? { cookies: auth } : {}),
    viewport: phone ? PHONE : { width: 1440, height: 900 },
  });
  const page = await ctx.newPage();
  await page.goto(path);
  return page;
}

async function axe(page: Page, label: string): Promise<void> {
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const line = (v: (typeof r.violations)[number]) =>
    `${v.id} (${v.impact ?? '?'}): ${v.nodes
      .map((n) => n.target.join(' '))
      .slice(0, 3)
      .join(' | ')}`;
  const severe = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const minor = r.violations.filter((v) => !severe.includes(v));
  if (minor.length > 0)
    test
      .info()
      .annotations.push({ type: 'axe-hinweis', description: `${label}: ${minor.map(line).join('; ')}` });
  expect(severe.map(line), `ernste/kritische axe-Verstöße auf ${label}`).toEqual([]);
}

interface View {
  label: string;
  path: string;
  auth: HttpClient | null;
  phone?: boolean;
  /** Woran erkennbar ist, dass die Ansicht fertig geladen ist. */
  ready: (page: Page) => Promise<void>;
}

async function check(browser: Browser, views: View[]): Promise<void> {
  for (const theme of THEMES) {
    for (const v of views) {
      const page = await open(browser, v.path, theme, v.auth, v.phone);
      try {
        await v.ready(page);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await axe(page, `${v.label} (${theme})`);
      } finally {
        await page.context().close();
      }
    }
  }
}

const heading = (name: string | RegExp) => async (page: Page) => {
  await expect(page.getByRole('heading', { name }).first()).toBeVisible();
};
const text = (t: string | RegExp) => async (page: Page) => {
  await expect(page.getByText(t).first()).toBeVisible();
};

const anna = () => players[0]?.http ?? null;
const player = (label: string, ready: View['ready']): View => ({
  label: `Spieler: ${label}`,
  path: `/play/${room.id}`,
  auth: anna(),
  phone: true,
  ready,
});
const control = (label: string, ready: View['ready']): View => ({
  label: `Regiepult: ${label}`,
  path: `/app/rooms/${room.id}`,
  auth: admin,
  ready,
});
const stage = (label: string, ready: View['ready']): View => ({
  label: `Präsentation: ${label}`,
  path: `/display/${room.displayToken}`,
  auth: null,
  ready,
});

test('Öffentliche Seiten, Verwaltung und Lobby', async ({ browser }) => {
  test.setTimeout(240_000);
  await check(browser, [
    { label: 'Start', path: '/', auth: null, ready: heading('Raum beitreten') },
    { label: 'Beitreten', path: `/join/${room.code}`, auth: null, ready: text('Dein Name') },
    { label: 'Anmelden', path: '/login', auth: null, ready: text('Benutzername') },
    { label: 'Übersicht', path: '/app', auth: admin, ready: text('E2E-Barrierefreiheit') },
    { label: 'Fragensets', path: '/app/sets', auth: admin, ready: text('E2E Barrierefreiheit') },
    { label: 'Verwaltung', path: '/app/admin', auth: admin, ready: heading(/Verwaltung/u) },
    { label: 'Regie-Lobby', path: `/app/rooms/${room.id}`, auth: admin, ready: text('Spiel starten') },
    player('Lobby', text('Ich bin bereit')),
    stage('Lobby', text('Jetzt mitspielen')),
    { label: 'Zuschauer', path: `/watch/${room.spectatorToken}`, auth: null, ready: text('Eulen') },
  ]);
});

test('Laufendes Spiel: Überlegen, Bieten, Beweisen, Ergebnis, Verlauf', async ({ browser }) => {
  test.setTimeout(300_000);
  const api = hostApi(admin, room.id);
  const host = await hostSocket(stack, admin, room.id);
  for (const type of ['game.start', 'round.intro', 'thinking.start']) await host.run({ type });
  // Jede Spielerseite im Browser ersetzt den Socket derselben Identität: daher je Aktion frisch verbinden.
  const asAnna = async <T>(fn: (c: LiveClient<{ version: number }>) => Promise<T>): Promise<T> => {
    const c = await LiveClient.connect<{ version: number }>(
      stack.origin,
      stack.origin,
      { kind: 'player', roomId: room.id },
      anna()?.cookieHeader() ?? '',
    );
    try {
      return await fn(c);
    } finally {
      c.close();
    }
  };
  expect(
    await asAnna((ps) =>
      ps.notes(
        Array.from({ length: 8 }, (_, i) => ({
          id: crypto.randomUUID(),
          text: `Idee ${String(i + 1)}`,
          used: i === 0,
        })),
      ),
    ),
  ).toMatchObject({ ok: true });

  await check(browser, [
    control('Überlegen', text(Q.monde.prompt)),
    player('Überlegen', text('Idee 8')),
    stage('Überlegen', text('Bedenkzeit')),
  ]);

  await host.run({ type: 'thinking.end' });
  await api.phase('bidding');
  expect(await asAnna((ps) => ps.command({ type: 'bid.place', amount: 2 }))).toMatchObject({ ok: true });
  await check(browser, [
    control('Bieten', text('Gebot für Füchse')),
    player('Bieten (wartet)', text('Am Zug: Füchse – ihr wartet.')),
    stage('Bieten', text('Höchstgebot')),
  ]);

  await host.run({ type: 'bid.pass', sideId: await api.sideId('Füchse') });
  await api.phase('proving');
  expect(await asAnna((ps) => ps.command({ type: 'proof.submit', text: 'Quorvanth' }))).toMatchObject({
    ok: true,
  });
  await check(browser, [
    control('Beweisen', text('Eingang')),
    player('Beweisen', text('Wartet auf die Regie')),
    stage('Beweisen', async (page) => {
      await expect(page.getByRole('list', { name: '0 von 3 Kreuzen' })).toBeVisible();
    }),
  ]);

  await host.run({ type: 'proof.end', result: 'failure' });
  await api.phase('round_resolution');
  await check(browser, [player('Auflösung', text(/gescheitert/u)), stage('Auflösung', text('Gescheitert'))]);

  await host.run({ type: 'standings.show' });
  await check(browser, [
    control('Zwischenstand', text(/Ergebnis zeigen|Nächste Runde/u)),
    player('Zwischenstand', heading('Zwischenstand')),
    stage('Zwischenstand', heading('Zwischenstand')),
  ]);
  // Ein beendetes Spiel ist nicht mehr aktiv: Ergebnisansichten zeigen nur bereits offene Seiten. Je Ansicht bleibt
  // eine Seite offen (eine zweite Spielerseite würde die Sitzung ersetzen); das Theme folgt „System“ und wird per
  // prefers-color-scheme umgeschaltet.
  const finals = [
    { ...control('Ergebnis', heading(/^Ergebnis/u)), before: text(/Ergebnis zeigen|Nächste Runde/u) },
    { ...player('Spielende', text('Endstand')), before: heading('Zwischenstand') },
    { ...stage('Spielende', text('Endstand')), before: heading('Zwischenstand') },
  ];
  const open_ = await Promise.all(
    finals.map(async (v) => {
      const ctx = await newContext(browser, stack.origin, {
        ...(v.auth ? { cookies: v.auth } : {}),
        viewport: v.phone ? PHONE : { width: 1440, height: 900 },
      });
      const page = await ctx.newPage();
      await page.goto(v.path);
      await v.before(page);
      return { v, page };
    }),
  );
  await host.run({ type: 'round.next' });
  await api.phase('finished');
  host.close();
  for (const { v, page } of open_) {
    try {
      await v.ready(page);
      for (const theme of THEMES) {
        await page.emulateMedia({ colorScheme: theme });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await axe(page, `${v.label} (${theme})`);
      }
    } finally {
      await page.context().close();
    }
  }
  await check(browser, [
    { label: 'Verlauf', path: '/app/history', auth: admin, ready: text('E2E-Barrierefreiheit') },
  ]);
});
