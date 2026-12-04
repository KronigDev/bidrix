/**
 * Komplettes Teamspiel gegen den echten Server mit PostgreSQL: Regie, vier Spieler in zwei Teams und die
 * Präsentation, jeweils eigener Browser-Kontext. Drei Runden decken Erfolg, Misserfolg durch drei Kreuze und die
 * Regie-Stellvertretung ab; Teamlisten sind live für Mitglieder und unsichtbar für das Gegnerteam.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  bootStack,
  chooseTeam,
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

const SET_TITLE = 'E2E Xylarion';
const TEAMS = { a: 'Eulen', b: 'Füchse' } as const;
const MEMBERS = { Anna: TEAMS.a, Ben: TEAMS.a, Cem: TEAMS.b, Dora: TEAMS.b } as const;
type Name = keyof typeof MEMBERS;
const NAMES = Object.keys(MEMBERS) as Name[];

/** Teamlisten-Einträge, die nur das eigene Team sehen darf. */
const EULEN_SECRET = 'Eulen-Geheimtipp';
const FUCHS_SECRET = 'Fuchs-Geheimtipp';

let stack: Stack;
let admin: HttpClient;

test.beforeAll(async ({ browserName: _b }, info) => {
  test.setTimeout(240_000);
  stack = await bootStack('game', info);
  admin = await setupAdmin(stack);
  await importSet(admin, SET_TITLE, [Q.monde, Q.ozeane, Q.gebirge]);
});
test.afterAll(async () => {
  await stack.stop();
});

test('Teamspiel: Teamlisten, Erfolg, drei Kreuze, Regie-Stellvertretung, Endstand', async ({ browser }) => {
  test.setTimeout(360_000);
  const host = await loginHost(browser, stack.origin);

  let roomId = '';
  await test.step('Regie öffnet einen Teamraum über den Dialog', async () => {
    await host.getByRole('button', { name: 'Raum erstellen' }).first().click();
    const dialog = host.getByRole('dialog');
    await dialog.getByLabel('Raumname').fill('E2E-Teamabend');
    await dialog.getByLabel('Fragenset').selectOption({ label: `${SET_TITLE} (3)` });
    await dialog.getByLabel('Name Team 1').fill(TEAMS.a);
    await dialog.getByLabel('Name Team 2').fill(TEAMS.b);
    await dialog.getByRole('button', { name: 'Raum öffnen' }).click();
    await host.waitForURL(/\/app\/rooms\/[^/]+$/u);
    roomId = new URL(host.url()).pathname.split('/').pop() ?? '';
  });
  const api = hostApi(admin, roomId);
  const { room } = await admin.request<{ room: { code: string; displayToken: string } }>(
    'GET',
    `/api/rooms/${roomId}`,
  );

  const stage = await (
    await newContext(browser, stack.origin, { viewport: { width: 1920, height: 1080 } })
  ).newPage();
  const stageTraffic = recordTraffic(stage);
  await stage.goto(`/display/${room.displayToken}`);

  const p = {} as Record<Name, Page>;
  const traffic = {} as Record<Name, ReturnType<typeof recordTraffic>>;
  await test.step('Vier Spieler treten bei und wählen ihr Team', async () => {
    for (const name of NAMES) {
      p[name] = await joinAs(browser, stack.origin, { id: roomId, code: room.code }, name);
      traffic[name] = recordTraffic(p[name]);
      await p[name].reload();
      await chooseTeam(p[name], MEMBERS[name]);
      await p[name].getByRole('button', { name: 'Ich bin bereit' }).click();
    }
    // Präsentation zeigt die Teams mit ihren Mitgliedern.
    for (const name of NAMES) await expect(stage.getByText(name).first()).toBeVisible();
    await expect(host.getByText('bereit', { exact: true })).toHaveCount(4);
  });

  await test.step('Regie startet; Runde 1 beginnt', async () => {
    await host.getByRole('button', { name: 'Spiel starten' }).click();
    await api.phase('round_prep');
    await hostKey(host, 'n');
    await api.phase('round_intro');
    await expect(stage.getByText(Q.monde.prompt)).toBeVisible();
    await expect(p.Dora.getByText(Q.monde.prompt)).toBeVisible();
    await hostKey(host, 'n');
    await api.phase('thinking');
  });

  const teamTab = (name: Name) => p[name].getByRole('tab', { name: /Teamliste/u });
  const addTeamNote = async (name: Name, text: string) => {
    await teamTab(name).click();
    const field = p[name].getByLabel('In die Teamliste schreiben');
    await field.fill(text);
    await field.press('Enter');
    await expect(p[name].getByRole('button', { name: `${text} bearbeiten` })).toBeVisible();
  };

  await test.step('Teamliste: live bei Mitgliedern, unsichtbar für das andere Team', async () => {
    await addTeamNote('Anna', 'Quorvanth');
    await addTeamNote('Anna', EULEN_SECRET);
    await addTeamNote('Cem', FUCHS_SECRET);
    // Mitspieler sieht die Einträge ohne Neuladen, mit Verfasser.
    await teamTab('Ben').click();
    await expect(p.Ben.getByRole('button', { name: `${EULEN_SECRET} bearbeiten` })).toBeVisible();
    await expect(p.Ben.getByText('von Anna').first()).toBeVisible();
    // Ben ergänzt; Anna sieht es live.
    await addTeamNote('Ben', 'Belmyrask');
    await expect(p.Anna.getByRole('button', { name: 'Belmyrask bearbeiten' })).toBeVisible();
    await teamTab('Dora').click();
    await expect(p.Dora.getByRole('button', { name: `${FUCHS_SECRET} bearbeiten` })).toBeVisible();
    // Gegnerteam: weder im DOM noch im Netzwerkverkehr.
    for (const n of ['Cem', 'Dora'] as const) {
      await expect(p[n].getByText(EULEN_SECRET)).toHaveCount(0);
      expectAbsent(await traffic[n].all(), [EULEN_SECRET], `Verkehr von ${n}`);
    }
    for (const n of ['Anna', 'Ben'] as const) {
      await expect(p[n].getByText(FUCHS_SECRET)).toHaveCount(0);
      expectAbsent(await traffic[n].all(), [FUCHS_SECRET], `Verkehr von ${n}`);
    }
    expectAbsent(await stageTraffic.all(), [EULEN_SECRET, FUCHS_SECRET], 'Präsentation');
    // Positivkontrolle: der Mitschnitt sieht die Teamliste des eigenen Teams.
    expect(await traffic.Ben.all()).toContain(EULEN_SECRET);
  });

  await test.step('Runde 1: Eulen bieten 2, Füchse passen, Beweis gelingt → Eulen +2', async () => {
    await hostKey(host, 'n'); // Bieten starten
    await api.phase('bidding');
    await expect(p.Anna.getByText('Ihr seid dran').first()).toBeVisible();
    await p.Anna.getByRole('button', { name: 'Gebot um 1 erhöhen' }).click();
    await p.Anna.getByRole('button', { name: '2 bieten' }).click();
    await expect(stage.getByRole('list', { name: 'Gebotsverlauf' }).getByText('2').first()).toBeVisible();
    await expect(p.Cem.getByText('Ihr seid dran').first()).toBeVisible();
    await p.Cem.getByRole('button', { name: 'Passen' }).click();
    await api.phase('proving');

    // Anna reicht einen Teamlisten-Eintrag per Antippen ein, Ben tippt einen Begriff.
    await teamTab('Anna').click();
    await p.Anna.getByRole('button', { name: 'Quorvanth einreichen' }).click();
    const verdicts = host.getByRole('group', { name: 'Urteil' });
    await expect(verdicts.getByRole('button', { name: /^Richtig: Quorvanth/u })).toBeVisible();
    await pace(host);
    await verdicts.getByRole('button', { name: /^Richtig: Quorvanth/u }).click();
    await expect(stage.getByText('Quorvanth').first()).toBeVisible();

    await p.Ben.getByLabel('Begriff einreichen').fill('Belmyrask');
    await p.Ben.getByRole('button', { name: 'Einreichen', exact: true }).click();
    await expect(p.Anna.getByText('Wartet auf die Regie')).toBeVisible();
    await expect(verdicts.getByRole('button', { name: /^Richtig: Belmyrask/u })).toBeVisible();
    await pace(host);
    await verdicts.getByRole('button', { name: /^Richtig: Belmyrask/u }).click();
    await api.phase('round_resolution');
    expect(await api.scores()).toEqual({ [TEAMS.a]: 2, [TEAMS.b]: 0 });
    await expect(stage.getByText('Geschafft').first()).toBeVisible();
    await expect(p.Dora.getByText(`${TEAMS.a} haben 2 von 2 geschafft.`)).toBeVisible();
    await expect(p.Anna.getByText('2 Punkte für euch')).toBeVisible();
  });

  const nextRound = async (prompt: string) => {
    await hostKey(host, 'n');
    await api.phase('standings');
    await expect(stage.getByRole('heading', { name: 'Zwischenstand' })).toBeVisible();
    await hostKey(host, 'n');
    await api.phase('round_prep');
    await hostKey(host, 'n');
    await api.phase('round_intro');
    await expect(p.Anna.getByText(prompt)).toBeVisible();
    await hostKey(host, 'n');
    await api.phase('thinking');
    await hostKey(host, 'n');
    await api.phase('bidding');
  };

  await test.step('Runde 2: Füchse bieten 3 und scheitern an drei Kreuzen → Eulen +3', async () => {
    await nextRound(Q.ozeane.prompt);
    await expect(p.Dora.getByText('Ihr seid dran').first()).toBeVisible();
    await p.Dora.getByRole('button', { name: 'Gebot um 1 erhöhen' }).click();
    await p.Dora.getByRole('button', { name: 'Gebot um 1 erhöhen' }).click();
    await p.Dora.getByRole('button', { name: '3 bieten' }).click();
    await p.Ben.getByRole('button', { name: 'Passen' }).click();
    await api.phase('proving');

    const verdicts = host.getByRole('group', { name: 'Urteil' });
    for (const [i, who] of (['Cem', 'Dora', 'Cem'] as const).entries()) {
      const guess = `Irrmeer-${String(i + 1)}`;
      await p[who].getByLabel('Begriff einreichen').fill(guess);
      await p[who].getByRole('button', { name: 'Einreichen', exact: true }).click();
      await expect(host.getByRole('listbox', { name: 'Eingang' }).getByText(guess)).toBeVisible();
      await pace(host);
      await verdicts.getByRole('button', { name: /^Falsch/u }).click();
      if (i < 2)
        await expect(stage.getByRole('list', { name: `${String(i + 1)} von 3 Kreuzen` })).toBeVisible();
    }
    await api.phase('round_resolution');
    const s = await api.state();
    expect(s.round?.outcome).toMatchObject({ result: 'failure' });
    expect(await api.scores()).toEqual({ [TEAMS.a]: 5, [TEAMS.b]: 0 });
    await expect(stage.getByText('Gescheitert').first()).toBeVisible();
    await expect(p.Anna.getByText('3 Punkte für euch')).toBeVisible();
  });

  await test.step('Runde 3: Regie bietet und erfasst stellvertretend → Füchse +2', async () => {
    await nextRound(Q.gebirge.prompt);
    // Eröffnung rotiert zu den Eulen; die Regie erfasst alle Gebote und Pässe (Gebotsfeld + Enter).
    const bidField = (side: string) => host.getByLabel(`Gebot für ${side}`);
    await bidField(TEAMS.a).fill('1');
    await pace(host);
    await bidField(TEAMS.a).press('Enter');
    await expect(bidField(TEAMS.b)).toBeVisible();
    // Ein Gebot gilt erst mit der Bestätigung als erfasst (Knopf „beschäftigt“); erst dann das nächste.
    await expect(host.locator('button[aria-busy="true"]')).toHaveCount(0);
    await bidField(TEAMS.b).fill('2');
    await pace(host);
    await bidField(TEAMS.b).press('Enter');
    await expect(bidField(TEAMS.a)).toBeVisible();
    await expect(host.locator('button[aria-busy="true"]')).toHaveCount(0);
    // Gebote der Regie stehen als solche in der öffentlichen Leiter der Spieler.
    await expect(p.Cem.getByRole('list', { name: 'Gebote' }).getByText('Regie')).toHaveCount(2);
    await pace(host);
    await host.getByRole('button', { name: 'Passen', exact: true }).click();
    await api.phase('proving');
    const st = await api.state();
    expect(st.round?.proving).toMatchObject({ sideId: await api.sideId(TEAMS.b), target: 2 });

    const capture = host.getByRole('combobox', { name: 'Begriff erfassen' });
    for (const term of ['Haldrokamm', 'Tibbelhorn']) {
      await capture.fill(term);
      await pace(host);
      await capture.press('Enter');
      // Das Feld leert sich erst mit der Bestätigung; erst dann ist die Erfassung frei für den nächsten Begriff.
      if (term === 'Haldrokamm') await expect(capture).toHaveValue('');
      await expect(stage.getByText(term).first()).toBeVisible();
    }
    await api.phase('round_resolution');
    expect(await api.scores()).toEqual({ [TEAMS.a]: 5, [TEAMS.b]: 2 });
    await expect(p.Dora.getByText('2 Punkte für euch')).toBeVisible();
  });

  await test.step('Endstand stimmt bei Regie, Spielern und Präsentation', async () => {
    await hostKey(host, 'n');
    await api.phase('standings');
    await hostKey(host, 'n');
    await api.phase('finished');

    const hostRows = host.getByRole('region', { name: 'Ergebnis' }).getByRole('listitem');
    await expect(hostRows).toHaveCount(2);
    await expect(hostRows.nth(0)).toContainText(TEAMS.a);
    await expect(hostRows.nth(0)).toContainText('5');
    await expect(hostRows.nth(1)).toContainText(TEAMS.b);
    await expect(hostRows.nth(1)).toContainText('2');

    for (const name of NAMES) {
      const rows = p[name].getByRole('list', { name: 'Endstand' }).getByRole('listitem');
      await expect(rows.nth(0)).toContainText(TEAMS.a);
      await expect(rows.nth(0)).toContainText('5 Pkt.');
      await expect(rows.nth(1)).toContainText(TEAMS.b);
      await expect(rows.nth(1)).toContainText('2 Pkt.');
    }
    await expect(p.Anna.getByText('Ihr habt gewonnen!')).toBeVisible();
    await expect(p.Cem.getByText('Platz 2 von 2')).toBeVisible();

    const stageRows = stage.getByRole('list', { name: 'Endstand' }).getByRole('listitem');
    await expect(stageRows.nth(0)).toContainText(TEAMS.a);
    await expect(stageRows.nth(0)).toContainText('5');
    await expect(stageRows.nth(1)).toContainText(TEAMS.b);
    await expect(stageRows.nth(1)).toContainText('2');
  });

  await test.step('Präsentation sah nie Teamlisten oder ungenannte Lösungen', async () => {
    expectAbsent(
      await stageTraffic.all(),
      [EULEN_SECRET, FUCHS_SECRET, 'Qvanth', 'Belmy"', 'Toskellune', 'Pimbrasol', 'Vardomeer', 'Wexmorgrat'],
      'Präsentation',
    );
  });
});
