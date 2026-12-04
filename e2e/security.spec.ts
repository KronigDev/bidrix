/**
 * DevTools-Sicht: Was ein Spieler des Gegnerteams und die Präsentation über WebSocket und HTTP empfangen, enthält
 * keine Lösungen unaufgedeckter Antworten (auch keine Aliasse), keine fremden privaten oder Teamlisten, keine offenen
 * Einreichungen der Bieterseite, keine Regie-Begründungen und keine Regie-Ereignisse/-Felder. Dazu manipulierte
 * Kommandos eines echten Spieler-Sockets. Positivkontrollen belegen, dass der Mitschnitt funktioniert.
 */
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  bootStack,
  chooseTeam,
  createRoom,
  expectAbsent,
  hostApi,
  hostSocket,
  HttpClient,
  importSet,
  joinAs,
  LiveClient,
  newContext,
  Q,
  recordTraffic,
  trackNotes,
  setupAdmin,
  type Stack,
} from './helpers.ts';

let stack: Stack;
let admin: HttpClient;

const PRIVATE = 'Privat-Anna-Geheim';
const TEAM_NOTE = 'Rot-Team-Geheim';
const PENDING = 'Beweis-Offen-Geheim';
const REASON = 'Grund-nur-fuer-Regie';
/**
 * Aliasse werden nie öffentlich. In JSON-Anführungszeichen gesucht, weil „Belmy“ und „Toskel“ Teilwörter ihrer
 * Lösungen sind (die Lösung selbst wird teils aufgedeckt). Abgleich ohne Groß-/Kleinschreibung (`expectAbsent`).
 */
const ALIASES = ['Qvanth', '"Qvanth"', '"Belmy"', '"Toskel"'];
/** Lösungen in der Reihenfolge, in der sie aufgedeckt werden; Toskellune und Zerrikand bleiben bis zum Ende verdeckt. */
const REVEAL_ORDER = ['Quorvanth', 'Belmyrask', 'Pimbrasol'] as const;
const NEVER_REVEALED = ['Toskellune', 'Zerrikand'];
/** Alles, was vor dem Aufdecken von `answer` (und danach) noch verdeckt ist. */
const hiddenBefore = (answer: (typeof REVEAL_ORDER)[number]) => [
  ...REVEAL_ORDER.slice(REVEAL_ORDER.indexOf(answer)),
  ...NEVER_REVEALED,
  ...ALIASES,
];
/** Felder und Ereignisse, die nur die Regie bekommt. */
// `score.adjusted` gibt es auch öffentlich (ohne Begründung); geprüft wird daher die Begründung selbst.
const HOST_ONLY = [
  '"game:catalog"',
  '"pendingMatch"',
  '"lastUndoable"',
  '"undoAvailable"',
  '"undoStack"',
  '"aliases"',
  '"proof.submitted"',
  '"questions.shuffled"',
  '"catalogKey"',
];

test.beforeAll(async ({ browserName: _b }, info) => {
  test.setTimeout(240_000);
  stack = await bootStack('security', info);
  admin = await setupAdmin(stack);
});
test.afterAll(async () => {
  await stack.stop();
});

test('Gegnerteam und Präsentation sehen nur Öffentliches; manipulierte Kommandos scheitern', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const setId = await importSet(admin, 'E2E Sicherheit', [Q.monde]);
  const room = await createRoom(admin, {
    name: 'E2E-Sicherheit',
    questionSetId: setId,
    teamNames: ['Rot', 'Blau'],
    // Falsche Begriffe bleiben verdeckt: so darf der falsch gewertete Begriff nie öffentlich werden.
    config: { rounds: 1, showWrongAnswersPublicly: false },
  });
  const api = hostApi(admin, room.id);

  const stage = await (
    await newContext(browser, stack.origin, { viewport: { width: 1920, height: 1080 } })
  ).newPage();
  const stageT = recordTraffic(stage);
  await stage.goto(`/display/${room.displayToken}`);
  const anna = await joinAs(browser, stack.origin, room, 'Anna');
  const ari = await joinAs(browser, stack.origin, room, 'Ari');
  const bea = await joinAs(browser, stack.origin, room, 'Bea');
  const annaT = recordTraffic(anna);
  const beaT = recordTraffic(bea);
  const annaNotes = trackNotes(anna);
  // Ab dem ersten Byte mitschneiden: Seiten neu laden, nachdem die Mitschnitte hängen.
  await anna.reload();
  await bea.reload();
  for (const [page, team] of [
    [anna, 'Rot'],
    [ari, 'Rot'],
    [bea, 'Blau'],
  ] as const) {
    await chooseTeam(page, team);
  }

  // Bob (Blau) spielt ohne Browser: sein echter Spieler-Socket sendet unten manipulierte Kommandos. Ein zweiter
  // Socket derselben Identität würde Beas Browser-Sitzung ersetzen, daher eigener Teilnehmer.
  const bob = new HttpClient(stack.origin, stack.origin);
  const { participantId: bobId } = await bob.request<{ participantId: string }>(
    'POST',
    `/api/join/${room.code}`,
    {
      name: 'Bob',
      avatarSeed: 'Bob',
    },
  );
  await admin.request('PATCH', `/api/rooms/${room.id}/participants/${bobId}`, {
    teamId: await api.sideId('Blau'),
  });

  const host = await hostSocket(stack, admin, room.id);
  for (const type of ['game.start', 'round.intro', 'thinking.start']) await host.run({ type });
  await expect(anna.getByText(Q.monde.prompt)).toBeVisible();

  // Private Liste und Teamliste von Rot.
  await anna.getByLabel('Neue Antwort notieren').fill(PRIVATE);
  await anna.getByLabel('Neue Antwort notieren').press('Enter');
  await annaNotes.waitSaved(PRIVATE);
  await anna.getByRole('tab', { name: /Teamliste/u }).click();
  await anna.getByLabel('In die Teamliste schreiben').fill(TEAM_NOTE);
  await anna.getByLabel('In die Teamliste schreiben').press('Enter');
  await ari.getByRole('tab', { name: /Teamliste/u }).click();
  await expect(ari.getByRole('button', { name: `${TEAM_NOTE} bearbeiten` })).toBeVisible();

  await test.step('manipulierte Kommandos über einen echten Spieler-Socket', async () => {
    const rotId = await api.sideId('Rot');
    const blauId = await api.sideId('Blau');
    const evil = await LiveClient.connect<{ version: number }>(
      stack.origin,
      stack.origin,
      { kind: 'player', roomId: room.id },
      bob.cookieHeader(),
    );
    const seen: string[] = [];
    evil.socket.onAny((_e: string, ...args: unknown[]) => seen.push(JSON.stringify(args)));
    try {
      // Regie-Kommandos, fremde Teamliste, Gebot außer der Reihe bzw. für eine fremde Seite.
      for (const command of [
        { type: 'thinking.end' },
        { type: 'reveal.all' },
        { type: 'score.adjust', sideId: blauId, delta: 50, reason: 'Schummeln' },
      ]) {
        const r = await evil.command(command);
        expect(r.ok, JSON.stringify(command)).toBe(false);
      }
      const op = (await evil.socket.timeout(10_000).emitWithAck('team-notes:op', {
        teamId: rotId,
        op: { kind: 'add', id: randomUUID(), text: 'Eingeschleust' },
      })) as { ok: boolean };
      expect(op.ok).toBe(false);
      await host.run({ type: 'thinking.end' });
      await api.phase('bidding');
      expect((await evil.command({ type: 'bid.place', amount: 3 })).ok, 'außer der Reihe').toBe(false);
      expect((await evil.command({ type: 'bid.place', amount: 3, sideId: rotId })).ok, 'fremde Seite').toBe(
        false,
      );
      const scores = await api.scores();
      expect(scores).toEqual({ Rot: 0, Blau: 0 });
      expectAbsent(
        seen.join('\n'),
        [TEAM_NOTE, PRIVATE, 'Eingeschleust', ...hiddenBefore('Quorvanth')],
        'manipulierter Socket',
      );
    } finally {
      evil.close();
    }
    await expect(anna.getByRole('button', { name: 'Eingeschleust bearbeiten' })).toHaveCount(0);
  });

  await test.step('Bieten und offene Einreichung der Bieterseite', async () => {
    await anna.getByRole('button', { name: 'Gebot um 1 erhöhen' }).click();
    await anna.getByRole('button', { name: '2 bieten' }).click();
    await bea.getByRole('button', { name: 'Passen' }).click();
    await api.phase('proving');
    await anna.getByLabel('Begriff einreichen').fill(PENDING);
    await anna.getByRole('button', { name: 'Einreichen', exact: true }).click();
    // Die eigene Seite sieht die offene Einreichung (auch Ari), die Gegner nicht.
    await expect(ari.getByText(PENDING)).toBeVisible();
    await expect(bea.getByText('Rot beweisen ihr Gebot.')).toBeVisible();
    await expect(bea.getByText(PENDING)).toHaveCount(0);
  });

  type HostQ = {
    round: { proving: { attempts: { id: string; text: string; verdict: string }[] } };
    questions: { answers: { id: string; text: string }[] }[];
  };
  const hv = () => host.client.view as unknown as HostQ;
  const answerId = (text: string) => hv().questions[0]?.answers.find((a) => a.text === text)?.id;
  const always = [PRIVATE, TEAM_NOTE, PENDING, REASON, ...HOST_ONLY];
  /**
   * Schnitt durch den Mitschnitt von Bea (Gegnerteam) und Präsentation: Alles bis jetzt Empfangene darf nichts
   * enthalten, was noch verdeckt ist.
   */
  const cut = async (hidden: readonly string[], when: string) => {
    expectAbsent(await beaT.all(), [...always, ...hidden], `Verkehr von Bea ${when}`);
    expectAbsent(await stageT.all(), [...always, ...hidden], `Verkehr der Präsentation ${when}`);
  };

  await test.step('Regie wertet falsch, korrigiert Punkte mit Begründung', async () => {
    const attempt = hv().round.proving.attempts.find((a) => a.text === PENDING);
    expect(attempt).toBeTruthy();
    await host.run({ type: 'proof.judge', attemptId: attempt?.id, verdict: 'wrong' });
    await host.run({ type: 'score.adjust', sideId: await api.sideId('Blau'), delta: 1, reason: REASON });
    await expect(stage.getByRole('list', { name: '1 von 3 Kreuzen' })).toBeVisible();
  });

  await test.step('Treffer: vor dem Urteil verdeckt, danach öffentlich', async () => {
    await anna.getByLabel('Begriff einreichen').fill('Quorvanth');
    await anna.getByRole('button', { name: 'Einreichen', exact: true }).click();
    await expect.poll(() => hv().round.proving.attempts.some((a) => a.text === 'Quorvanth')).toBe(true);
    await expect(ari.getByText('Quorvanth').first()).toBeVisible();
    // Eingereicht, aber nicht gewertet: Gegner und Präsentation kennen den Begriff noch nicht.
    await cut(hiddenBefore('Quorvanth'), 'vor dem Urteil über Quorvanth');
    const q = hv().round.proving.attempts.find((a) => a.text === 'Quorvanth');
    await host.run({
      type: 'proof.judge',
      attemptId: q?.id,
      verdict: 'correct',
      answerId: answerId('Quorvanth'),
    });
    await expect(stage.getByText('Quorvanth').first()).toBeVisible();
    await expect(bea.getByText('Quorvanth').first()).toBeVisible();
    // Spieler bekommen auch keine fremde private Liste der eigenen Seite.
    expectAbsent(await recordedOf(ari), [PRIVATE], 'Verkehr von Ari');
  });

  await test.step('Auflösung: Lösungen einzeln aufdecken, Rest bleibt verdeckt', async () => {
    await host.run({ type: 'proof.end', result: 'failure' });
    await api.phase('round_resolution');
    await expect(stage.getByText('Gescheitert')).toBeVisible();
    for (const answer of ['Belmyrask', 'Pimbrasol'] as const) {
      await cut(hiddenBefore(answer), `vor dem Aufdecken von ${answer}`);
      await host.run({ type: 'reveal.one', answerId: answerId(answer) });
      await expect(stage.getByText(answer).first()).toBeVisible();
      await expect(bea.getByText(answer).first()).toBeVisible();
    }
  });

  await test.step('Zwischenstand und Spielende: Rest und Aliasse bleiben verdeckt', async () => {
    await host.run({ type: 'standings.show' });
    await expect(stage.getByRole('heading', { name: 'Zwischenstand' })).toBeVisible();
    await cut([...NEVER_REVEALED, ...ALIASES], 'im Zwischenstand');
    await host.run({ type: 'round.next' });
    await api.phase('finished');
    await expect(stage.getByRole('list', { name: 'Endstand' })).toBeVisible();
    await expect(bea.getByRole('list', { name: 'Endstand' })).toBeVisible();
    await cut([...NEVER_REVEALED, ...ALIASES], 'bei Spielende');
  });
  host.close();

  await test.step('Positivkontrollen: Mitschnitt sieht Öffentliches bzw. Eigenes', async () => {
    const beaSeen = await beaT.all();
    const stageSeen = await stageT.all();
    for (const a of REVEAL_ORDER) {
      expect(stageSeen).toContain(a);
      expect(beaSeen).toContain(a);
    }
    const annaSeen = `${await annaT.all()}
${annaT.sent()}`;
    for (const s of [TEAM_NOTE, PENDING, PRIVATE]) expect(annaSeen, `Anna sieht ${s}`).toContain(s);
  });

  /** Ari wurde ohne Mitschnitt gestartet: aktuellen Zustand per Neuladen frisch mitschneiden. */
  async function recordedOf(page: Page): Promise<string> {
    const t = recordTraffic(page);
    await page.reload();
    await expect(page.getByText('Quorvanth').first()).toBeVisible();
    await page.getByRole('tab', { name: /Teamliste/u }).click();
    await expect(page.getByText(TEAM_NOTE)).toBeVisible();
    return t.all();
  }
});

test('HTTP: Spieler und Präsentation erreichen keine Regie-Daten', async () => {
  const setId = await importSet(admin, 'E2E Sicherheit HTTP', [Q.ozeane]);
  const room = await createRoom(admin, { name: 'E2E-HTTP', questionSetId: setId, config: { rounds: 1 } });
  const player = new HttpClient(stack.origin, stack.origin);
  await player.request('POST', `/api/join/${room.code}`, { name: 'Neugier', avatarSeed: 'n' });
  const status = async (path: string, cookie: string) =>
    (await fetch(`${stack.origin}${path}`, { headers: { origin: stack.origin, cookie } })).status;
  for (const path of [
    `/api/rooms/${room.id}`,
    '/api/rooms',
    `/api/question-sets/${setId}`,
    '/api/admin/users',
  ]) {
    expect(await status(path, player.cookieHeader()), path).toBe(401);
    expect(await status(path, ''), path).toBe(401);
  }
  const display = await (await fetch(`${stack.origin}/api/display/${room.displayToken}`)).text();
  expectAbsent(
    display,
    [...Q.ozeane.answers.map((a) => a.text), room.spectatorToken, ...HOST_ONLY],
    'Präsentations-API',
  );
});
