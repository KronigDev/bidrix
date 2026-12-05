/**
 * Visuelle Abnahme: startet den echten Stack, spielt eine Teamrunde durch (Regie über einen eigenen Socket,
 * Spieler über die echte Oberfläche) und fotografiert jede Ansicht in hell/dunkel × fünf Viewports.
 * Ziel: `SCREENS_OUT` oder apps/web/screens/ (git-ignoriert).
 * Aufruf: pnpm --filter @bidrix/web build && node apps/web/scripts/screens.ts [filter]
 */
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startStack } from './stack.ts';
import { HttpClient, LiveClient } from '../../../scripts/load/client.ts';

const OUT = resolve(process.env.SCREENS_OUT ?? resolve(import.meta.dirname, '../screens'));
const filter = process.argv[2] ?? '';
const VIEWPORTS = {
  mobile: { width: 375, height: 812 },
  tablet: { width: 768, height: 1024 },
  laptop: { width: 1280, height: 800 },
  desktop: { width: 1440, height: 900 },
  wide: { width: 1920, height: 1080 },
  stage720: { width: 1280, height: 720 },
} as const;
type Vp = keyof typeof VIEWPORTS;
/** Die fünf Abnahme-Viewports; `stage720` nur zusätzlich für die Präsentation. */
const ALL: Vp[] = ['mobile', 'tablet', 'laptop', 'desktop', 'wide'];
const PHONE: Vp[] = ['mobile', 'tablet'];
const STAGE: Vp[] = ['wide', 'stage720'];
const THEMES = ['light', 'dark'] as const;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let count = 0;
async function shoot(page: Page, name: string, vps: Vp[] = ALL) {
  if (filter && !name.includes(filter)) return;
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    for (const vp of vps) {
      await page.setViewportSize(VIEWPORTS[vp]);
      await sleep(350);
      // Präsentation ist eine feste Leinwand; alles andere als ganze Seite.
      const full = !page.url().includes('/display/');
      await page.screenshot({ path: `${OUT}/${name}-${vp}-${theme}.png`, fullPage: full });
      count++;
    }
  }
  process.stdout.write(`✓ ${name}\n`);
}

interface HostState {
  phase: string;
  version: number;
  sides: { id: string; name: string }[];
  players: { id: string; name: string; sideId: string | null }[];
  questions: { answers: { id: string; text: string }[] }[];
  round: {
    questionIndex: number;
    proving: { attempts: { id: string; text: string; verdict: string }[] } | null;
  } | null;
}

const stack = await startStack({ port: 8091 });
const { origin } = stack;
const browser = await chromium.launch();
try {
  await mkdir(OUT, { recursive: true });
  const ctx = async (vp: Vp = 'desktop', cookies?: HttpClient): Promise<BrowserContext> => {
    const c = await browser.newContext({ baseURL: origin, viewport: VIEWPORTS[vp], locale: 'de-DE' });
    if (cookies) {
      const host = new URL(origin).hostname;
      await c.addCookies(
        cookies
          .cookieHeader()
          .split('; ')
          .filter(Boolean)
          .map((kv) => {
            const [name, ...v] = kv.split('=');
            return { name: name ?? '', value: v.join('='), domain: host, path: '/' };
          }),
      );
    }
    return c;
  };
  const settle = async (page: Page) => {
    await page.waitForLoadState('networkidle');
    await sleep(300);
  };

  // Öffentlich
  const pub = await (await ctx()).newPage();
  for (const [path, name] of [
    ['/setup', '01-setup'],
    ['/', '02-landing'],
    ['/join', '03-join'],
    ['/login', '04-login'],
    ['/gibt-es-nicht', '06-not-found'],
  ] as const) {
    await pub.goto(path);
    await settle(pub);
    await shoot(pub, name);
  }

  // Admin anlegen
  const admin = new HttpClient(origin, origin);
  await admin.request('POST', '/api/setup', {
    token: stack.setupToken,
    username: 'moderation',
    password: 'bidrix-screens-2026',
  });
  await admin.request('POST', '/api/auth/login', { username: 'moderation', password: 'bidrix-screens-2026' });
  const { sets } = await admin.request<{ sets: { id: string }[] }>(
    'GET',
    '/api/question-sets?status=published',
  );
  const set = sets[0];
  if (!set) throw new Error('Keine veröffentlichten Fragensets – SEED_CONTENT aktiv?');

  const hostCtx = await ctx('desktop', admin);
  const host = await hostCtx.newPage();
  for (const [path, name] of [
    ['/app', '10-dashboard-empty'],
    ['/app/sets', '11-sets'],
    [`/app/sets/${set.id}`, '12-set-detail'],
    [`/app/sets/${set.id}/edit`, '13-set-editor'],
    ['/app/settings', '15-settings'],
    ['/app/admin', '16-admin'],
  ] as const) {
    await host.goto(path);
    await settle(host);
    await shoot(host, name);
  }

  // Raum mit zwei Teams
  const { room } = await admin.request<{
    room: { id: string; code: string; displayToken: string; spectatorToken: string };
  }>('POST', '/api/rooms', {
    name: 'Spieleabend',
    questionSetId: set.id,
    spectatorsEnabled: true,
    teamNames: ['Eulen', 'Füchse'],
    config: { rounds: 1 },
  });
  const state = async () => {
    const { game } = await admin.request<{ game: HostState | null }>('GET', `/api/rooms/${room.id}`);
    return game;
  };
  const waitPhase = async (phase: string) => {
    for (let i = 0; i < 75; i++) {
      const g = await state();
      if ((g?.phase ?? 'finished') === phase) return;
      await sleep(200);
    }
    throw new Error(`Phase ${phase} nicht erreicht`);
  };
  const hostLive = await LiveClient.connect<{ version: number }>(
    origin,
    origin,
    { kind: 'host', roomId: room.id },
    admin.cookieHeader(),
  );
  const run = async (command: Record<string, unknown>) => {
    if (!hostLive.view) await hostLive.waitVersion(0);
    const r = await hostLive.command({ ...command, expectedVersion: hostLive.view?.version ?? 0 });
    if (!r.ok) throw new Error(`${String(command.type)}: ${JSON.stringify(r)}`);
    await hostLive.waitVersion(r.version);
    await sleep(500);
  };

  await host.goto('/app');
  await settle(host);
  await shoot(host, '17-dashboard');

  const stage = await (await ctx('wide')).newPage();
  await stage.goto(`/display/${room.displayToken}`);
  const obs = await (await ctx('wide')).newPage();
  await obs.goto(`/display/${room.displayToken}?transparent=1`);
  const watch = await (await ctx('mobile')).newPage();
  await watch.goto(`/watch/${room.spectatorToken}`);

  const joinPage = await (await ctx('mobile')).newPage();
  await joinPage.goto(`/join/${room.code}`);
  await settle(joinPage);
  await shoot(joinPage, '05-join-code');

  // Vier Spieler, abwechselnd Eulen und Füchse; Anna und Cem sind Eulen.
  const lobby = await state();
  const players: Record<string, Page> = {};
  for (const [i, name] of ['Anna', 'Ben', 'Cem', 'Dora'].entries()) {
    const http = new HttpClient(origin, origin, `10.8.0.${String(i + 1)}`);
    const { participantId } = await http.request<{ participantId: string }>(
      'POST',
      `/api/join/${room.code}`,
      {
        name,
        avatarSeed: `${name}-seed`,
      },
    );
    await admin.request('PATCH', `/api/rooms/${room.id}/participants/${participantId}`, {
      teamId: lobby?.sides[i % 2]?.id,
    });
    const p = await (await ctx('mobile', http)).newPage();
    await p.goto(`/play/${room.id}`);
    players[name] = p;
  }
  const anna = players.Anna as Page;
  const ben = players.Ben as Page;
  await anna.getByRole('button', { name: 'Ich bin bereit' }).click();

  await host.goto(`/app/rooms/${room.id}`);
  await host.getByRole('button', { name: 'Spiel starten' }).waitFor();
  await sleep(500);
  await shoot(host, '20-host-lobby');
  await shoot(anna, '30-player-lobby', PHONE);
  await shoot(watch, '50-watch-lobby');
  await shoot(stage, '40-stage-lobby', STAGE);

  await run({ type: 'game.start' });
  await shoot(host, '21-host-prep');
  await shoot(stage, '41-stage-prep', STAGE);
  await run({ type: 'round.intro' });
  await shoot(host, '22-host-intro');
  await shoot(stage, '42-stage-intro', STAGE);
  await run({ type: 'thinking.start' });

  const add = ben.getByLabel('Neue Antwort notieren');
  for (const t of ['Berlin', 'Hamburg', 'München', 'Köln', 'Frankfurt am Main']) {
    await add.fill(t);
    await add.press('Enter');
  }
  await anna.getByRole('tab', { name: /Teamliste/u }).click();
  const teamAdd = anna.getByLabel('In die Teamliste schreiben');
  for (const t of ['Team-Idee eins', 'Team-Idee zwei']) {
    await teamAdd.fill(t);
    await teamAdd.press('Enter');
  }
  await sleep(800);
  await shoot(host, '23-host-thinking');
  await shoot(ben, '31-player-thinking', PHONE);
  await shoot(anna, '32-player-teamlist', PHONE);
  await shoot(stage, '43-stage-thinking', STAGE);
  await shoot(watch, '51-watch-thinking');

  await run({ type: 'thinking.end' });
  await waitPhase('bidding');
  await anna.getByRole('tab', { name: /Meine Liste/u }).click();
  await sleep(400);
  await shoot(anna, '33-player-bid-mine', PHONE);
  await shoot(ben, '34-player-bid-waiting', ['mobile']);
  await shoot(host, '24-host-bidding');
  await anna.getByRole('button', { name: 'Gebot um 1 erhöhen' }).click();
  await anna.getByRole('button', { name: /^\d+ bieten$/u }).click();
  await sleep(600);
  await shoot(stage, '44-stage-bidding', STAGE);
  await shoot(watch, '52-watch-bidding');
  await ben.getByRole('button', { name: 'Passen' }).click();
  await waitPhase('proving');

  const g = await state();
  const q = g?.questions[g.round?.questionIndex ?? 0];
  const answers = q?.answers ?? [];
  const proofInput = anna.getByLabel('Begriff einreichen');
  await proofInput.fill(answers[0]?.text ?? 'x');
  await proofInput.press('Enter');
  await sleep(600);
  await shoot(anna, '35-player-proving-pending', PHONE);
  await shoot(host, '25-host-proving-pending');
  const pending = (await state())?.round?.proving?.attempts.find((a) => a.verdict === 'pending');
  if (pending)
    await run({ type: 'proof.judge', attemptId: pending.id, verdict: 'correct', answerId: answers[0]?.id });
  await run({ type: 'proof.record', text: 'Atlantis', verdict: 'wrong' });
  await shoot(anna, '36-player-proving', PHONE);
  await shoot(ben, '37-player-proving-other', ['mobile']);
  await shoot(host, '26-host-proving');
  await shoot(stage, '45-stage-proving', STAGE);
  await shoot(obs, '46-stage-obs-transparent', ['wide']);
  await shoot(watch, '53-watch-proving');

  await run({ type: 'game.pause' });
  await shoot(host, '27-host-paused', ['desktop', 'mobile']);
  await shoot(stage, '47-stage-paused', ['wide']);
  await run({ type: 'game.resume' });

  for (const a of answers.slice(1)) {
    if ((await state())?.phase !== 'proving') break;
    await run({ type: 'proof.record', text: a.text, answerId: a.id });
  }
  if ((await state())?.phase === 'proving') await run({ type: 'proof.end', result: 'success' });
  await waitPhase('round_resolution');
  await shoot(host, '28-host-resolution');
  await shoot(anna, '38-player-resolution', PHONE);
  await shoot(stage, '48-stage-resolution', STAGE);
  await run({ type: 'reveal.all' });
  await shoot(host, '28b-host-resolution-revealed', ['desktop', 'mobile']);
  await shoot(stage, '48b-stage-revealed', STAGE);
  await shoot(watch, '54-watch-resolution');

  await run({ type: 'standings.show' });
  await shoot(host, '29-host-standings', ['desktop', 'mobile']);
  await shoot(anna, '39-player-standings', ['mobile']);
  await shoot(stage, '49-stage-standings', STAGE);

  await run({ type: 'round.next' });
  await waitPhase('finished');
  await sleep(1200);
  await shoot(host, '29b-host-finished');
  await shoot(anna, '39b-player-finished', PHONE);
  await shoot(stage, '49b-stage-winner', STAGE);
  await shoot(watch, '55-watch-finished');
  hostLive.close();

  await host.goto('/app/history');
  await settle(host);
  await shoot(host, '18-history-filled');
  const detailLink = host.getByRole('link').filter({ hasText: 'Spieleabend' }).first();
  if (await detailLink.count()) {
    await detailLink.click();
    await settle(host);
    await shoot(host, '19-history-detail');
  }
  process.stdout.write(`${String(count)} Aufnahmen nach ${OUT}\n`);
} finally {
  await browser.close();
  await stack.stop();
}
