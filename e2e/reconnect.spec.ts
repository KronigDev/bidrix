/**
 * Ein Spieler lädt während der Bietphase neu: Er bleibt derselbe Teilnehmer im selben Team, sieht seine private und
 * die Teamliste wieder und kann weiter bieten. Die Regie steuert hier über ihren Socket (Ablauf ist nicht Thema).
 */
import { expect, test } from '@playwright/test';
import {
  bootStack,
  chooseTeam,
  createRoom,
  hostApi,
  hostSocket,
  importSet,
  joinAs,
  Q,
  setupAdmin,
  trackNotes,
  type HttpClient,
  type Stack,
} from './helpers.ts';

let stack: Stack;
let admin: HttpClient;

test.beforeAll(async ({ browserName: _b }, info) => {
  test.setTimeout(240_000);
  stack = await bootStack('reconnect', info);
  admin = await setupAdmin(stack);
});
test.afterAll(async () => {
  await stack.stop();
});

test('Neuladen während des Bietens: Identität, Team und Listen bleiben', async ({ browser }) => {
  const setId = await importSet(admin, 'E2E Reconnect', [Q.monde]);
  const room = await createRoom(admin, {
    name: 'E2E-Reconnect',
    questionSetId: setId,
    teamNames: ['Rot', 'Blau'],
    config: { rounds: 1 },
  });
  const api = hostApi(admin, room.id);
  const lea = await joinAs(browser, stack.origin, room, 'Lea');
  const max = await joinAs(browser, stack.origin, room, 'Max');
  const nora = await joinAs(browser, stack.origin, room, 'Nora');
  for (const [page, team] of [
    [lea, 'Rot'],
    [max, 'Rot'],
    [nora, 'Blau'],
  ] as const) {
    await chooseTeam(page, team);
  }

  const host = await hostSocket(stack, admin, room.id);
  for (const type of ['game.start', 'round.intro', 'thinking.start']) await host.run({ type });
  await expect(lea.getByText(Q.monde.prompt)).toBeVisible();

  const notes = trackNotes(lea);
  await lea.reload();
  // Listen füllen: privat (nur Lea) und Teamliste (Lea + Max).
  const add = lea.getByLabel('Neue Antwort notieren');
  await add.fill('Lea-privat-1');
  await add.press('Enter');
  await expect(lea.getByRole('button', { name: 'Lea-privat-1 bearbeiten' })).toBeVisible();
  await lea.getByRole('tab', { name: /Teamliste/u }).click();
  const team = lea.getByLabel('In die Teamliste schreiben');
  await team.fill('Rot-von-Lea');
  await team.press('Enter');
  await max.getByRole('tab', { name: /Teamliste/u }).click();
  await max.getByLabel('In die Teamliste schreiben').fill('Rot-von-Max');
  await max.getByLabel('In die Teamliste schreiben').press('Enter');
  await expect(lea.getByRole('button', { name: 'Rot-von-Max bearbeiten' })).toBeVisible();
  // Private Liste ist gespeichert (Server bestätigt), bevor die Überlegungszeit endet.
  await notes.waitSaved('Lea-privat-1');

  await host.run({ type: 'thinking.end' });
  await api.phase('bidding');
  await lea.getByRole('button', { name: 'Gebot um 1 erhöhen' }).click();
  await lea.getByRole('button', { name: '2 bieten' }).click();
  await expect(nora.getByText('Ihr seid dran').first()).toBeVisible();

  const meBefore = await lea.request.get(`/api/play/${room.id}/me`).then((r) => r.json() as Promise<unknown>);
  const sideBefore = (await api.state()).players.find((x) => x.name === 'Lea')?.sideId;
  expect(sideBefore).toBe(await api.sideId('Rot'));

  // Der Client puffert die private Liste in sessionStorage: leeren, damit sie nachweislich vom Server kommt.
  await lea.evaluate(() => {
    sessionStorage.clear();
  });
  await lea.reload();

  // Gleiche Identität und gleiches Team, kein zweiter Teilnehmer.
  const meAfter = await lea.request.get(`/api/play/${room.id}/me`).then((r) => r.json() as Promise<unknown>);
  expect(meAfter).toEqual(meBefore);
  const after = await api.state();
  expect(after.players.filter((x) => x.name === 'Lea')).toHaveLength(1);
  expect(after.players.find((x) => x.name === 'Lea')?.sideId).toBe(sideBefore);
  await expect(lea.getByText('Am Zug: Blau – ihr wartet.')).toBeVisible();

  // Listen sind wieder da (in der Bietphase gesperrt, Abhaken bleibt möglich).
  await lea.getByRole('tab', { name: /Teamliste/u }).click();
  await expect(lea.getByRole('checkbox', { name: 'Rot-von-Lea als verwendet markieren' })).toBeVisible();
  await expect(lea.getByRole('checkbox', { name: 'Rot-von-Max als verwendet markieren' })).toBeVisible();
  await lea.getByRole('tab', { name: /Meine Liste/u }).click();
  await expect(lea.getByRole('checkbox', { name: 'Lea-privat-1 als verwendet markieren' })).toBeVisible();

  // Nach dem Neuladen bietet Lea normal weiter.
  // Der Stepper startet beim kleinsten gültigen Gebot (3).
  await nora.getByRole('button', { name: '3 bieten' }).click();
  await expect(lea.getByText('Ihr seid dran').first()).toBeVisible();
  await lea.getByRole('button', { name: '4 bieten' }).click();
  await expect
    .poll(async () => (await api.state()).round?.bidding)
    .toMatchObject({ highBid: 4, highSideId: sideBefore });
  host.close();
});
