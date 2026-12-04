import { DEFAULT_GAME_CONFIG } from '@bidrix/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';
import { err, INSTANCE, renderApp, stubFetch } from './render.tsx';

const ADMIN = { id: 'u1', username: 'anna', role: 'admin', mustChangePassword: false };
const MOD = { id: 'u2', username: 'ben', role: 'moderator', mustChangePassword: false };

const TOKEN = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Skript',
  scopes: ['question-sets:read'],
  createdAt: '2026-12-01T10:00:00.000Z',
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
};
const SESSIONS = {
  sessions: [
    {
      id: 's1',
      createdAt: '2026-12-01T10:00:00.000Z',
      lastSeenAt: '2026-12-03T10:00:00.000Z',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0',
      current: true,
    },
    {
      id: 's2',
      createdAt: '2026-11-30T10:00:00.000Z',
      lastSeenAt: '2026-12-02T10:00:00.000Z',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1',
      current: false,
    },
  ],
};

function settingsApi(over: Record<string, Parameters<typeof stubFetch>[0][string]> = {}, me = ADMIN) {
  return stubFetch({
    'GET /api/instance': [200, INSTANCE],
    'GET /api/auth/me': [200, { user: me }],
    'GET /api/auth/sessions': [200, SESSIONS],
    'GET /api/auth/api-tokens': [200, { tokens: [TOKEN] }],
    ...over,
  });
}

describe('settings', () => {
  test('new api token is shown once with copy and then hidden', async () => {
    const user = userEvent.setup();
    const secret = 'bxp_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
    const calls = settingsApi({
      'POST /api/auth/api-tokens': () => [201, { id: 't2', token: secret }],
    });
    renderApp('/app/settings');
    await user.click(await screen.findByRole('button', { name: 'Token erstellen' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'Assistent');
    await user.click(within(dialog).getByLabelText(/Fragensets schreiben/u));
    await user.click(within(dialog).getByRole('button', { name: 'Token erstellen' }));

    const shown = await screen.findByDisplayValue(secret);
    expect(shown.getAttribute('readonly')).not.toBeNull();
    expect(screen.getByText(/nur dieses eine Mal/u)).toBeTruthy();
    const body = calls.find((c) => c.method === 'POST' && c.url === '/api/auth/api-tokens')?.body;
    expect(body).toEqual({ name: 'Assistent', scopes: ['question-sets:read', 'question-sets:write'] });

    await user.click(screen.getByRole('button', { name: 'Kopieren' }));
    expect(await navigator.clipboard.readText()).toBe(secret);
    expect(await screen.findByRole('button', { name: 'Kopiert' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Fertig' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.queryByDisplayValue(secret)).toBeNull();
    expect(document.body.textContent).not.toContain(secret);
  });

  test('revoking a token asks for confirmation', async () => {
    const user = userEvent.setup();
    const calls = settingsApi({ [`DELETE /api/auth/api-tokens/${TOKEN.id}`]: [204, null] });
    renderApp('/app/settings');
    await user.click(await screen.findByRole('button', { name: 'Token „Skript“ widerrufen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Widerrufen' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url === `/api/auth/api-tokens/${TOKEN.id}`)).toBe(
        true,
      );
    });
  });

  test('password change validates repetition', async () => {
    const user = userEvent.setup();
    const calls = settingsApi({ 'POST /api/auth/password': [204, null] });
    renderApp('/app/settings');
    await user.type(await screen.findByLabelText('Aktuelles Passwort'), 'altes-passwort-1');
    await user.type(screen.getByLabelText('Neues Passwort'), 'neues-passwort-1');
    await user.type(screen.getByLabelText('Neues Passwort wiederholen'), 'neues-passwort-2');
    await user.click(screen.getByRole('button', { name: 'Passwort ändern' }));
    expect(await screen.findByText('Die Passwörter stimmen nicht überein.')).toBeTruthy();
    expect(calls.some((c) => c.url === '/api/auth/password')).toBe(false);

    await user.clear(screen.getByLabelText('Neues Passwort'));
    await user.type(screen.getByLabelText('Neues Passwort'), 'kurz');
    await user.clear(screen.getByLabelText('Neues Passwort wiederholen'));
    await user.type(screen.getByLabelText('Neues Passwort wiederholen'), 'kurz');
    await user.click(screen.getByRole('button', { name: 'Passwort ändern' }));
    expect(await screen.findByText(/Mindestens 10 Zeichen/u)).toBeTruthy();
    expect(calls.some((c) => c.url === '/api/auth/password')).toBe(false);

    await user.clear(screen.getByLabelText('Neues Passwort'));
    await user.type(screen.getByLabelText('Neues Passwort'), 'neues-passwort-1');
    await user.clear(screen.getByLabelText('Neues Passwort wiederholen'));
    await user.type(screen.getByLabelText('Neues Passwort wiederholen'), 'neues-passwort-1');
    await user.click(screen.getByRole('button', { name: 'Passwort ändern' }));
    await waitFor(() => {
      expect(calls.find((c) => c.url === '/api/auth/password')?.body).toEqual({
        current: 'altes-passwort-1',
        next: 'neues-passwort-1',
      });
    });
  });

  test('wrong current password is reported', async () => {
    const user = userEvent.setup();
    settingsApi({ 'POST /api/auth/password': err(401, 'INVALID_CREDENTIALS') });
    renderApp('/app/settings');
    await user.type(await screen.findByLabelText('Aktuelles Passwort'), 'falsches-pw-1');
    await user.type(screen.getByLabelText('Neues Passwort'), 'neues-passwort-1');
    await user.type(screen.getByLabelText('Neues Passwort wiederholen'), 'neues-passwort-1');
    await user.click(screen.getByRole('button', { name: 'Passwort ändern' }));
    expect(await screen.findByText(/Das aktuelle Passwort ist falsch/u)).toBeTruthy();
  });

  test('lists own sessions and revokes another one', async () => {
    const user = userEvent.setup();
    const calls = settingsApi({ 'DELETE /api/auth/sessions/s2': [204, null] });
    renderApp('/app/settings');
    expect(await screen.findByText('Diese Sitzung')).toBeTruthy();
    expect(screen.getByText(/Firefox · Windows/u)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Firefox · Windows.*beenden/u })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Sitzung Safari · iOS beenden' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/auth/sessions/s2')).toBe(true);
    });
  });

  test('a user who must change the password is kept on the password form', async () => {
    const user = userEvent.setup();
    let me = { ...MOD, mustChangePassword: true };
    settingsApi(
      {
        'GET /api/auth/me': () => [200, { user: me }],
        'POST /api/auth/password': () => {
          me = { ...me, mustChangePassword: false };
          return [204, null];
        },
      },
      me,
    );
    const { router } = renderApp('/app/sets');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/app/settings');
    });
    expect(await screen.findByText(/musst du ein eigenes Passwort festlegen/u)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'API-Tokens' })).toBeNull();
    await user.type(screen.getByLabelText('Aktuelles Passwort'), 'einmal-passwort');
    await user.type(screen.getByLabelText('Neues Passwort'), 'neues-passwort-1');
    await user.type(screen.getByLabelText('Neues Passwort wiederholen'), 'neues-passwort-1');
    await user.click(screen.getByRole('button', { name: 'Passwort ändern' }));
    expect(await screen.findByRole('heading', { name: 'API-Tokens' })).toBeTruthy();
    await router.navigate('/app/sets');
    expect(router.state.location.pathname).toBe('/app/sets');
  });
});

const USERS = {
  users: [
    { ...ADMIN, disabled: false, createdAt: '2026-11-01T10:00:00.000Z' },
    { ...MOD, disabled: false, createdAt: '2026-11-02T10:00:00.000Z' },
  ],
};
const SETTINGS = {
  settings: {
    notesRetentionHours: 24,
    historyRetentionDays: 365,
    eventsRetentionDays: 30,
    maxRooms: 50,
    maxPlayersPerRoom: 12,
    defaultLanguage: 'de',
  },
};
const SYSTEM = {
  dbSizeBytes: 12_582_912,
  tableCounts: {
    users: 2,
    question_sets: 4,
    questions: 40,
    rooms: 3,
    game_sessions: 2,
    game_events: 90,
    game_history: 1,
  },
  activeRooms: 2,
  connectedSockets: 17,
  uptimeSeconds: 3725,
  version: '1.4.2',
  heartbeatAt: '2026-12-03T10:00:00.000Z',
};

function adminApi(over: Record<string, Parameters<typeof stubFetch>[0][string]> = {}) {
  return stubFetch({
    'GET /api/instance': [200, INSTANCE],
    'GET /api/auth/me': [200, { user: ADMIN }],
    'GET /api/admin/users': [200, USERS],
    'GET /api/admin/settings': [200, SETTINGS],
    'GET /api/admin/rooms': [200, { rooms: [] }],
    'GET /api/admin/system': [200, SYSTEM],
    ...over,
  });
}

describe('administration', () => {
  test('admin can disable a user with confirmation', async () => {
    const user = userEvent.setup();
    const calls = adminApi({
      'PATCH /api/admin/users/u2': (body) => [200, { user: { ...USERS.users[1], ...(body as object) } }],
    });
    renderApp('/app/admin');
    await user.click(await screen.findByRole('button', { name: 'ben deaktivieren' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Deaktivieren' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ disabled: true });
    });
    expect(screen.queryByRole('button', { name: 'anna deaktivieren' })).toBeNull();
  });

  test('last admin conflict is explained', async () => {
    const user = userEvent.setup();
    adminApi({ 'PATCH /api/admin/users/u2': err(409, 'LAST_ADMIN') });
    renderApp('/app/admin');
    await user.click(await screen.findByRole('button', { name: 'ben deaktivieren' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Deaktivieren' }),
    );
    expect(await screen.findByText(/letzte aktive Administrator/u)).toBeTruthy();
  });

  test('creating a user without password reveals the one-time password', async () => {
    const user = userEvent.setup();
    const calls = adminApi({
      'POST /api/admin/users': () => [
        201,
        {
          user: { id: 'u3', username: 'clara', role: 'moderator', disabled: false, mustChangePassword: true },
          oneTimePassword: 'Abcdefgh23456789',
        },
      ],
    });
    renderApp('/app/admin');
    await user.click(await screen.findByRole('button', { name: 'Benutzer anlegen' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Benutzername'), 'clara');
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    expect(await screen.findByDisplayValue('Abcdefgh23456789')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ username: 'clara', role: 'moderator' });
  });

  test('instance settings form validates limits', async () => {
    const user = userEvent.setup();
    const calls = adminApi({ 'PUT /api/admin/settings': (body) => [200, { settings: body }] });
    renderApp('/app/admin?tab=instance');
    const players = await screen.findByLabelText('Spieler pro Raum');
    expect((players as HTMLInputElement).value).toBe('12');
    await user.clear(players);
    await user.type(players, '100');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Erlaubt sind 2 bis 64.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    await user.clear(players);
    await user.type(players, '16');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        ...SETTINGS.settings,
        maxPlayersPerRoom: 16,
        gameDefaults: DEFAULT_GAME_CONFIG,
      });
    });
  });

  test('admins set Bidrix game defaults for new rooms; Listrix-only options are gone', async () => {
    const user = userEvent.setup();
    const calls = adminApi({
      'GET /api/admin/settings': [
        200,
        { settings: { ...SETTINGS.settings, gameDefaults: DEFAULT_GAME_CONFIG } },
      ],
      'PUT /api/admin/settings': (body) => [200, { settings: body }],
    });
    renderApp('/app/admin?tab=instance');
    const section = (await screen.findByRole('heading', { name: 'Spielvorgaben' })).closest('section');
    if (!section) throw new Error('section missing');
    const s = within(section);
    for (const label of ['Mindestgebot', 'Erhöhen um mindestens', 'Höchstgebot', 'Kreuze bis zum Scheitern'])
      expect(s.getByLabelText(label)).toBeTruthy();
    expect(s.getByRole('switch', { name: /Länge der Lösungsliste zeigen/u })).toBeTruthy();
    expect(section.textContent).not.toMatch(/Antwortzeit|Rangliste|Klassisch|Spielerwahl/u);
    const strikes = s.getByLabelText('Kreuze bis zum Scheitern');
    await user.clear(strikes);
    await user.type(strikes, '0');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await user.clear(strikes);
    await user.type(strikes, '2');
    await user.selectOptions(s.getByLabelText('Höchstgebot'), 'unlimited');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
        gameDefaults: { ...DEFAULT_GAME_CONFIG, maxStrikes: 2, maxBid: 'unlimited' },
      });
    });
  });

  test('system tab shows version and connected sockets', async () => {
    const user = userEvent.setup();
    adminApi();
    renderApp('/app/admin');
    await user.click(await screen.findByRole('tab', { name: 'System' }));
    const panel = await screen.findByRole('tabpanel');
    expect(await within(panel).findByText('1.4.2')).toBeTruthy();
    const sockets = within(panel).getByText('Echtzeit-Verbindungen').closest('div');
    expect(sockets?.textContent).toContain('17');
    expect(within(panel).getByText('12 MB')).toBeTruthy();
  });

  test('admin can close an active room with confirmation', async () => {
    const user = userEvent.setup();
    const room = {
      id: 'r1',
      code: 'ABC234',
      name: 'Spieleabend',
      status: 'playing',
      locked: false,
      createdAt: '2026-12-03T09:00:00.000Z',
      host: 'ben',
      participants: 4,
      phase: 'thinking',
    };
    const calls = adminApi({
      'GET /api/admin/rooms': [200, { rooms: [room] }],
      'POST /api/admin/rooms/r1/close': [204, null],
    });
    renderApp('/app/admin?tab=rooms');
    expect(await screen.findByText('ABC234')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Raum Spieleabend beenden' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Raum beenden' }),
    );
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.url === '/api/admin/rooms/r1/close')).toBe(true);
    });
  });

  test('moderators do not reach the administration', async () => {
    stubFetch({ 'GET /api/instance': [200, INSTANCE], 'GET /api/auth/me': [200, { user: MOD }] });
    renderApp('/app/admin');
    expect(await screen.findByRole('heading', { name: 'Seite nicht gefunden' })).toBeTruthy();
  });
});

const HISTORY_ITEM = {
  id: 'h1',
  roomName: 'Spieleabend',
  questionSetTitle: 'Hauptstädte',
  playedAt: '2026-12-02T19:30:00.000Z',
  mode: 'teams',
  rounds: 2,
  host: 'ben',
  results: {
    rows: [
      { sideId: 's1', name: 'Eulen', color: 'violet', score: 9, rank: 1, memberNames: ['Mara', 'Tom'] },
      { sideId: 's2', name: 'Füchse', color: 'teal', score: 9, rank: 1, memberNames: ['Lea'] },
      { sideId: 's3', name: 'Dachse', color: 'amber', score: 4, rank: 3, memberNames: ['Ole'] },
    ],
    winners: ['s1', 's2'],
    tie: true,
  },
  payload: {
    teamMode: 'teams',
    maxStrikes: 3,
    sides: [],
    rounds: [
      {
        prompt: 'Nenne Hauptstädte der EU',
        bid: 9,
        bidderName: 'Eulen',
        result: 'success',
        tiebreak: false,
        correct: 9,
        strikes: 1,
        reason: 'target',
        bids: [
          { name: 'Füchse', amount: 5 },
          { name: 'Eulen', amount: 9 },
          { name: 'Dachse', amount: null, timeout: true },
          { name: 'Füchse', amount: null },
        ],
        awards: [{ name: 'Eulen', points: 9 }],
      },
      {
        prompt: 'Nenne Flüsse in Europa',
        bid: 6,
        bidderName: 'Füchse',
        result: 'failure',
        tiebreak: false,
        correct: 2,
        strikes: 3,
        reason: 'strikes',
        bids: [{ name: 'Füchse', amount: 6, award: true }],
        awards: [
          { name: 'Eulen', points: 6 },
          { name: 'Dachse', points: 4 },
        ],
      },
    ],
  },
};

describe('history', () => {
  test('moderator sees own games with winner and expandable ranking', async () => {
    const user = userEvent.setup();
    stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/auth/me': [200, { user: MOD }],
      'GET /api/history?limit=25&offset=0': [200, { items: [HISTORY_ITEM] }],
    });
    renderApp('/app/history');
    expect(await screen.findByText('Spieleabend')).toBeTruthy();
    expect(screen.getByText('Hauptstädte')).toBeTruthy();
    expect(screen.getByText('Eulen, Füchse (geteilt)')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Alle Spiele' })).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Details zu Spieleabend' });
    await user.click(toggle);
    const details = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    if (!details) throw new Error('details missing');
    const d = within(details);
    // Endstand mit geteilten Rängen.
    const final = d.getByRole('heading', { name: 'Endstand – geteilter Sieg' }).parentElement;
    const ranks = [...(final?.querySelectorAll('li') ?? [])].map((li) => li.textContent);
    expect(ranks[0]).toMatch(/^1\.Eulen.*Mara, Tom9$/u);
    expect(ranks[1]).toMatch(/^1\.Füchse.*Lea9$/u);
    expect(ranks[2]).toMatch(/^3\.Dachse/u);
    expect(d.getAllByRole('img', { name: 'Sieg' })).toHaveLength(2);
    // Runden: Frage, Ergebnis, Beweis, Punkte, Gebotsleiter mit Pass, Zeitablauf und Zuschlag.
    const rounds = d.getByRole('heading', { name: 'Runden' }).parentElement?.querySelector('ol');
    const [r1, r2] = [...(rounds?.children ?? [])] as HTMLElement[];
    if (!r1 || !r2) throw new Error('rounds missing');
    expect(r1.textContent).toContain('Runde 1');
    expect(r1.textContent).toContain('Nenne Hauptstädte der EU');
    expect(r1.textContent).toContain('Geschafft');
    expect(r1.textContent).toContain('9 von 9 richtig · 1 von 3 Kreuzen');
    expect(r1.textContent).toContain('+9Eulen');
    const ladder = within(r1).getByRole('list', { name: 'Gebote in Reihenfolge' });
    expect([...ladder.children].map((li) => li.textContent)).toEqual([
      'Füchse5',
      'Eulen9',
      'DachsepasstZeit',
      'Füchsepasst',
    ]);
    expect(r2.textContent).toContain('Gescheitert');
    expect(r2.textContent).toContain('2 von 6 richtig · 3 von 3 Kreuzen');
    expect(r2.textContent).toContain('+6Eulen');
    expect(r2.textContent).toContain('+4Dachse');
    expect(within(r2).getByRole('list', { name: 'Gebote in Reihenfolge' }).textContent).toContain('Zuschlag');
  });

  test('older entries without round details still show the final score', async () => {
    const user = userEvent.setup();
    stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/auth/me': [200, { user: MOD }],
      'GET /api/history?limit=25&offset=0': [
        200,
        {
          items: [
            {
              ...HISTORY_ITEM,
              payload: {
                rounds: [{ prompt: 'Alt', bid: 3, bidderName: 'Eulen', result: 'success', awards: [] }],
              },
            },
          ],
        },
      ],
    });
    renderApp('/app/history');
    await user.click(await screen.findByRole('button', { name: 'Details zu Spieleabend' }));
    expect(await screen.findByText('Alt')).toBeTruthy();
    expect(screen.getByText('Keine Punkte vergeben')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Gebote in Reihenfolge' })).toBeNull();
  });

  test('empty history explains where games appear', async () => {
    stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/auth/me': [200, { user: MOD }],
      'GET /api/history?limit=25&offset=0': [200, { items: [] }],
    });
    renderApp('/app/history');
    expect(await screen.findByText('Noch keine Spiele')).toBeTruthy();
  });

  test('admin can switch to all games and delete an entry with confirmation', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/auth/me': [200, { user: ADMIN }],
      'GET /api/history?limit=25&offset=0': [200, { items: [] }],
      'GET /api/admin/history?limit=25&offset=0': [200, { items: [HISTORY_ITEM] }],
      'DELETE /api/admin/history/h1': [204, null],
    });
    renderApp('/app/history');
    await user.click(await screen.findByRole('radio', { name: 'Alle Spiele' }));
    expect(await screen.findByText('Spieleabend')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Eintrag Spieleabend löschen' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/admin/history/h1')).toBe(true);
    });
  });
});
