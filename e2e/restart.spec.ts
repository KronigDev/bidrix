/**
 * Serverneustart mitten im Bieten: Die Wiederherstellung aus PostgreSQL pausiert das Spiel, Browser verbinden sich
 * selbst neu, die Regie setzt über das Pult fort – Gebote, Zug, Punkte und Listen sind unverändert.
 */
import { expect, test } from '@playwright/test';
import {
  bootStack,
  chooseTeam,
  createRoom,
  hostApi,
  hostSocket,
  hostKey,
  importSet,
  trackNotes,
  joinAs,
  loginHost,
  Q,
  setupAdmin,
  type HttpClient,
  type Stack,
} from './helpers.ts';

let stack: Stack;
let admin: HttpClient;

test.beforeAll(async ({ browserName: _b }, info) => {
  test.setTimeout(240_000);
  stack = await bootStack('restart', info);
  admin = await setupAdmin(stack);
});
test.afterAll(async () => {
  await stack.stop();
});

test('laufendes Spiel übersteht einen Serverneustart: pausiert, fortsetzbar, Zustand intakt', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const setId = await importSet(admin, 'E2E Neustart', [Q.monde]);
  const room = await createRoom(admin, {
    name: 'E2E-Neustart',
    questionSetId: setId,
    teamNames: ['Rot', 'Blau'],
    // Mit Bietzeit läuft im Bieten ein Timer: die Wiederherstellung pausiert dann (ohne Timer bliebe `bidding`).
    config: { rounds: 1, bidSeconds: 300 },
  });
  const api = hostApi(admin, room.id);
  const host = await loginHost(browser, stack.origin);
  await host.goto(`/app/rooms/${room.id}`);
  const lea = await joinAs(browser, stack.origin, room, 'Lea');
  const nora = await joinAs(browser, stack.origin, room, 'Nora');
  await chooseTeam(lea, 'Rot');
  await chooseTeam(nora, 'Blau');

  await host.getByRole('button', { name: 'Spiel starten' }).click();
  await api.phase('round_prep');
  for (const next of ['round_intro', 'thinking']) {
    await hostKey(host, 'n');
    await api.phase(next);
  }
  const notes = trackNotes(lea);
  await lea.reload();
  const add = lea.getByLabel('Neue Antwort notieren');
  await add.fill('Vor-Neustart-privat');
  await add.press('Enter');
  await expect(lea.getByRole('button', { name: 'Vor-Neustart-privat bearbeiten' })).toBeVisible();
  await notes.waitSaved('Vor-Neustart-privat');
  await lea.getByRole('tab', { name: /Teamliste/u }).click();
  await lea.getByLabel('In die Teamliste schreiben').fill('Vor-Neustart-Team');
  await lea.getByLabel('In die Teamliste schreiben').press('Enter');
  await expect(lea.getByRole('button', { name: 'Vor-Neustart-Team bearbeiten' })).toBeVisible();

  await hostKey(host, 'n');
  await api.phase('bidding');
  await lea.getByRole('button', { name: 'Gebot um 1 erhöhen' }).click();
  await lea.getByRole('button', { name: '2 bieten' }).click();
  await expect(nora.getByText('Ihr seid dran').first()).toBeVisible();
  const before = await api.state();
  expect(before.round?.bidding).toMatchObject({ highBid: 2, turnSideId: await api.sideId('Blau') });

  await stack.restartServer();

  // Wiederherstellung pausiert: niemand verliert Zeit, die Regie setzt bewusst fort.
  const after = await api.state();
  expect(after.phase).toBe('paused');
  expect(after.paused?.resumePhase).toBe('bidding');
  expect(after.version).toBeGreaterThan(before.version);
  await expect(lea.getByText('Das Spiel ist pausiert.')).toBeVisible({ timeout: 30_000 });
  await expect(nora.getByText('Das Spiel ist pausiert.')).toBeVisible({ timeout: 30_000 });

  await host.getByRole('button', { name: 'Fortsetzen' }).first().click({ timeout: 30_000 });
  await api.phase('bidding');
  const resumed = await api.state();
  expect(resumed.round?.bidding).toEqual(before.round?.bidding);
  expect(resumed.sides).toEqual(before.sides);
  const timer = (resumed as unknown as { timer: { kind: string; running: boolean } | null }).timer;
  expect(timer).toMatchObject({ kind: 'bid', running: true });
  expect(resumed.players.map((x) => [x.name, x.sideId])).toEqual(
    before.players.map((x) => [x.name, x.sideId]),
  );

  // Browser sind wieder verbunden; Listen kommen vom Server zurück, auch in einem frischen Tab.
  await expect(nora.getByText('Ihr seid dran').first()).toBeVisible();
  const fresh = await lea.context().newPage();
  await fresh.goto(`/play/${room.id}`);
  await expect(
    fresh.getByRole('checkbox', { name: 'Vor-Neustart-privat als verwendet markieren' }),
  ).toBeVisible();
  await fresh.getByRole('tab', { name: /Teamliste/u }).click();
  await expect(
    fresh.getByRole('checkbox', { name: 'Vor-Neustart-Team als verwendet markieren' }),
  ).toBeVisible();

  // Das Spiel läuft normal weiter.
  await nora.getByRole('button', { name: 'Passen' }).click();
  await api.phase('proving');
  expect((await api.state()).round?.proving).toMatchObject({ sideId: await api.sideId('Rot'), target: 2 });
});

test('Neustart im Bieten ohne Bietzeit: keine Pause, Zustand intakt, Spiel läuft weiter', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const setId = await importSet(admin, 'E2E Neustart ohne Timer', [Q.ozeane]);
  const room = await createRoom(admin, {
    name: 'E2E-Neustart-ohne-Timer',
    questionSetId: setId,
    teamNames: ['Rot', 'Blau'],
    config: { rounds: 1 },
  });
  const api = hostApi(admin, room.id);
  const lea = await joinAs(browser, stack.origin, room, 'Lea');
  const nora = await joinAs(browser, stack.origin, room, 'Nora');
  await chooseTeam(lea, 'Rot');
  await chooseTeam(nora, 'Blau');
  const host = await hostSocket(stack, admin, room.id);
  for (const type of ['game.start', 'round.intro', 'thinking.start', 'thinking.end'])
    await host.run({ type });
  await api.phase('bidding');
  await lea.getByRole('button', { name: 'Gebot um 1 erhöhen' }).click();
  await lea.getByRole('button', { name: '2 bieten' }).click();
  await expect(nora.getByText('Ihr seid dran').first()).toBeVisible();
  const before = await api.state();
  expect((before as unknown as { timer: unknown }).timer ?? null).toBeNull();
  host.close();

  await stack.restartServer();

  // Ohne laufenden Timer verliert niemand Zeit: die Wiederherstellung lässt das Bieten offen.
  const after = await api.state();
  expect(after.phase).toBe('bidding');
  expect(after.paused).toBeNull();
  expect(after.round?.bidding).toEqual(before.round?.bidding);
  expect(after.sides).toEqual(before.sides);
  expect(after.players.map((x) => [x.name, x.sideId])).toEqual(before.players.map((x) => [x.name, x.sideId]));

  // Browser verbinden sich selbst neu und spielen weiter.
  await expect(lea.getByText('Das Spiel ist pausiert.')).toHaveCount(0);
  await nora.getByRole('button', { name: 'Passen' }).click({ timeout: 30_000 });
  await api.phase('proving');
  expect((await api.state()).round?.proving).toMatchObject({ sideId: await api.sideId('Rot'), target: 2 });
});
