/**
 * Barrierefreiheit und Layout-Grenzfälle: axe (WCAG 2.0/2.1/2.2 A+AA) auf allen Hauptansichten in hellem und
 * dunklem Theme – Start, Beitritt, Anmeldung, Übersicht, Fragensets, Set-Details, Set-Editor, Einstellungen,
 * Verwaltung, Verlauf, Regie-Lobby, Regiepult je Phase, Spieler je Phase (auch eigener Bietzug und Teamliste),
 * Präsentation, Zuschauer. Ernste und kritische Verstöße schlagen fehl; leichtere werden als Hinweis angehängt.
 * Keine Regel ist abgeschaltet. Dazu: kein horizontaler Überlauf bei 375 px, Tastaturweg vom Start bis in die
 * Lobby mit stets sichtbarem Fokus. Grenzfälle: 12 Spieler (lange Namen), lange Frage, 30 Listeneinträge.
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
  Q,
  setupAdmin,
  type RoomInfo,
  type Stack,
} from './helpers.ts';

const THEMES = ['light', 'dark'] as const;
const NARROW = { width: 375, height: 812 };
const LONG_PROMPT =
  'Nenne alle erfundenen Monde des Planeten Xylarion, sortiert nach ihrer Entfernung zum Planeten, beginnend mit dem innersten, und achte auf die exakte Schreibweise';
/** 12 Spieler, Anna zuerst (ihre Sicht wird geprüft); abwechselnd Eulen und Füchse. */
const NAMES = [
  'Anna',
  'Cem',
  'Maximiliane-Theresia Hohenzoll',
  'Bartholomäus Wolkenschieber',
  'Ben',
  'Dora',
  'Emil',
  'Fatma',
  'Greta',
  'Hugo',
  'Ilse',
  'Jonas',
];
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
  setId = await importSet(admin, 'E2E Barrierefreiheit', [{ ...Q.monde, prompt: LONG_PROMPT }]);
  room = await createRoom(admin, {
    name: 'E2E-Barrierefreiheit',
    questionSetId: setId,
    teamNames: ['Eulen', 'Füchse'],
    config: { rounds: 1 },
  });
  const api = hostApi(admin, room.id);
  for (const [i, name] of NAMES.entries()) {
    // Eigene Absenderadresse je Gerät (Beitritts-Drossel gilt je IP).
    const http = new HttpClient(stack.origin, stack.origin, `10.9.0.${String(i + 1)}`);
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
      teamId: s.sides[i % 2]?.id,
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
    viewport: phone ? NARROW : { width: 1440, height: 900 },
  });
  const page = await ctx.newPage();
  await page.goto(path);
  return page;
}

/** Kein horizontaler Überlauf; meldet die Elemente, die rechts über den Viewport ragen. */
async function noOverflow(page: Page, label: string): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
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
        // Spieleransichten laufen auf 375 px: nichts darf seitlich herausragen.
        if (v.phone) await noOverflow(page, `${v.label} (375 px)`);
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

/** Seiten vor Spielbeginn (12 Spieler mit langen Namen in der Lobby). */
const lobbyViews = (): View[] => [
  { label: 'Start', path: '/', auth: null, ready: heading('Raum beitreten') },
  { label: 'Beitreten', path: `/join/${room.code}`, auth: null, ready: text('Dein Name') },
  { label: 'Anmelden', path: '/login', auth: null, ready: text('Benutzername') },
  { label: 'Übersicht', path: '/app', auth: admin, ready: text('E2E-Barrierefreiheit') },
  { label: 'Fragensets', path: '/app/sets', auth: admin, ready: text('E2E Barrierefreiheit') },
  { label: 'Set-Details', path: `/app/sets/${setId}`, auth: admin, ready: text(LONG_PROMPT) },
  {
    label: 'Set-Editor',
    path: `/app/sets/${setId}/edit`,
    auth: admin,
    ready: async (page) => {
      await expect(page.getByRole('textbox').first()).toBeVisible();
    },
  },
  { label: 'Einstellungen', path: '/app/settings', auth: admin, ready: heading(/Einstellungen/u) },
  { label: 'Verwaltung', path: '/app/admin', auth: admin, ready: heading(/Verwaltung/u) },
  {
    label: 'Regie-Lobby',
    path: `/app/rooms/${room.id}`,
    auth: admin,
    ready: text('Bartholomäus Wolkenschieber'),
  },
  player('Lobby', text('Ich bin bereit')),
  stage('Lobby', text('Jetzt mitspielen')),
  { label: 'Zuschauer', path: `/watch/${room.spectatorToken}`, auth: null, ready: text('Eulen') },
];

test('Öffentliche Seiten, Verwaltung und Lobby', async ({ browser }) => {
  test.setTimeout(300_000);
  await check(browser, lobbyViews());
});

test('kein horizontaler Überlauf bei 375 px', async ({ browser }) => {
  test.setTimeout(180_000);
  // Die Präsentation ist für Beamer/TV gebaut (Querformat), daher ausgenommen.
  for (const v of lobbyViews().filter((x) => !x.label.startsWith('Präsentation'))) {
    const ctx = await newContext(browser, stack.origin, {
      ...(v.auth ? { cookies: v.auth } : {}),
      viewport: NARROW,
    });
    const page = await ctx.newPage();
    try {
      await page.goto(v.path);
      await v.ready(page);
      await noOverflow(page, v.label);
    } finally {
      await ctx.close();
    }
  }
});

test('Tastatur: vom Start bis in die Lobby, Fokus immer sichtbar', async ({ browser }) => {
  // Eigener Raum: der Hauptraum läuft später und nimmt dann niemanden mehr auf.
  const r2 = await createRoom(admin, { name: 'E2E-Tastatur', questionSetId: setId, config: { rounds: 1 } });
  const ctx = await newContext(browser, stack.origin, { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto('/');
  // Die Startseite kommt als eigener Chunk: erst tabben, wenn sie steht.
  await page.getByRole('textbox', { name: 'Raumcode' }).waitFor();
  // Fokus heißt hier: der Ring aus dem Designsystem – Kontur ≥ 2 px in einer deckenden Farbe. Ein beliebiger
  // Schatten zählt nicht (ein 25-%-Schimmer wäre sonst „sichtbar“).
  const focusVisible = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return false;
      const s = getComputedStyle(el);
      // „rgb(r, g, b)“ oder „rgba(r, g, b, a)“: der vierte Wert ist die Deckkraft.
      const alpha = s.outlineColor.match(/[\d.]+/gu)?.[3];
      const opaque = s.outlineColor !== 'transparent' && (alpha === undefined || parseFloat(alpha) >= 0.99);
      return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 && opaque;
    });
  const focusedIsCode = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      return el instanceof HTMLInputElement && el.labels?.[0]?.textContent.includes('Raumcode') === true;
    });
  let found = false;
  for (let i = 0; i < 25 && !found; i++) {
    await page.keyboard.press('Tab');
    expect(await focusVisible(), `Fokus nach ${String(i + 1)}× Tab unsichtbar`).toBe(true);
    found = await focusedIsCode();
  }
  expect(found, 'Raumcode per Tab erreichbar').toBe(true);
  await page.keyboard.type(r2.code);
  await page.keyboard.press('Enter');
  await page.waitForURL(`**/join/${r2.code}`);
  await expect(page.getByLabel('Dein Name')).toBeVisible();
  // Weiter nur mit Tab: zum Namensfeld, tippen, zum Absenden.
  let onName = false;
  for (let i = 0; i < 15 && !onName; i++) {
    onName = await page.evaluate(
      () =>
        (document.activeElement as HTMLInputElement | null)?.labels?.[0]?.textContent.includes(
          'Dein Name',
        ) === true,
    );
    if (!onName) {
      await page.keyboard.press('Tab');
      expect(await focusVisible(), 'Fokus auf der Beitrittsseite unsichtbar').toBe(true);
    }
  }
  expect(onName, 'Namensfeld per Tab erreichbar').toBe(true);
  await page.keyboard.type('Tastatur-Tina');
  let onSubmit = false;
  for (let i = 0; i < 15 && !onSubmit; i++) {
    await page.keyboard.press('Tab');
    expect(await focusVisible(), 'Fokus auf der Beitrittsseite unsichtbar').toBe(true);
    onSubmit = await page.evaluate(() => document.activeElement?.textContent.trim() === 'Mitspielen');
  }
  expect(onSubmit, 'Mitspielen per Tab erreichbar').toBe(true);
  await page.keyboard.press('Enter');
  await page.waitForURL(`**/play/${r2.id}`);
  await expect(page.getByRole('button', { name: 'Ich bin bereit' })).toBeVisible();
  await ctx.close();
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
  // Grenzfall: 30 Einträge mit längerem Text in der privaten Liste, dazu einige in der Teamliste.
  expect(
    await asAnna((ps) =>
      ps.notes(
        Array.from({ length: 30 }, (_, i) => ({
          id: crypto.randomUUID(),
          text: `Eintrag ${String(i + 1)} mit etwas längerem Text zur Probe`,
          used: i % 4 === 0,
        })),
      ),
    ),
  ).toMatchObject({ ok: true });
  const eulen = await api.sideId('Eulen');
  await asAnna(async (ps) => {
    for (const t of ['Team-Idee Quorvanth?', 'Team-Idee Belmy…', 'Team-Idee drei']) {
      const ack = (await ps.socket.timeout(10_000).emitWithAck('team-notes:op', {
        teamId: eulen,
        op: { kind: 'add', id: crypto.randomUUID(), text: t },
      })) as { ok: boolean };
      expect(ack.ok, t).toBe(true);
    }
  });

  await check(browser, [
    control('Überlegen', text(LONG_PROMPT)),
    player('Überlegen (30 Einträge)', text('Eintrag 30 mit etwas')),
    player('Überlegen (Teamliste)', async (page) => {
      await page.getByRole('tab', { name: /Teamliste/u }).click();
      await expect(page.getByText('Team-Idee drei')).toBeVisible();
    }),
    stage('Überlegen', text('Bedenkzeit')),
  ]);

  await host.run({ type: 'thinking.end' });
  await api.phase('bidding');
  // Eulen eröffnen (Runde 1): Anna ist am Zug und sieht Stepper und Bietknöpfe.
  await check(browser, [
    control('Bieten (Eulen am Zug)', text('Gebot für Eulen')),
    player('Bieten (am Zug)', async (page) => {
      await expect(page.getByRole('button', { name: 'Gebot um 1 erhöhen' })).toBeVisible();
      await expect(page.getByRole('button', { name: /^\d+ bieten$/u })).toBeVisible();
    }),
  ]);
  expect(await asAnna((ps) => ps.command({ type: 'bid.place', amount: 2 }))).toMatchObject({ ok: true });
  await check(browser, [
    control('Bieten', text('Gebot für Füchse')),
    player('Bieten (wartet)', text('Am Zug: Füchse – ihr wartet.')),
    stage('Bieten', async (page) => {
      // Lange (zweizeilige) Frage macht die Bieterkarte niedriger: „Nächstes Gebot …“ bleibt trotzdem ganz in der
      // Karte (die Karte schneidet per clip-path ab, Überstehendes wäre unsichtbar).
      const card = page.getByRole('region', { name: 'Höchstgebot' });
      await expect(card).toBeVisible();
      await expect(card.getByText(/Nächstes Gebot/u)).toBeVisible();
      const gap = await card.evaluate((el) => {
        const last = el.lastElementChild?.getBoundingClientRect();
        return last ? el.getBoundingClientRect().bottom - last.bottom : -1;
      });
      expect(gap, 'Abstand der letzten Zeile zur Kartenunterkante').toBeGreaterThan(0);
    }),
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
  await check(browser, [
    control('Auflösung', async (page) => {
      await expect(page.getByRole('button', { name: 'Alle aufdecken' })).toBeVisible();
    }),
    player('Auflösung', text(/gescheitert/u)),
    stage('Auflösung', text('Gescheitert')),
  ]);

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
        viewport: v.phone ? NARROW : { width: 1440, height: 900 },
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
