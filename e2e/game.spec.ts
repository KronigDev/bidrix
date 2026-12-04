/**
 * Vollständiges Spielszenario aus Auftrag §32 (Schritte 1–30) mit unabhängigen Browser-Kontexten:
 * Moderation, vier Spieler, Präsentation. Läuft gegen den echten Server mit PostgreSQL.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { startStack, type Stack } from '../apps/web/scripts/stack.ts';
import { call, origin, recordTraffic, roomApi, SET, setFile, type HostGame } from './helpers.ts';

const ADMIN = { username: 'admin', password: 'e2e-admin-passwort-2026' };
const MOD = { username: 'moderatorin', password: 'e2e-moderatorin-2026' };
const NAMES = ['Anna', 'Ben', 'Cem', 'Dora'] as const;
type Name = (typeof NAMES)[number];

const SECRETS_Q1 = ['Belmyrask', 'Toskellune', 'Belmy', 'Toskel', 'Qvanth'];
const SECRETS_Q2 = ['Krystelsee'];
const PRIVATE_NOTE = 'Geheimnotiz-Anna';

// Frischer Stack je Browser-Projekt: Schritt 1 richtet die Instanz neu ein.
const PORTS: Record<string, number> = { chromium: 8092, firefox: 8090, webkit: 8089 };
let stack: Stack;
test.beforeAll(async ({ browserName: _browser }, info) => {
  test.setTimeout(240_000);
  stack = await startStack({ port: PORTS[info.project.name] ?? 8092 });
  process.env.BX_ORIGIN = stack.origin;
  process.env.BX_SETUP_TOKEN = stack.setupToken;
});
test.afterAll(async () => {
  await stack.stop();
});

test('vollständiges Spiel: Einrichtung bis Ergebnis, nur öffentliche Daten auf der Präsentation', async ({
  browser,
}) => {
  const base = origin();
  const ctx = (mobile = false): Promise<BrowserContext> =>
    browser.newContext({
      baseURL: base,
      locale: 'de-DE',
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    });
  const hostCtx = await ctx();
  const host = await hostCtx.newPage();

  await test.step('1. Administrator initialisiert die Instanz', async () => {
    await host.goto('/setup');
    await host.getByLabel('Einrichtungscode').fill(process.env.BX_SETUP_TOKEN ?? '');
    await host.getByLabel('Benutzername').fill(ADMIN.username);
    await host.getByLabel('Passwort', { exact: true }).fill(ADMIN.password);
    await host.getByLabel('Passwort wiederholen').fill(ADMIN.password);
    await host.getByRole('button', { name: 'Instanz einrichten' }).click();
    await host.waitForURL('**/app');
    await call(hostCtx.request, 'POST', '/api/admin/users', { ...MOD, role: 'moderator' });
    await host.getByRole('button', { name: 'Abmelden' }).click();
    await host.waitForURL((u) => !u.pathname.startsWith('/app'));
  });

  await test.step('2. Moderator meldet sich an', async () => {
    await host.goto('/login');
    await host.getByLabel('Benutzername').fill(MOD.username);
    await host.getByLabel('Passwort').fill(MOD.password);
    await host.getByRole('button', { name: 'Anmelden' }).click();
    await host.waitForURL('**/app');
    const { id } = await call<{ id: string }>(
      hostCtx.request,
      'POST',
      '/api/question-sets/import/json',
      setFile(),
    );
    await call(hostCtx.request, 'POST', `/api/question-sets/${id}/publish`);
  });

  let roomId = '';
  await test.step('3./4. Moderator erstellt einen Raum und wählt ein Fragenset', async () => {
    await host.reload();
    await host.getByRole('button', { name: 'Raum erstellen' }).first().click();
    const dialog = host.getByRole('dialog');
    await dialog.getByLabel('Raumname').fill('E2E-Abend');
    await dialog.getByLabel('Fragenset').selectOption({ label: `${SET.title} (2)` });
    await dialog.getByRole('button', { name: /Spielregeln/ }).click();
    await dialog.getByLabel('Runden', { exact: true }).fill('2');
    await dialog.getByRole('button', { name: 'Raum öffnen' }).click();
    await host.waitForURL(/\/app\/rooms\/[^/]+$/);
    roomId = new URL(host.url()).pathname.split('/').pop() ?? '';
    expect(roomId).not.toBe('');
  });
  const api = roomApi(hostCtx.request, roomId);
  const { room } = await api.detail();
  const game = async (): Promise<HostGame> => {
    const g = await api.game();
    if (!g) throw new Error('kein Spiel');
    return g;
  };
  const phase = (p: string) => api.waitFor((g) => g?.phase === p, `Phase ${p}`);
  /** Kürzel erst drücken, wenn die Regie keine Aktion mehr ausführt (Tasten während „busy“ sind gesperrt). */
  const idle = () => expect(host.locator('[aria-busy="true"]')).toHaveCount(0);
  // Der Server erlaubt 20 Kommandos je 5 s und Socket; ein Mensch drückt nicht schneller als ~3/s.
  let lastKey = 0;
  const key = async (k: string) => {
    await idle();
    const wait = lastKey + 300 - Date.now();
    if (wait > 0) await host.waitForTimeout(wait);
    await host.locator('body').press(k);
    lastKey = Date.now();
  };
  const press = async (k: string, next: string) => {
    await key(k);
    await phase(next);
  };

  const display = await (await ctx()).newPage();
  const stageTraffic = recordTraffic(display);
  await display.goto(`/display/${room.displayToken}`);

  const players = {} as Record<Name, Page>;
  const playerCtx = {} as Record<Name, BrowserContext>;
  await test.step('5. Vier Spieler treten über die Einladung bei', async () => {
    for (const name of NAMES) {
      playerCtx[name] = await ctx(true);
      const p = await playerCtx[name].newPage();
      await p.goto(`/join/${room.code}`);
      await p.getByLabel('Dein Name').fill(name);
      await p.getByRole('button', { name: 'Mitspielen' }).click();
      await p.waitForURL(`**/play/${roomId}`);
      players[name] = p;
    }
    await expect(host.getByRole('listitem', { name: 'Dora' })).toBeVisible();
  });
  const benTraffic = recordTraffic(players.Ben);
  await players.Ben.reload();

  await test.step('6. Spieler signalisieren Bereitschaft', async () => {
    for (const name of NAMES) await players[name].getByRole('button', { name: 'Ich bin bereit' }).click();
    await expect(host.getByText('bereit', { exact: true })).toHaveCount(4);
  });

  await test.step('7. Moderator startet das Spiel', async () => {
    await host.getByRole('button', { name: 'Spiel starten' }).click();
    await phase('round_prep');
  });

  await test.step('8. Eine Frage wird angezeigt', async () => {
    await press('n', 'round_intro');
    await expect(players.Anna.getByText(SET.q1.prompt)).toBeVisible();
    await expect(display.getByText(SET.q1.prompt)).toBeVisible();
  });

  await test.step('9. Moderator startet die Überlegungsphase', async () => {
    await press('n', 'thinking');
  });

  const notes: Record<Name, string[]> = {
    Anna: ['Quorvanth', PRIVATE_NOTE],
    Ben: ['Belmyrask', 'Falschmond'],
    Cem: ['Cem-Notiz-1', 'Cem-Notiz-2'],
    Dora: ['Toskellune'],
  };
  await test.step('10. Spieler erstellen private Antwortlisten', async () => {
    for (const name of NAMES) {
      const add = players[name].getByLabel('Neue Antwort notieren');
      for (const n of notes[name]) {
        await add.fill(n);
        await add.press('Enter');
        await expect(players[name].getByRole('button', { name: `${n} bearbeiten` }).first()).toBeVisible();
      }
    }
  });

  await test.step('11. Spieler bearbeiten ihre Listen', async () => {
    const cem = players.Cem;
    await cem.getByRole('button', { name: 'Cem-Notiz-2 bearbeiten' }).first().click();
    const field = cem.getByLabel('Eintrag bearbeiten');
    await field.fill('Cem-Notiz-2b');
    await field.press('Enter');
    await expect(cem.getByText('Cem-Notiz-2b')).toBeVisible();
  });

  await test.step('12. Spieler signalisieren, dass sie fertig sind', async () => {
    for (const name of ['Anna', 'Ben', 'Cem'] as const) {
      await players[name].getByRole('button', { name: 'Fertig' }).click();
      await expect(players[name].getByText('Fertig gemeldet.', { exact: false })).toBeVisible();
    }
    await expect(host.getByText('fertig', { exact: true })).toHaveCount(3);
  });

  await test.step('13. Moderator beendet die Überlegungsphase', async () => {
    await press('n', 'thinking_done');
    await press('n', 'player_select');
    await press('n', 'answering');
  });

  const activeName = async (): Promise<Name> => {
    const g = await game();
    const n = g.players.find((p) => p.id === g.round?.activePlayerId)?.name;
    if (!n) throw new Error('niemand am Zug');
    return n as Name;
  };
  const submit = async (name: Name, text: string) => {
    const p = players[name];
    await p.getByLabel('Deine Antwort').fill(text);
    await p.getByRole('button', { name: 'Abgeben' }).click();
    await phase('answer_submitted');
  };
  const score = async (name: Name) => (await game()).players.find((p) => p.name === name)?.score ?? NaN;

  let first: Name = 'Anna';
  await test.step('14. Ein Spieler gibt eine richtige Antwort', async () => {
    first = await activeName();
    await expect(players[first].getByText('Du bist dran').first()).toBeVisible();
    await submit(first, 'Quorvanth');
    await press('Enter', 'answering');
  });

  await test.step('15. Punkte und aufgedeckte Lösung werden synchronisiert', async () => {
    expect(await score(first)).toBe(1);
    const other = NAMES.find((n) => n !== first) ?? 'Ben';
    await expect(players[other].getByText('Quorvanth').first()).toBeVisible();
    await expect(display.getByText('Quorvanth').first()).toBeVisible();
    const seen = stageTraffic.all();
    for (const s of [...SECRETS_Q1, PRIVATE_NOTE, 'Cem-Notiz'])
      expect(seen, `Präsentation sah ${s}`).not.toContain(s);
    expect(benTraffic.all()).not.toContain(PRIVATE_NOTE);
  });

  let second: Name = 'Ben';
  await test.step('16./17. Falsche Antwort, danach korrekter Spielerwechsel', async () => {
    await submit(first, 'Mondlos-Irrtum');
    await press('f', 'answering');
    second = await activeName();
    expect(second).not.toBe(first);
    expect(await score(first)).toBe(1);
    await expect(players[second].getByText('Du bist dran').first()).toBeVisible();
  });

  await test.step('18. Doppelte Antwort wird nicht erneut gewertet', async () => {
    const before = await score(second);
    await submit(second, 'Quorvanth');
    await key('d');
    await api.waitFor((g) => g?.phase !== 'answer_submitted', 'Duplikat gewertet');
    expect(await score(second)).toBe(before);
    expect((await game()).round?.reveals).toHaveLength(1);
  });

  await test.step('19. Moderator macht eine Aktion rückgängig', async () => {
    await key('u');
    await phase('answer_submitted');
    await key('d');
    await api.waitFor((g) => g?.phase !== 'answer_submitted', 'erneut gewertet');
  });

  await test.step('20.–22. Verbindungsabbruch, Wiederverbindung, Liste bleibt erhalten', async () => {
    await players.Cem.close();
    await expect(host.getByRole('listitem', { name: 'Cem' }).getByLabel('getrennt')).toBeVisible();
    const cem = await playerCtx.Cem.newPage();
    await cem.goto(`/play/${roomId}`);
    players.Cem = cem;
    await expect(cem.getByText('Cem-Notiz-1')).toBeVisible();
    await expect(cem.getByText('Cem-Notiz-2b')).toBeVisible();
    await expect(host.getByRole('listitem', { name: 'Cem' }).getByLabel('getrennt')).toHaveCount(0);
  });

  await test.step('23./24. Pausieren und Fortsetzen', async () => {
    const resumeTo = (await game()).phase;
    await host.getByRole('button', { name: 'Pause', exact: true }).first().click();
    await phase('paused');
    await expect(players.Anna.getByText('Das Spiel ist pausiert.')).toBeVisible();
    await host.getByRole('button', { name: 'Fortsetzen' }).first().click();
    await phase(resumeTo);
  });

  await test.step('25.–27. Runde beenden, Restantworten aufdecken, Zwischenstand', async () => {
    await host.getByRole('button', { name: 'Runde beenden' }).first().click();
    await phase('round_resolution');
    await host.getByRole('button', { name: 'Alle aufdecken' }).first().click();
    await expect(display.getByText('Toskellune').first()).toBeVisible();
    await expect(display.getByText('Belmyrask').first()).toBeVisible();
    await press('n', 'standings');
    await expect(display.getByText('Zwischenstand').first()).toBeVisible();
  });

  await test.step('28. Weitere Runde wird gespielt', async () => {
    await press('n', 'round_prep');
    await press('n', 'round_intro');
    await expect(players.Dora.getByText(SET.q2.prompt)).toBeVisible();
    await press('n', 'thinking');
    await press('n', 'thinking_done');
    await press('n', 'player_select');
    await press('n', 'answering');
    const a = await activeName();
    await submit(a, 'Vardomeer');
    await press('Enter', 'answering');
    await expect(display.getByText('Vardomeer').first()).toBeVisible();
    for (const s of SECRETS_Q2) expect(stageTraffic.all()).not.toContain(s);
    await host.getByRole('button', { name: 'Runde beenden' }).first().click();
    await phase('round_resolution');
    await press('n', 'standings');
  });

  await test.step('29. Ergebnisansicht wird angezeigt', async () => {
    await key('n');
    await api.waitFor((g) => g === null || g.phase === 'finished', 'Spielende');
    await expect(display.getByText(/gewinnt|Gleichstand an der Spitze/).first()).toBeVisible();
    await expect(players.Anna.getByText('Spielende').first()).toBeVisible();
    await expect(host.getByText(first).first()).toBeVisible();
  });

  await test.step('30. Präsentation zeigte ausschließlich öffentliche Daten', () => {
    const seen = stageTraffic.all();
    for (const s of [PRIVATE_NOTE, 'Cem-Notiz', 'Falschmond', 'Qvanth', 'Belmy"', 'Toskel"']) {
      expect(seen, `Präsentation sah ${s}`).not.toContain(s);
    }
  });
});
