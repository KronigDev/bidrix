import {
  apply,
  createGame,
  projectHost,
  type Command,
  type GameState,
  type HostView,
} from '@bidrix/game-engine';
import { DEFAULT_GAME_CONFIG, type GameConfig, type Question } from '@bidrix/shared';

export const Q_FARBEN: Question = {
  id: 'q-farben',
  prompt: 'Nenne die Farben des Regenbogens.',
  category: 'Allgemeinwissen',
  description: null,
  hints: [],
  source: null,
  asOf: null,
  ordered: false,
  mediaRef: null,
  answers: ['Rot', 'Orange', 'Gelb', 'Grün', 'Blau', 'Violett'].map((t, i) => ({
    id: `a${String(i + 1)}`,
    text: t,
    aliases: [],
    points: null,
    rank: null,
  })),
};

type Actor = { role: 'host' } | { role: 'system' } | { role: 'player'; playerId: string };
let seq = 0;
const ctx = (actor: Actor) => ({
  now: 1_000_000,
  actor,
  random: () => 0.42,
  newId: () => `id-${String(++seq)}`,
});

/** Kommando, optional mit Spieler als Absender: `[cmd, 'p1']`. */
export type Step = Command | [Command, string];

/** Echter Engine-Zustand: Spiel anlegen, Kommandos anwenden. Wirft bei abgelehnten Kommandos. */
export function gameState(
  players: string[],
  commands: Step[] = [],
  config: Partial<GameConfig> = {},
): GameState {
  let s = createGame({
    id: 'g1',
    config: { ...DEFAULT_GAME_CONFIG, ...config },
    questions: [Q_FARBEN, { ...Q_FARBEN, id: 'q2' }],
    now: 1_000_000,
  });
  const adds: Step[] = players.map((name, i) => ({
    type: 'player.add',
    playerId: `p${String(i + 1)}`,
    name,
    avatarSeed: name,
  }));
  for (const step of [...adds, ...commands]) {
    const [c, by] = Array.isArray(step) ? step : [step, null];
    const actor: Actor = by
      ? { role: 'player', playerId: by }
      : c.type === 'player.add'
        ? { role: 'system' }
        : { role: 'host' };
    const r = apply(s, c, ctx(actor));
    if (!r.ok) throw new Error(`${c.type}: ${r.error}`);
    s = r.state;
  }
  return s;
}

export function hostView(
  players: string[],
  commands: Step[] = [],
  config: Partial<GameConfig> = {},
): HostView {
  return projectHost(gameState(players, commands, config));
}

/** Schritte bis zu typischen Phasen (Spieler p1, p2). */
export const TO = {
  roundPrep: [{ type: 'game.start' }] as Step[],
  thinking: [{ type: 'game.start' }, { type: 'round.intro' }, { type: 'thinking.start' }] as Step[],
};
