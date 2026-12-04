/**
 * Einzelmodus mit drei Spielern: Scheitert der Bieter, erhält jeder Gegner ⌊Gebot/2⌋ (Standard `failurePoints:
 * auto`). Gebote kommen von den Spielergeräten, die Kreuze erfasst die Regie (Shift+Enter im Erfassungsfeld).
 */
import { expect, test, type Page } from '@playwright/test';
import {
  bootStack,
  createRoom,
  expectAbsent,
  hostApi,
  hostKey,
  importSet,
  joinAs,
  loginHost,
  newContext,
  pace,
  Q,
  recordTraffic,
  setupAdmin,
  type HttpClient,
  type Stack,
} from './helpers.ts';

const NAMES = ['Ida', 'Jan', 'Kim'] as const;
type Name = (typeof NAMES)[number];
const BID = 3; // ungerade: ⌊3/2⌋ = 1 prüft das Abrunden
const HALF = Math.floor(BID / 2);

let stack: Stack;
let admin: HttpClient;

test.beforeAll(async ({ browserName: _b }, info) => {
  test.setTimeout(240_000);
  stack = await bootStack('solo', info);
  admin = await setupAdmin(stack);
});
test.afterAll(async () => {
  await stack.stop();
});

test('Einzelmodus: Bieter scheitert, jeder Gegner erhält das halbe Gebot (abgerundet)', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const setId = await importSet(admin, 'E2E Solo', [Q.monde]);
  const room = await createRoom(admin, {
    name: 'E2E-Einzel',
    questionSetId: setId,
    config: { teamMode: 'solo', rounds: 1 },
  });
  const api = hostApi(admin, room.id);
  const host = await loginHost(browser, stack.origin);
  await host.goto(`/app/rooms/${room.id}`);
  const stage = await (
    await newContext(browser, stack.origin, { viewport: { width: 1920, height: 1080 } })
  ).newPage();
  const stageTraffic = recordTraffic(stage);
  await stage.goto(`/display/${room.displayToken}`);

  const p = {} as Record<Name, Page>;
  for (const name of NAMES) {
    p[name] = await joinAs(browser, stack.origin, room, name);
    // Im Einzelmodus gibt es keine Teamwahl.
    await expect(p[name].getByRole('radio')).toHaveCount(0);
    await p[name].getByRole('button', { name: 'Ich bin bereit' }).click();
  }
  await expect(host.getByText('bereit', { exact: true })).toHaveCount(3);
  await host.getByRole('button', { name: 'Spiel starten' }).click();
  await api.phase('round_prep');
  for (const next of ['round_intro', 'thinking', 'bidding']) {
    await hostKey(host, 'n');
    await api.phase(next);
  }

  // Eröffnung: erste Seite in Beitrittsreihenfolge.
  const s = await api.state();
  const opener = s.sides.find((x) => x.id === s.round?.bidding?.turnSideId)?.name as Name;
  expect(opener).toBe('Ida');
  await expect(p.Ida.getByText('Du bist dran').first()).toBeVisible();
  await expect(p.Jan.getByRole('button', { name: 'Passen' })).toBeDisabled();
  for (let i = 1; i < BID; i++) await p.Ida.getByRole('button', { name: 'Gebot um 1 erhöhen' }).click();
  await p.Ida.getByRole('button', { name: `${String(BID)} bieten` }).click();
  await expect(p.Jan.getByText('Du bist dran').first()).toBeVisible();
  await p.Jan.getByRole('button', { name: 'Passen' }).click();
  await expect(p.Kim.getByText('Du bist dran').first()).toBeVisible();
  await p.Kim.getByRole('button', { name: 'Passen' }).click();
  await api.phase('proving');
  await expect(p.Ida.getByText(`Du musst ${String(BID)} Begriffe nennen.`)).toBeVisible();

  // Ein richtiger Begriff, dann drei falsche – mündlich genannt, von der Regie erfasst.
  const capture = host.getByRole('combobox', { name: 'Begriff erfassen' });
  await capture.fill('Quorvanth');
  await pace(host);
  await capture.press('Enter');
  await expect(capture).toHaveValue('');
  await expect(stage.getByText('Quorvanth').first()).toBeVisible();
  for (const [i, wrong] of ['Mondlos-1', 'Mondlos-2', 'Mondlos-3'].entries()) {
    await capture.fill(wrong);
    await pace(host);
    await capture.press('Shift+Enter');
    // Bis zur Bestätigung ist die Erfassung belegt; das dritte Kreuz beendet den Beweis.
    if (i < 2) await expect(capture).toHaveValue('');
    if (i < 2)
      await expect(p.Kim.getByRole('list', { name: `${String(i + 1)} von 3 Kreuzen` })).toBeVisible();
  }
  await api.phase('round_resolution');
  const st = await api.state();
  expect(st.round?.outcome).toMatchObject({ result: 'failure', correct: 1, strikes: 3, bid: BID });
  expect(await api.scores()).toEqual({ Ida: 0, Jan: HALF, Kim: HALF });
  await expect(p.Jan.getByText(`${String(HALF)} Punkte für dich`)).toBeVisible();
  await expect(p.Kim.getByText(`${String(HALF)} Punkte für dich`)).toBeVisible();
  await expect(p.Ida.getByText('Ida ist gescheitert (1 von 3).')).toBeVisible();

  await hostKey(host, 'n');
  await api.phase('standings');
  await hostKey(host, 'n');
  await api.phase('finished');

  // Endstand: Jan und Kim teilen sich Platz 1, Ida ist Dritte.
  const hostRows = host.getByRole('region', { name: /^Ergebnis/u }).getByRole('listitem');
  await expect(hostRows).toHaveCount(3);
  await expect(hostRows.nth(2)).toContainText('Ida');
  await expect(hostRows.nth(2)).toContainText('0');
  for (const i of [0, 1]) await expect(hostRows.nth(i)).toContainText(String(HALF));
  for (const name of NAMES) {
    const rows = p[name].getByRole('list', { name: 'Endstand' }).getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2)).toContainText('Ida');
    await expect(rows.nth(2)).toContainText('0 Pkt.');
    await expect(rows.filter({ hasText: 'Jan' })).toContainText(`${String(HALF)} Pkt.`);
    await expect(rows.filter({ hasText: 'Kim' })).toContainText(`${String(HALF)} Pkt.`);
  }
  await expect(p.Jan.getByText('Geteilter Sieg!')).toBeVisible();
  await expect(p.Ida.getByText('Platz 3 von 3')).toBeVisible();
  const stageRows = stage.getByRole('list', { name: 'Endstand' }).getByRole('listitem');
  await expect(stageRows).toHaveCount(3);
  await expect(stageRows.filter({ hasText: 'Jan' })).toContainText(String(HALF));
  await expect(stageRows.filter({ hasText: 'Kim' })).toContainText(String(HALF));
  await expect(stageRows.filter({ hasText: 'Ida' })).toContainText('0');
  await expect(stage.getByText('Geteilter Sieg')).toBeVisible();
  expectAbsent(await stageTraffic.all(), ['Belmyrask', 'Toskellune', 'Qvanth'], 'Präsentation');
});
