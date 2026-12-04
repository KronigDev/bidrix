/**
 * Gemeinsame Bausteine der E2E-Tests: eigener Stack je Spec (PostgreSQL im Wegwerf-Container auf freiem Port,
 * echter Server), Einrichtung über die echte HTTP-API, ein kleines Test-Fragenset mit bekannten Lösungen,
 * Browser-Kontexte für Regie, Spieler und Präsentation sowie Mitschnitt des Netzwerkverkehrs.
 */
import { expect, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { startStack, type Stack } from '../apps/web/scripts/stack.ts';
import { HttpClient, LiveClient } from '../scripts/load/client.ts';

export { HttpClient, LiveClient, type Stack };

export const ADMIN = { username: 'admin', password: 'e2e-admin-passwort-2026' } as const;

/** Basisport je Spec; Browser-Projekte bekommen einen Versatz, damit sich Stacks nie einen Port teilen. */
const BASE_PORT = { game: 8110, solo: 8120, reconnect: 8130, restart: 8140, security: 8150, a11y: 8160 };
const PROJECT_OFFSET: Record<string, number> = { chromium: 0, firefox: 1, webkit: 2 };

export async function bootStack(spec: keyof typeof BASE_PORT, info: TestInfo): Promise<Stack> {
  return startStack({ port: BASE_PORT[spec] + (PROJECT_OFFSET[info.project.name] ?? 0) });
}

/** Richtet die Instanz über den Einrichtungscode ein und meldet den Administrator an. */
export async function setupAdmin(stack: Stack): Promise<HttpClient> {
  const admin = new HttpClient(stack.origin, stack.origin);
  await admin.request('POST', '/api/setup', { token: stack.setupToken, ...ADMIN });
  await admin.request('POST', '/api/auth/login', ADMIN);
  return admin;
}

// ---------------------------------------------------------------------------------------------------------------
// Test-Fragenset: erfundene, eindeutige Begriffe – so sind Antworten bekannt und Lecks im Verkehr eindeutig.
// ---------------------------------------------------------------------------------------------------------------

export interface TestQuestion {
  prompt: string;
  answers: readonly { text: string; aliases?: readonly string[] }[];
}

export const Q = {
  monde: {
    prompt: 'Nenne die Monde von Xylarion.',
    answers: [
      { text: 'Quorvanth', aliases: ['Qvanth'] },
      { text: 'Belmyrask', aliases: ['Belmy'] },
      { text: 'Toskellune', aliases: ['Toskel'] },
      { text: 'Pimbrasol' },
      { text: 'Zerrikand' },
    ],
  },
  ozeane: {
    prompt: 'Nenne die Ozeane von Xylarion.',
    answers: [
      { text: 'Vardomeer' },
      { text: 'Krystelsee' },
      { text: 'Ombraflut' },
      { text: 'Selquarisee' },
      { text: 'Duntamar' },
    ],
  },
  gebirge: {
    prompt: 'Nenne die Gebirge von Xylarion.',
    answers: [
      { text: 'Haldrokamm' },
      { text: 'Wexmorgrat' },
      { text: 'Lunfirstock' },
      { text: 'Gorrabastei' },
      { text: 'Tibbelhorn' },
    ],
  },
} as const satisfies Record<string, TestQuestion>;

export function setFile(title: string, questions: readonly TestQuestion[]) {
  return {
    format: 'bidrix.question-set',
    version: 1,
    title,
    description: 'Testset mit erfundenen Begriffen.',
    category: 'Test',
    difficulty: 'easy',
    tags: ['e2e'],
    language: 'de',
    questions: questions.map((q, i) => ({
      id: `q${String(i + 1)}`,
      prompt: q.prompt,
      category: 'Fantasie',
      description: null,
      hints: [],
      source: 'Erfunden für Tests',
      asOf: null,
      ordered: false,
      mediaRef: null,
      answers: q.answers.map((a, j) => ({
        id: `q${String(i + 1)}a${String(j + 1)}`,
        text: a.text,
        aliases: [...(a.aliases ?? [])],
        points: null,
        rank: null,
      })),
    })),
  };
}

/** Importiert und veröffentlicht ein Set; liefert die Set-ID. */
export async function importSet(http: HttpClient, title: string, questions: readonly TestQuestion[]) {
  const { id } = await http.request<{ id: string }>(
    'POST',
    '/api/question-sets/import/json',
    setFile(title, questions),
  );
  await http.request('POST', `/api/question-sets/${id}/publish`);
  return id;
}

export interface RoomInfo {
  id: string;
  code: string;
  displayToken: string;
  spectatorToken: string;
}

export async function createRoom(
  http: HttpClient,
  body: {
    name: string;
    questionSetId: string;
    config?: Record<string, unknown>;
    teamNames?: [string, string];
  },
): Promise<RoomInfo> {
  const { room } = await http.request<{ room: RoomInfo }>('POST', '/api/rooms', {
    spectatorsEnabled: true,
    ...body,
  });
  return room;
}

// ---------------------------------------------------------------------------------------------------------------
// Spielzustand aus Sicht der Regie (HTTP) – für Prüfungen und um auf Phasen zu warten.
// ---------------------------------------------------------------------------------------------------------------

export interface HostState {
  phase: string;
  version: number;
  sides: { id: string; name: string; score: number }[];
  players: { id: string; name: string; sideId: string | null }[];
  round: {
    bidding: { turnSideId: string | null; highBid: number | null; highSideId: string | null } | null;
    proving: { sideId: string; target: number; correct: number; strikes: number } | null;
    outcome: { result: 'success' | 'failure'; sideId: string; awards: Record<string, number> } | null;
  } | null;
  paused: { resumePhase: string } | null;
}

export function hostApi(http: HttpClient, roomId: string) {
  const state = async (): Promise<HostState> => {
    const { game } = await http.request<{ game: HostState | null }>('GET', `/api/rooms/${roomId}`);
    if (!game) throw new Error('kein Spiel');
    return game;
  };
  return {
    state,
    /** Wartet, bis die Regie-Projektion die Phase erreicht (Polling über die API, keine festen Pausen). */
    async phase(p: string, timeout = 15_000) {
      // Ein beendetes Spiel ist nicht mehr „aktiv“: die Raum-API liefert dann `game: null`.
      const phaseOf = async () =>
        (await http.request<{ game: HostState | null }>('GET', `/api/rooms/${roomId}`)).game?.phase ??
        'finished';
      await expect.poll(phaseOf, { timeout, message: `Phase ${p}` }).toBe(p);
    },
    async scores(): Promise<Record<string, number>> {
      return Object.fromEntries((await state()).sides.map((s) => [s.name, s.score]));
    },
    async sideId(name: string): Promise<string> {
      const s = (await state()).sides.find((x) => x.name === name);
      if (!s) throw new Error(`Seite ${name} fehlt`);
      return s.id;
    },
  };
}

/** Regie-Socket für Specs, die den Ablauf nicht über die Oberfläche testen. */
export async function hostSocket(stack: Stack, http: HttpClient, roomId: string) {
  const c = await LiveClient.connect<{ version: number }>(
    stack.origin,
    stack.origin,
    { kind: 'host', roomId },
    http.cookieHeader(),
  );
  const run = async (command: Record<string, unknown>) => {
    if (!c.view) await c.waitVersion(0);
    const r = await c.command({ ...command, expectedVersion: c.view?.version ?? 0 });
    expect(r, `${String(command.type)}: ${JSON.stringify(r)}`).toMatchObject({ ok: true });
    if (r.ok) await c.waitVersion(r.version);
  };
  return {
    client: c,
    run,
    close: () => {
      c.close();
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Browser
// ---------------------------------------------------------------------------------------------------------------

export const DESKTOP = { width: 1440, height: 900 };
export const PHONE = { width: 390, height: 844 };

export async function newContext(
  browser: Browser,
  origin: string,
  opts: { viewport?: { width: number; height: number }; theme?: 'light' | 'dark'; cookies?: HttpClient } = {},
): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    viewport: opts.viewport ?? DESKTOP,
    reducedMotion: 'reduce',
  });
  if (opts.theme) {
    await ctx.addInitScript((t) => {
      localStorage.setItem('bidrix.theme', t);
    }, opts.theme);
  }
  if (opts.cookies) {
    const url = new URL(origin);
    await ctx.addCookies(
      opts.cookies
        .cookieHeader()
        .split('; ')
        .filter(Boolean)
        .map((c) => {
          const [name, ...v] = c.split('=');
          return { name: name ?? '', value: v.join('='), domain: url.hostname, path: '/' };
        }),
    );
  }
  return ctx;
}

/** Spieler tritt über die Einladungsseite bei (echte Oberfläche, eigenes Gerät = eigener Kontext). */
export async function joinAs(
  browser: Browser,
  origin: string,
  room: { id: string; code: string },
  name: string,
): Promise<Page> {
  const ctx = await newContext(browser, origin, { viewport: PHONE });
  const page = await ctx.newPage();
  await page.goto(`/join/${room.code}`);
  await page.getByLabel('Dein Name').fill(name);
  await page.getByRole('button', { name: 'Mitspielen' }).click();
  await page.waitForURL(`**/play/${room.id}`);
  return page;
}

/** Regie meldet sich über die Anmeldeseite an. */
export async function loginHost(browser: Browser, origin: string, creds = ADMIN): Promise<Page> {
  const ctx = await newContext(browser, origin);
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('Benutzername').fill(creds.username);
  await page.getByLabel('Passwort').fill(creds.password);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.waitForURL('**/app');
  trackHostCommands(page);
  return page;
}

/** Wie `SOCKET_LIMITS.commandsPer5s` in `@bidrix/shared` (e2e bündelt die Workspace-Pakete nicht). */
const COMMANDS_PER_WINDOW = 20;
const COMMAND_WINDOW_MS = 5_000;
const sentCommands = new WeakMap<Page, number[]>();

/**
 * Merkt sich, wann die Regie-Seite Kommandos sendet. Der Server lässt je Socket nur `commandsPer5s` (20) Kommandos
 * in 5 s zu; ein Test ist schneller als jede Moderation. `pace` wartet deshalb – nur wenn nötig – bis ein Platz im
 * Fenster frei ist (berechnete Wartezeit statt fester Pausen). Vor dem Öffnen des Regiepults aufrufen.
 */
export function trackHostCommands(page: Page): void {
  const times: number[] = [];
  sentCommands.set(page, times);
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => {
      if (String(f.payload).includes('"game:command"')) times.push(Date.now());
    });
  });
}

/** Wartet, bis die Regie ein weiteres Kommando senden darf, ohne das Ratenlimit zu reißen. */
export async function pace(page: Page): Promise<void> {
  const times = sentCommands.get(page);
  if (!times) return;
  const max = COMMANDS_PER_WINDOW - 2;
  const recent = times.filter((t) => t > Date.now() - COMMAND_WINDOW_MS);
  const oldest = recent.at(-max);
  if (recent.length >= max && oldest !== undefined)
    await page.waitForTimeout(oldest + COMMAND_WINDOW_MS + 100 - Date.now());
}

/**
 * Regie-Kürzel: erst drücken, wenn keine Aktion mehr läuft (Kürzel sind währenddessen gesperrt), und nie in einem
 * Eingabefeld (dort ruhen Kürzel).
 */
export async function hostKey(host: Page, key: string): Promise<void> {
  await pace(host);
  await expect(host.locator('button[aria-busy="true"]')).toHaveCount(0);
  await host.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await host.keyboard.press(key);
}

/** Sammelt, was eine Seite über WebSocket, Socket.IO-Polling und die API empfängt (DevTools-Sicht). */
export function recordTraffic(page: Page) {
  const received: string[] = [];
  const sent: string[] = [];
  const pending: Promise<void>[] = [];
  page.on('websocket', (ws) => {
    ws.on('framereceived', (f) => received.push(String(f.payload)));
    ws.on('framesent', (f) => sent.push(String(f.payload)));
  });
  page.on('response', (res) => {
    const url = res.url();
    if (!url.includes('/socket.io/') && !url.includes('/api/')) return;
    pending.push(
      res
        .text()
        .then((t) => {
          received.push(t);
        })
        .catch(() => undefined),
    );
  });
  return {
    /** Alles Empfangene als ein Text (wartet auf noch lesende Antworten). */
    async all(): Promise<string> {
      await Promise.all(pending);
      return received.join('\n');
    },
    sent: () => sent.join('\n'),
    /** Anzahl der empfangenen WebSocket-Frames und Antworten (Positivkontrolle, dass mitgeschnitten wird). */
    count: () => received.length,
  };
}

/** Prüft, dass keiner der Begriffe im Text vorkommt; meldet alle Treffer auf einmal. */
export function expectAbsent(text: string, secrets: readonly string[], where: string): void {
  const leaked = secrets.filter((s) => text.includes(s));
  expect(leaked, `${where} enthielt geheime Begriffe`).toEqual([]);
}

/**
 * Verfolgt `notes:update` eines Spielers: `saved(text)` ist wahr, sobald der Server eine Liste mit diesem Text
 * bestätigt hat. Vor dem (Neu-)Laden der Seite anhängen, damit der Socket mitgeschnitten wird.
 */
export function trackNotes(page: Page) {
  const pendingAcks = new Map<string, string>();
  const saved: string[] = [];
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => {
      const m = /^42(\d+)\["notes:update",(.*)\]$/su.exec(String(f.payload));
      if (m?.[1] && m[2]) pendingAcks.set(m[1], m[2]);
    });
    ws.on('framereceived', (f) => {
      const m = /^43(\d+)\[\{"ok":true/u.exec(String(f.payload));
      const sent = m?.[1] ? pendingAcks.get(m[1]) : undefined;
      if (sent) saved.push(sent);
    });
  });
  return {
    saved: (text: string) => saved.some((s) => s.includes(text)),
    async waitSaved(text: string) {
      await expect
        .poll(() => saved.some((s) => s.includes(text)), { message: `Liste mit ${text} gespeichert` })
        .toBe(true);
    },
  };
}

/** Spieler wählt sein Team in der Lobby (Klick auf die Teamkarte wie am Telefon) und wartet auf die Bestätigung. */
export async function chooseTeam(page: Page, team: string): Promise<void> {
  await page.getByRole('group', { name: 'Dein Team' }).getByText(team, { exact: true }).click();
  await expect(page.getByRole('radio', { name: new RegExp(team, 'u') })).toBeChecked();
}
