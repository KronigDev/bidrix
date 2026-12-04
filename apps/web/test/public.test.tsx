import { screen, waitFor } from '@testing-library/react';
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
  test('example board reveals no answers', async () => {
    stubFetch({ 'GET /api/instance': [200, INSTANCE] });
    const { container } = renderApp('/');
    const board = await screen.findByRole('figure');
    expect(board.textContent).not.toMatch(/Berlin|Hamburg|München|Köln|Frankfurt/u);
    expect(container.textContent).toContain('Die fünf größten Städte Deutschlands');
  });
});
