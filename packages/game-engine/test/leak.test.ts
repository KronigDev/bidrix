import { describe, expect, test } from 'vitest';
import {
  apply,
  eventsFor,
  playerViewOf,
  projectPlayersFor,
  projectPublic,
  type Command,
  type Ctx,
  type DomainEvent,
  type GameState,
} from '../src/index.ts';
import {
  addPlayer,
  as,
  BUNDESLAENDER,
  createTeam,
  FARBEN,
  host,
  newGame,
  ok,
  run,
  step,
  sys,
  T0,
  TOP5_LAENDER,
  type Step,
} from './helpers.ts';

/**
 * Geheime Formen: Texte nicht aufgedeckter Lösungen (alle Fragen; aufgedeckt zählt nur die aktuelle) und Aliasse
 * aller Lösungen – auch aufgedeckter. Öffentlich erscheint eine aufgedeckte Lösung nur mit ihrem Haupttext.
 */
function secretForms(s: GameState): string[] {
  const q = s.round ? s.questions[s.round.questionIndex] : undefined;
  const revealed = new Set(s.round?.reveals.map((r) => r.answerId) ?? []);
  return s.questions
    .flatMap((qq) => qq.answers.map((a) => ({ a, current: qq === q })))
    .flatMap(({ a, current }) => (current && revealed.has(a.id) ? a.aliases : [a.text, ...a.aliases]));
}

/** Alle Strings eines Werts (rekursiv, inkl. Objektschlüssel). */
function strings(v: unknown, acc: string[] = []): string[] {
  if (typeof v === 'string') acc.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, acc);
  else if (v !== null && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      acc.push(k);
      strings(x, acc);
    }
  return acc;
}

const escape = (t: string) => t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

function assertNoLeak(s: GameState, events: DomainEvent[], label: string): void {
  const pub = projectPublic(s);
  const payloads: [string, unknown][] = [
    ['public', pub],
    ['public events', eventsFor(events, 'public')],
    ['player events', eventsFor(events, 'player')],
  ];
  for (const sideId of [...s.sides.map((x) => x.id), null]) {
    const shared = projectPlayersFor(pub, s, sideId);
    // Eigene offene Einreichungen hat die Seite selbst getippt; geprüft wird alles andere.
    const { [sideId ?? '']: _own, ...foreign } = shared.pendingProofsBySide;
    expect(foreign, `${label}: foreign pending proofs for ${String(sideId)}`).toEqual({});
    payloads.push([`players ${String(sideId)}`, { ...shared, pendingProofsBySide: foreign }]);
    for (const p of s.players.filter((x) => x.sideId === sideId)) {
      const me = playerViewOf(shared, p.id);
      payloads.push([`player ${p.id}`, { ...me, pendingProofsBySide: {} }]);
      expect(Object.keys(me.pendingProofsBySide).every((k) => k === sideId)).toBe(true);
    }
  }
  const forms = secretForms(s);
  for (const [who, payload] of payloads) {
    const all = strings(payload).map((x) => x.toLowerCase());
    expect(
      all.some((x) => x === 'match' || x === 'aliases'),
      `${label}: ${who} has match/aliases`,
    ).toBe(false);
    for (const form of forms) {
      const re = new RegExp(`(^|[^\\p{L}])${escape(form)}($|[^\\p{L}])`, 'u');
      expect(
        all.some((x) => re.test(x)),
        `${label}: "${form}" leaked to ${who}`,
      ).toBe(false);
    }
  }
}

/** Eigene Teamnamen: „Team Rot“/„Team Blau“ enthielten Lösungen der Farbenfrage. */
function teamLobby(): GameState {
  let s = newGame({ rounds: 2, tieBreak: 'tiebreak_round', bidSeconds: 10 }, [
    BUNDESLAENDER,
    FARBEN,
    TOP5_LAENDER,
  ]);
  s = run(s, ...['A', 'B', 'C'].map((n): Step => [addPlayer(n), sys()]));
  return run(
    s,
    createTeam('T1', 'Team Eins', 'coral'),
    createTeam('T2', 'Team Zwei', 'azure'),
    { type: 'team.assign', playerId: 'A', teamId: 'T1' },
    { type: 'team.assign', playerId: 'B', teamId: 'T2' },
    { type: 'team.assign', playerId: 'C', teamId: 'T1' },
  );
}

const attemptId = (s: GameState, text: string): string => {
  const a = s.round?.proving?.attempts.find((x) => x.text === text);
  if (!a) throw new Error(`no attempt ${text}`);
  return a.id;
};

describe('secret answers never reach players or the public', () => {
  test('through a full game with bidding, proving, undo, timeout and tiebreak', () => {
    let s = teamLobby();
    const go = (cmd: Command, c: Ctx = host()) => {
      const r = apply(s, cmd, c);
      s = ok(r);
      assertNoLeak(s, r.ok ? r.events : [], `${cmd.type} → ${s.phase}`);
    };
    const judgeText = (text: string, verdict: 'correct' | 'wrong' | 'duplicate', answerId?: string) => {
      go({
        type: 'proof.judge',
        attemptId: attemptId(s, text),
        verdict,
        ...(answerId === undefined ? {} : { answerId }),
      });
    };
    assertNoLeak(s, [], 'lobby');

    // Runde 1: Bundesländer. T1 eröffnet, T2 überbietet, T1 passt per Zeitablauf → T2 beweist 4 und scheitert.
    go({ type: 'player.ready', ready: true }, as('A'));
    go({ type: 'game.start' });
    go({ type: 'round.intro' });
    go({ type: 'thinking.start' });
    go({ type: 'thinking.done', done: true }, as('B'));
    go({ type: 'game.pause' });
    go({ type: 'game.resume' });
    go({ type: 'thinking.end' });
    go({ type: 'bid.place', amount: 3 }, as('A'));
    go({ type: 'bid.place', amount: 4 }, as('B'));
    go({ type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 60_000));
    expect(s.phase).toBe('proving');
    go({ type: 'proof.submit', text: 'Freistaat Bayern' }, as('B'));
    go({ type: 'proof.submit', text: 'NRW' }, as('B'));
    go({ type: 'proof.submit', text: 'Mallorca' }, as('B'));
    judgeText('Freistaat Bayern', 'correct', 'by');
    judgeText('Mallorca', 'wrong');
    go({ type: 'proof.record', text: 'Hamburg', answerId: 'hh' });
    go({ type: 'undo' });
    go({ type: 'proof.strike', delta: 1 });
    go({ type: 'proof.strike', delta: 1 });
    expect(s.phase).toBe('round_resolution');
    go({ type: 'reveal.one', answerId: 'sl' });
    go({ type: 'standings.show' });
    go({ type: 'round.next' });

    // Runde 2: Farben. T2 bietet das Maximum und beweist; Korrektur führt zum Gleichstand.
    go({ type: 'round.intro' });
    go({ type: 'thinking.start' });
    go({ type: 'thinking.end' });
    go({ type: 'bid.place', amount: 3 }, as('B'));
    go({ type: 'proof.submit', text: 'Rot' }, as('B'));
    go({ type: 'proof.submit', text: 'Grün' }, as('B'));
    judgeText('Rot', 'correct', 'r');
    judgeText('Grün', 'correct', 'g');
    go({ type: 'proof.record', text: 'Blau', answerId: 'b' });
    go({ type: 'score.adjust', sideId: 'T2', delta: 1, reason: 'Ausgleich' });
    go({ type: 'standings.show' });
    go({ type: 'round.next' });
    expect(s.tiebreakSideIds).toEqual(['T1', 'T2']);

    // Stechrunde: Top 5 Länder.
    go({ type: 'round.intro' });
    go({ type: 'thinking.start' });
    go({ type: 'thinking.end' });
    go({ type: 'bid.place', amount: 1 }, as('A'));
    go({ type: 'bid.pass' }, as('B'));
    go({ type: 'proof.submit', text: 'Russland' }, as('C'));
    go({ type: 'game.pause' });
    go({ type: 'game.resume' });
    judgeText('Russland', 'correct', 'r1');
    expect(s.phase).toBe('round_resolution');
    go({ type: 'standings.show' });
    go({ type: 'round.next' });
    expect(s.phase).toBe('finished');
    expect(projectPublic(s).question).toBeNull();
    expect(projectPublic(s).results?.winners).toEqual(['T1']);
  });

  test('after reveal.all every answer may be shown', () => {
    const s = run(
      teamLobby(),
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'round.end' },
      { type: 'reveal.all' },
    );
    const json = JSON.stringify(projectPublic(s));
    expect(json).toContain('Thüringen');
    expect(json).not.toContain('Freistaat');
  });

  test('a correct judgement on an alias or a multi-answer text publishes only the revealed answer', () => {
    let s = run(
      teamLobby(),
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
      { type: 'thinking.end' },
      [{ type: 'bid.place', amount: 5 }, as('A')],
      [{ type: 'bid.pass' }, as('B')],
    );
    for (const [text, answerId] of [
      ['Freistaat Bayern', 'by'],
      ['NRW', 'nw'],
      ['Hessen und Berlin', 'he'],
    ] as const) {
      s = step(s, { type: 'proof.submit', text }, as('A'));
      const r = apply(
        s,
        { type: 'proof.judge', attemptId: attemptId(s, text), verdict: 'correct', answerId },
        host(),
      );
      s = ok(r);
      assertNoLeak(s, r.ok ? r.events : [], `correct "${text}"`);
      const json = JSON.stringify([projectPublic(s), eventsFor(r.ok ? r.events : [], 'public')]);
      expect(json).not.toContain(text);
    }
    expect(projectPublic(s).revealed.map((x) => x.text)).toEqual(['Bayern', 'Nordrhein-Westfalen', 'Hessen']);
  });

  test('a pending proof that names a hidden answer stays with its side', () => {
    const s = run(
      teamLobby(),
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
      { type: 'thinking.end' },
      [{ type: 'bid.place', amount: 2 }, as('A')],
      [{ type: 'bid.pass' }, as('B')],
    );
    const pending = step(s, { type: 'proof.submit', text: 'Berlin' }, as('C'));
    const pub = projectPublic(pending);
    expect(JSON.stringify(pub)).not.toContain('Berlin');
    expect(JSON.stringify(projectPlayersFor(pub, pending, 'T2'))).not.toContain('Berlin');
    expect(JSON.stringify(projectPlayersFor(pub, pending, 'T1'))).toContain('Berlin');
  });
});
