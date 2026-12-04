import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';
import { err, INSTANCE, renderApp, stubFetch, UNAUTH } from './render.tsx';

const ME = { user: { id: 'u1', username: 'anna', role: 'admin', mustChangePassword: false } };
const JOIN_INFO = { roomName: 'Spieleabend', requiresPin: false, full: false, acceptingPlayers: true };

describe('public flows', () => {
  test('landing join box navigates to join with normalized code', async () => {
    const user = userEvent.setup();
    stubFetch({ 'GET /api/instance': [200, INSTANCE], 'GET /api/join/ABC2DE': [200, JOIN_INFO] });
    const { router } = renderApp('/');
    await user.type(await screen.findByLabelText('Raumcode'), ' ab-c2 de');
    await user.click(screen.getByRole('button', { name: 'Beitreten' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/join/ABC2DE');
    });
  });

  test('setup posts token and credentials then lands in app', async () => {
    const user = userEvent.setup();
    let me: [number, unknown] = UNAUTH;
    const calls = stubFetch({
      'GET /api/instance': [200, { ...INSTANCE, setupRequired: true }],
      'GET /api/auth/me': () => me,
      'POST /api/setup': () => {
        me = [200, ME];
        return [201, { ok: true }];
      },
    });
    const { router } = renderApp('/setup');
    await user.type(await screen.findByLabelText('Einrichtungscode'), 'tok-123');
    await user.type(screen.getByLabelText('Benutzername'), 'anna');
    await user.type(screen.getByLabelText('Passwort'), 'sehr-geheim-1');
    await user.type(screen.getByLabelText('Passwort wiederholen'), 'sehr-geheim-1');
    await user.click(screen.getByRole('button', { name: 'Instanz einrichten' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/app');
    });
    expect(calls.find((c) => c.url === '/api/setup')?.body).toEqual({
      token: 'tok-123',
      username: 'anna',
      password: 'sehr-geheim-1',
    });
  });

  test('setup validates matching passwords before sending', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      'GET /api/instance': [200, { ...INSTANCE, setupRequired: true }],
      'GET /api/auth/me': UNAUTH,
    });
    renderApp('/setup');
    await user.type(await screen.findByLabelText('Einrichtungscode'), 'tok');
    await user.type(screen.getByLabelText('Benutzername'), 'anna');
    await user.type(screen.getByLabelText('Passwort'), 'sehr-geheim-1');
    await user.type(screen.getByLabelText('Passwort wiederholen'), 'anders-123456');
    await user.click(screen.getByRole('button', { name: 'Instanz einrichten' }));
    expect(await screen.findByText('Die Passwörter stimmen nicht überein.')).toBeTruthy();
    expect(calls.some((c) => c.url === '/api/setup')).toBe(false);
  });

  test('setup is hidden when an admin exists', async () => {
    stubFetch({ 'GET /api/instance': [200, INSTANCE], 'GET /api/auth/me': UNAUTH });
    const { router } = renderApp('/setup');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
  });

  test('login shows invalid credentials message', async () => {
    const user = userEvent.setup();
    stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/auth/me': UNAUTH,
      'POST /api/auth/login': err(401, 'INVALID_CREDENTIALS'),
    });
    renderApp('/login');
    await user.type(await screen.findByLabelText('Benutzername'), 'anna');
    await user.type(screen.getByLabelText('Passwort'), 'falsch-falsch');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Benutzername oder Passwort ist falsch.',
    );
  });

  test('login returns to the requested page', async () => {
    const user = userEvent.setup();
    let me: [number, unknown] = UNAUTH;
    stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/auth/me': () => me,
      'POST /api/auth/login': () => {
        me = [200, ME];
        return [200, { ok: true }];
      },
    });
    const { router } = renderApp('/login?next=%2Fapp%2Fsets');
    await user.type(await screen.findByLabelText('Benutzername'), 'anna');
    await user.type(screen.getByLabelText('Passwort'), 'richtig-richtig');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/app/sets');
    });
  });

  test('join asks for pin only when required', async () => {
    stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/join/ABC2DE': [200, JOIN_INFO],
      'GET /api/join/PQR234': [200, { ...JOIN_INFO, requiresPin: true }],
    });
    const first = renderApp('/join/ABC2DE');
    expect(await screen.findByText('Spieleabend')).toBeTruthy();
    expect(screen.queryByLabelText('PIN')).toBeNull();
    first.unmount();
    renderApp('/join/PQR234');
    expect(await screen.findByLabelText('PIN')).toBeTruthy();
  });

  test('join shows name taken error inline', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/join/ABC2DE': [200, JOIN_INFO],
      'POST /api/join/ABC2DE': err(409, 'NAME_TAKEN'),
    });
    renderApp('/join/ABC2DE');
    const name = await screen.findByLabelText('Dein Name');
    await user.type(name, 'Anna');
    await user.click(screen.getByRole('button', { name: 'Mitspielen' }));
    expect(await screen.findByText('Dieser Name ist im Raum schon vergeben.')).toBeTruthy();
    expect(name.getAttribute('aria-invalid')).toBe('true');
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchObject({ name: 'Anna' });
    expect(typeof (post?.body as { avatarSeed: string }).avatarSeed).toBe('string');
  });

  test('join success goes to the player view', async () => {
    const user = userEvent.setup();
    stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/join/ABC2DE': [200, JOIN_INFO],
      'POST /api/join/ABC2DE': [201, { roomId: 'r-1', participantId: 'p-1' }],
    });
    const { router } = renderApp('/join/ABC2DE');
    await user.type(await screen.findByLabelText('Dein Name'), 'Anna');
    await user.click(screen.getByRole('button', { name: 'Mitspielen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/play/r-1');
    });
  });

  test('unknown room code shows a clear message', async () => {
    stubFetch({ 'GET /api/instance': [200, INSTANCE], 'GET /api/join/ZZZ999': err(404, 'ROOM_NOT_FOUND') });
    renderApp('/join/ZZZ999');
    expect(await screen.findByText('Diesen Raum gibt es nicht oder er ist geschlossen.')).toBeTruthy();
  });
});

describe('landing privacy', () => {
  test('example round shows bids, never answers', async () => {
    stubFetch({ 'GET /api/instance': [200, INSTANCE] });
    renderApp('/');
    const board = await screen.findByRole('figure', { name: 'Beispiel einer Bietrunde' });
    expect(board.textContent).toContain('Nenne Hauptstädte der EU-Staaten');
    expect(board.textContent).not.toMatch(/Berlin|Paris|Rom|Madrid|Wien/u);
    expect(within(board).getByRole('list', { name: 'Gebote, neuestes oben' }).children).toHaveLength(5);
  });
});

describe('landing and attribution', () => {
  test('landing explains the four steps and offers join and host entry', async () => {
    stubFetch({ 'GET /api/instance': [200, INSTANCE] });
    renderApp('/');
    const steps = await screen.findByRole('heading', { name: "So funktioniert's" });
    const list = steps.parentElement?.querySelector('ol');
    expect(
      [...(list?.querySelectorAll('li') ?? [])].map((li) => li.querySelector('span + span')?.textContent),
    ).toEqual(['Liste notieren', 'Bieten', 'Beweisen', 'Punkte']);
    expect(screen.getByLabelText('Raumcode')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Zur Moderation' }).getAttribute('href')).toBe('/app');
    expect(document.body.textContent).not.toMatch(/listrix/iu);
  });

  test('footer credits the licence holder and opens the bundled licence text', async () => {
    const user = userEvent.setup();
    stubFetch({
      'GET /api/instance': [200, { ...INSTANCE, authorName: '', authorUrl: '', repositoryUrl: '' }],
    });
    renderApp('/');
    const footer = await screen.findByRole('contentinfo');
    expect(await within(footer).findByText('© 2026 Niklas Kronig')).toBeTruthy();
    // Ohne REPOSITORY_URL gibt es keinen Quellcode-Link – Bidrix erfindet keine Adresse.
    expect(within(footer).queryByRole('link')).toBeNull();
    await user.click(within(footer).getByRole('button', { name: 'MIT-Lizenz' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lizenz' });
    expect(within(dialog).getByLabelText('Lizenztext').textContent).toContain(
      'Permission is hereby granted, free of charge',
    );
  });

  test('footer links the repository only when it is configured', async () => {
    stubFetch({ 'GET /api/instance': [200, INSTANCE] });
    renderApp('/');
    const footer = await screen.findByRole('contentinfo');
    const repo = await within(footer).findByRole('link', { name: /^Quellcode/u });
    // AUTHOR_NAME (hier „Jane Doe“) ändert die ©-Zeile nicht.
    expect(within(footer).getByText('© 2026 Niklas Kronig')).toBeTruthy();
    expect(repo.getAttribute('href')).toBe(INSTANCE.repositoryUrl);
    expect(repo.getAttribute('rel')).toContain('noopener');
  });

  test('about dialog: author from the licence, AUTHOR_NAME overrides, Listrix credit, licence text', async () => {
    const user = userEvent.setup();
    stubFetch({
      'GET /api/instance': [200, { ...INSTANCE, authorName: '', authorUrl: '', repositoryUrl: '' }],
    });
    const first = renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Über Bidrix' }));
    let dialog = await screen.findByRole('dialog', { name: 'Über Bidrix' });
    expect(within(dialog).getByTestId('about-copyright').textContent).toBe(
      '© 2026 Niklas Kronig · MIT-Lizenz',
    );
    expect(within(dialog).getByText('Bidrix basiert auf Listrix (MIT-Lizenz).')).toBeTruthy();
    expect(within(dialog).queryByText('Quellcode')).toBeNull();
    const license = within(dialog).getByRole('button', { name: 'MIT-Lizenz' });
    expect(license.getAttribute('aria-expanded')).toBe('false');
    await user.click(license);
    expect(license.getAttribute('aria-expanded')).toBe('true');
    expect(within(dialog).getByLabelText('Lizenztext').textContent).toContain('MIT License');
    first.unmount();

    stubFetch({ 'GET /api/instance': [200, { ...INSTANCE, authorUrl: 'javascript:alert(1)' }] });
    renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Über Bidrix' }));
    dialog = await screen.findByRole('dialog', { name: 'Über Bidrix' });
    // AUTHOR_NAME füllt nur die Autor-Zeile; die ©-Zeile bleibt beim Rechteinhaber laut LICENSE.
    expect(within(dialog).getByTestId('about-copyright').textContent).toBe(
      '© 2026 Niklas Kronig · MIT-Lizenz',
    );
    expect(within(dialog).getByText('Jane Doe')).toBeTruthy();
    // Nur http(s) wird verlinkt.
    expect(within(dialog).queryByRole('link', { name: /Jane Doe/u })).toBeNull();
    expect(within(dialog).getByText('Quellcode')).toBeTruthy();
  });
});
