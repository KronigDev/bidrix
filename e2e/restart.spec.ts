/**
 * Serverneustart während einer laufenden Runde: Spielstand, Timer und private Listen werden aus PostgreSQL
 * wiederhergestellt; Browser verbinden sich selbst neu.
 */
import { expect, test } from '@playwright/test';
import { startStack, type Stack } from '../apps/web/scripts/stack.ts';
import { HttpClient } from '../scripts/load/client.ts';
import { hostCommand, SET, setFile } from './helpers.ts';

let stack: Stack;
const PW = 'neustart-e2e-2026';

test.beforeAll(async () => {
  test.setTimeout(240_000);
  stack = await startStack({ port: 8094 });
});

test.afterAll(async () => {
  await stack.stop();
});

test('laufendes Spiel übersteht einen Serverneustart', async ({ browser }) => {
  const mod = new HttpClient(stack.origin, stack.origin);
  await mod.request('POST', '/api/setup', { token: stack.setupToken, username: 'admin', password: PW });
  await mod.request('POST', '/api/auth/login', { username: 'admin', password: PW });
  const { id } = await mod.request<{ id: string }>('POST', '/api/question-sets/import/json', setFile());
  await mod.request('POST', `/api/question-sets/${id}/publish`);
  const { room } = await mod.request<{ room: { id: string; code: string } }>('POST', '/api/rooms', {
    name: 'Neustart',
    questionSetId: id,
    config: { rounds: 1, thinkingSeconds: 300 },
  });
  const game = async () =>
    (
      await mod.request<{
        game: {
          phase: string;
          version: number;
          timer: { deadlineAt: number | null; running: boolean } | null;
        } | null;
      }>('GET', `/api/rooms/${room.id}`)
    ).game;

  const ctx = await browser.newContext({
    baseURL: stack.origin,
    locale: 'de-DE',
    viewport: { width: 390, height: 844 },
  });
  const page = await ctx.newPage();
  // Vom Server bestätigte Notiz-Speicherungen: Ack-ID der notes:update-Nachricht → Inhalt.
  const pendingNotes = new Map<string, string>();
  const savedNotes: string[] = [];
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => {
      const m = /^42(\d+)\["notes:update",(.*)\]$/su.exec(String(f.payload));
      if (m?.[1] && m[2]) pendingNotes.set(m[1], m[2]);
    });
    ws.on('framereceived', (f) => {
      const m = /^43(\d+)\[\{"ok":true/u.exec(String(f.payload));
      const sent = m?.[1] ? pendingNotes.get(m[1]) : undefined;
      if (sent) savedNotes.push(sent);
    });
  });
  await page.goto(`/join/${room.code}`);
  await page.getByLabel('Dein Name').fill('Rita');
  await page.getByRole('button', { name: 'Mitspielen' }).click();
  await page.waitForURL(`**/play/${room.id}`);
  await page.getByRole('button', { name: 'Ich bin bereit' }).click();

  // Ein Spiel braucht mindestens zwei Spieler.
  await new HttpClient(stack.origin, stack.origin).request('POST', `/api/join/${room.code}`, {
    name: 'Rolf',
    avatarSeed: 'Rolf',
  });
  const { LiveClient } = await import('../scripts/load/client.ts');
  const host = await LiveClient.connect<{ version: number }>(
    stack.origin,
    stack.origin,
    { kind: 'host', roomId: room.id },
    mod.cookieHeader(),
  );
  for (const type of ['game.start', 'round.intro', 'thinking.start']) {
    const r = await hostCommand(host, { type });
    expect(r, `${type}: ${JSON.stringify(r)}`).toMatchObject({ ok: true });
  }
  host.close();

  await expect(page.getByText(SET.q1.prompt)).toBeVisible();
  const add = page.getByLabel('Neue Antwort notieren');
  for (const n of ['Vor-Neustart-1', 'Vor-Neustart-2']) {
    await add.fill(n);
    await add.press('Enter');
  }
  // Der Server hat die vollständige Liste bestätigt.
  await expect.poll(() => savedNotes.some((n) => n.includes('Vor-Neustart-2'))).toBe(true);
  const before = await game();
  expect(before?.phase).toBe('thinking');

  await stack.restartServer();

  // Wiederherstellung pausiert laufende Spiele (Plan 2): niemand verliert Zeit, die Regie setzt bewusst fort.
  const after = await game();
  expect(after?.phase).toBe('paused');
  expect(after?.version).toBeGreaterThan(before?.version ?? 0);
  await expect(page.getByText('Das Spiel ist pausiert.')).toBeVisible({ timeout: 30_000 });
  const host2 = await LiveClient.connect<{ version: number }>(
    stack.origin,
    stack.origin,
    { kind: 'host', roomId: room.id },
    mod.cookieHeader(),
  );
  expect(await hostCommand(host2, { type: 'game.resume' })).toMatchObject({ ok: true });
  host2.close();
  const resumed = await game();
  expect(resumed?.phase).toBe('thinking');
  expect(resumed?.timer?.running).toBe(true);
  expect(resumed?.timer?.deadlineAt ?? 0).toBeGreaterThan(Date.now() + 200_000);
  // Browser verbindet sich selbst neu; Liste kommt vom Server zurück, auch in einem frischen Tab.
  await expect(page.getByText('Vor-Neustart-1')).toBeVisible({ timeout: 30_000 });
  const fresh = await ctx.newPage();
  await fresh.goto(`/play/${room.id}`);
  await expect(fresh.getByText('Vor-Neustart-1')).toBeVisible();
  await expect(fresh.getByText('Vor-Neustart-2')).toBeVisible();
  await expect(fresh.getByText(SET.q1.prompt)).toBeVisible();
});
