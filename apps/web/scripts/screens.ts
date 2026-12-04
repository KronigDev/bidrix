/**
 * Visuelle Abnahme: startet den echten Stack, spielt eine Runde durch und fotografiert jede Ansicht
 * in hell/dunkel × Desktop/Tablet/Mobil nach apps/web/screens/ (git-ignoriert).
 * Aufruf: pnpm --filter @bidrix/web build && node apps/web/scripts/screens.ts [filter]
 */
import { chromium, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startStack } from './stack.ts';

const OUT = resolve(import.meta.dirname, '../screens');
const filter = process.argv[2] ?? '';
const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 375, height: 812 },
  laptop: { width: 1280, height: 800 },
  stage: { width: 1920, height: 1080 },
  stage720: { width: 1280, height: 720 },
} as const;
type Vp = keyof typeof VIEWPORTS;
const APP: Vp[] = ['desktop', 'laptop', 'tablet', 'mobile'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function shoot(
  page: Page,
  name: string,
  vps: Vp[] = APP,
  themes: ('light' | 'dark')[] = ['light', 'dark'],
) {
  if (filter && !name.includes(filter)) return;
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    for (const vp of vps) {
      await page.setViewportSize(VIEWPORTS[vp]);
      await sleep(350);
      await page.screenshot({ path: `${OUT}/${name}-${vp}-${theme}.png`, fullPage: !vp.startsWith('stage') });
    }
  }
  process.stdout.write(`✓ ${name}\n`);
}

async function call<T = unknown>(
  req: APIRequestContext,
  origin: string,
  method: string,
  path: string,
  data?: unknown,
): Promise<T> {
  const csrf = ((await (await req.get(`${origin}/api/session/csrf`)).json()) as { token: string }).token;
  const r = await req.fetch(`${origin}${path}`, {
    method,
    data,
    headers: { origin, 'x-bidrix-csrf': csrf },
  });
  if (!r.ok()) throw new Error(`${method} ${path} → ${String(r.status())} ${await r.text()}`);
  return (r.status() === 204 ? null : await r.json()) as T;
}

interface Game {
  phase: string;
  round: { questionIndex: number; activePlayerId: string | null } | null;
  questions: { answers: { text: string }[] }[];
  players: { id: string; name: string }[];
}

const stack = await startStack({ port: 8091 });
const { origin } = stack;
const browser = await chromium.launch();
try {
  await mkdir(OUT, { recursive: true });
  const ctx = (vp: Vp = 'desktop'): Promise<BrowserContext> =>
    browser.newContext({ baseURL: origin, viewport: VIEWPORTS[vp], locale: 'de-DE' });

  // Öffentlich
  const pub = await (await ctx()).newPage();
  await pub.goto('/setup');
  await pub.waitForLoadState('networkidle');
  await shoot(pub, '01-setup');
  for (const [path, name] of [
    ['/', '02-landing'],
    ['/join', '03-join'],
    ['/login', '04-login'],
  ] as const) {
    await pub.goto(path);
    await pub.waitForLoadState('networkidle');
    await shoot(pub, name);
  }

  // Admin anlegen
  const hostCtx = await ctx();
  const host = await hostCtx.newPage();
  const req = hostCtx.request;
  await call(req, origin, 'POST', '/api/setup', {
    token: stack.setupToken,
    username: 'moderation',
    password: 'bidrix-screens-2026',
  });
  await call(req, origin, 'POST', '/api/auth/login', {
    username: 'moderation',
    password: 'bidrix-screens-2026',
  });

  const sets = (
    await call<{ sets: { id: string; status: string }[] }>(
      req,
      origin,
      'GET',
      '/api/question-sets?status=published',
    )
  ).sets;
  const set = sets[0];
  if (!set) throw new Error('Keine veröffentlichten Fragensets – SEED_CONTENT aktiv?');

  for (const [path, name] of [
    ['/app', '10-dashboard-empty'],
    ['/app/sets', '11-sets'],
    [`/app/sets/${set.id}`, '12-set-detail'],
    [`/app/sets/${set.id}/edit`, '13-set-editor'],
    ['/app/history', '14-history'],
    ['/app/settings', '15-settings'],
    ['/app/admin', '16-admin'],
  ] as const) {
    await host.goto(path);
    await host.waitForLoadState('networkidle');
    await shoot(host, name);
  }

  // Raum
  const { room } = await call<{ room: { id: string; code: string } }>(req, origin, 'POST', '/api/rooms', {
    name: 'Spieleabend',
    questionSetId: set.id,
    spectatorsEnabled: true,
    config: { rounds: 3, thinkingSeconds: 90, answerSeconds: 30 },
  });
  const detail = () =>
    call<{ room: { displayToken: string; spectatorToken: string }; game: Game | null }>(
      req,
      origin,
      'GET',
      `/api/rooms/${room.id}`,
    );
  const waitPhase = async (phase: string) => {
    for (let i = 0; i < 60; i++) {
      const game = (await detail()).game;
      if (game?.phase === phase || (phase === 'finished' && !game)) return;
      await sleep(200);
    }
    throw new Error(`Phase ${phase} nicht erreicht`);
  };
  const { displayToken, spectatorToken } = (await detail()).room;

  await host.goto('/app');
  await host.waitForLoadState('networkidle');
  await shoot(host, '17-dashboard');

  const stage = await (await ctx('stage')).newPage();
  await stage.goto(`/display/${displayToken}`);
  const watch = await (await ctx('mobile')).newPage();
  await watch.goto(`/watch/${spectatorToken}`);

  const joinPage = await (await ctx('mobile')).newPage();
  await joinPage.goto(`/join/${room.code}`);
  await joinPage.waitForLoadState('networkidle');
  await shoot(joinPage, '05-join-code', ['mobile', 'desktop']);

  const players: Record<string, Page> = {};
  for (const name of ['Anna', 'Ben', 'Cem']) {
    const c = await ctx('mobile');
    await call(c.request, origin, 'POST', `/api/join/${room.code}`, { name, avatarSeed: `${name}-seed` });
    const p = await c.newPage();
    await p.goto(`/play/${room.id}`);
    players[name] = p;
  }
  const anna = players.Anna as Page;
  const ben = players.Ben as Page;
  await anna.getByRole('button', { name: 'Ich bin bereit' }).click();
  await ben.getByRole('button', { name: 'Ich bin bereit' }).click();

  await host.goto(`/app/rooms/${room.id}`);
  await host.getByRole('button', { name: 'Spiel starten' }).waitFor();
  await sleep(500);
  await shoot(host, '20-host-lobby');
  await shoot(anna, '30-player-lobby', ['mobile', 'tablet']);
  await shoot(stage, '40-stage-lobby', ['stage', 'stage720'], ['dark']);

  const next = async (phase: string) => {
    await host.locator('body').press('n');
    await waitPhase(phase);
    await sleep(400);
  };
  await host.getByRole('button', { name: 'Spiel starten' }).click();
  await waitPhase('round_prep');
  await shoot(host, '21-host-prep', ['desktop', 'tablet']);
  await next('round_intro');
  await next('thinking');
  const add = ben.getByLabel('Neue Antwort notieren');
  for (const t of ['Berlin', 'Hamburg', 'München', 'Köln', 'Frankfurt am Main']) {
    await add.fill(t);
    await add.press('Enter');
  }
  await anna.locator('body').click({ position: { x: 5, y: 5 } });
  await sleep(800);
  await shoot(host, '22-host-thinking');
  await shoot(ben, '31-player-thinking', ['mobile', 'tablet']);
  await shoot(stage, '41-stage-thinking', ['stage', 'stage720'], ['dark']);
  await shoot(watch, '50-watch-thinking', ['mobile', 'desktop']);

  await next('thinking_done');
  await next('player_select');
  await shoot(host, '23-host-select', ['desktop']);
  await next('answering');
  const g = (await detail()).game;
  if (!g) throw new Error('Kein aktives Spiel');
  const activeName = g.players.find((p) => p.id === g.round?.activePlayerId)?.name ?? 'Anna';
  const active = players[activeName] as Page;
  const other = players[activeName === 'Anna' ? 'Ben' : 'Anna'] as Page;
  await shoot(active, '32-player-my-turn', ['mobile', 'tablet']);
  await shoot(other, '33-player-other-turn', ['mobile']);
  await shoot(host, '24-host-answering');

  const q = g.questions[g.round?.questionIndex ?? 0];
  await active.getByLabel('Deine Antwort').fill(q?.answers[0]?.text ?? 'x');
  await active.getByRole('button', { name: 'Abgeben' }).click();
  await waitPhase('answer_submitted');
  await sleep(400);
  await shoot(host, '25-host-submitted');
  await shoot(active, '34-player-reviewing', ['mobile']);
  await host.locator('body').press('Enter');
  await waitPhase('answering');
  await sleep(1200);
  await shoot(stage, '42-stage-revealed', ['stage', 'stage720'], ['dark']);
  await shoot(host, '26-host-after-correct', ['desktop']);

  await host.getByRole('button', { name: 'Runde beenden' }).first().click();
  await waitPhase('round_resolution');
  await sleep(400);
  await shoot(host, '27-host-resolution', ['desktop', 'mobile']);
  await shoot(stage, '43-stage-resolution', ['stage'], ['dark']);
  await next('standings');
  await shoot(stage, '44-stage-standings', ['stage'], ['dark']);
  await shoot(anna, '35-player-standings', ['mobile']);

  await host.getByRole('button', { name: 'Spiel beenden' }).first().click();
  await host.getByRole('alertdialog').getByRole('button', { name: 'Spiel beenden' }).click();
  await waitPhase('finished');
  await sleep(1200);
  await shoot(host, '28-host-finished', ['desktop', 'mobile']);
  await shoot(anna, '36-player-finished', ['mobile']);
  await shoot(stage, '45-stage-winner', ['stage', 'stage720'], ['dark']);
  await host.goto('/app/history');
  await host.waitForLoadState('networkidle');
  await shoot(host, '18-history-filled', ['desktop', 'mobile']);
} finally {
  await browser.close();
  await stack.stop();
}
