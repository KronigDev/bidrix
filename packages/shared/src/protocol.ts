import { z } from 'zod';
import type { Question } from './schemas/question.ts';

/**
 * Echtzeitprotokoll zwischen Browser und Server (Socket.IO, Pfad `/socket.io`).
 * Der Server bestimmt den Akteur ausschließlich aus der Verbindung, nie aus dem Payload.
 */
export const SOCKET_PATH = '/socket.io';

export const ConnectionKindSchema = z.enum(['host', 'player', 'spectator', 'display']);
export type ConnectionKind = z.infer<typeof ConnectionKindSchema>;

export const HandshakeAuthSchema = z.strictObject({
  kind: ConnectionKindSchema,
  roomId: z.uuid().optional(),
  token: z.string().max(100).optional(),
});
export type HandshakeAuth = z.infer<typeof HandshakeAuthSchema>;

/** Kommandos, die Spieler selbst senden dürfen. */
export const PLAYER_COMMANDS = [
  'player.ready',
  'player.chooseTeam',
  'thinking.done',
  'bid.place',
  'bid.pass',
  'proof.submit',
] as const;

export const TEAM_COLORS = ['coral', 'azure', 'lime', 'violet', 'amber', 'teal', 'rose', 'slate'] as const;
export type TeamColor = (typeof TEAM_COLORS)[number];
export const MAX_TEAMS = 8;
/**
 * Harte Obergrenze eines Gebots, auch bei `maxBid: 'unlimited'`. Die Projektion meldet dann `maxBid: MAX_BID`;
 * Oberflächen zeigen diese Grenze nicht als Obergrenze an.
 */
export const MAX_BID = 1000;
/** Höchstzahl Mitglieder je Team (Spezifikation: 1–8 Mitglieder; leere Teams sind erlaubt). */
export const TEAM_MEMBER_LIMIT = 8;
export const MAX_TEAM_NOTE_ITEMS = 300;
export const MAX_PRIVATE_NOTE_ITEMS = 200;

export const GameCommandPayloadSchema = z.strictObject({
  actionId: z.uuid(),
  /** Wird serverseitig mit dem Engine-Schema geprüft. */
  command: z.looseObject({ type: z.string().max(40) }),
});
export type GameCommandPayload = z.infer<typeof GameCommandPayloadSchema>;

export const NotesUpdatePayloadSchema = z.strictObject({
  items: z.array(z.unknown()).max(MAX_PRIVATE_NOTE_ITEMS),
});

const noteId = z.uuid();
const noteText = z.string().trim().min(1).max(120);

/** Operationen auf der gemeinsamen Teamliste; der Server wendet sie serialisiert an. */
export const TeamNoteOpSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), id: noteId, text: noteText, afterId: noteId.optional() }),
  z.strictObject({ kind: z.literal('edit'), id: noteId, text: noteText }),
  z.strictObject({ kind: z.literal('remove'), id: noteId }),
  z.strictObject({ kind: z.literal('move'), id: noteId, toIndex: z.int().min(0).max(MAX_TEAM_NOTE_ITEMS) }),
  z.strictObject({ kind: z.literal('toggleUsed'), id: noteId }),
]);
export type TeamNoteOp = z.infer<typeof TeamNoteOpSchema>;

/**
 * `team-notes:op`: eine Operation auf der Liste des eigenen Teams. Das Team bestimmt der Server aus dem aktuellen
 * Spielzustand; eine mitgesendete `teamId` dient nur der Absicherung (passt sie nicht, wird abgelehnt).
 */
export const TeamNotesOpPayloadSchema = z.strictObject({
  teamId: z.uuid().optional(),
  op: TeamNoteOpSchema,
});
export type TeamNotesOpPayload = z.infer<typeof TeamNotesOpPayloadSchema>;

export interface TeamNotesState {
  teamId: string;
  version: number;
  items: { id: string; text: string; used: boolean; byPlayerId: string }[];
}

export type CommandAck = { ok: true; version: number } | { ok: false; error: string; message?: string };
export type NotesAck = { ok: true } | { ok: false; error: string };
/** Antwort auf `team-notes:op`: bei Erfolg der neue Gesamtzustand der eigenen Teamliste. */
export type TeamNotesAck = { ok: true; state: TeamNotesState } | { ok: false; error: string };
export interface TimeSyncAck {
  serverNow: number;
}

/**
 * `game:state`: Projektion der Rolle plus die Domänenereignisse des Commits, die diese Rolle sehen darf
 * (Regie: alle, sonst nur `audience: "public"`; beim Verbinden leer). Eine Nachricht je Commit und Empfänger.
 */
export interface StatePayload<V = unknown, E = unknown> {
  view: V;
  serverNow: number;
  events: E[];
  /**
   * Nur Spieler, nur im ersten Zustand nach dem Verbinden: die eigene Teilnehmer-ID. Spieler erhalten danach eine
   * für alle Spieler des Raums gleiche Ansicht (`PlayersView`) und bilden daraus `me` (`playerViewOf`).
   */
  playerId?: string;
}

/**
 * `game:catalog` (nur Regie): der Fragenkatalog des Spiels mit Lösungen und Aliassen. Wird vor dem ersten Zustand
 * und danach nur bei Änderung gesendet; Regie-Zustände verweisen über `view.catalogKey` darauf.
 */
export interface CatalogPayload {
  gameId: string;
  key: string;
  questions: Question[];
}

export interface PresencePayload {
  connected: string[];
  hostConnected: boolean;
}

/** Ereignisnamen Server → Client. */
export const SERVER_EVENTS = {
  state: 'game:state',
  catalog: 'game:catalog',
  notes: 'notes:state',
  teamNotes: 'team-notes:state',
  presence: 'room:presence',
  closed: 'room:closed',
  replaced: 'session:replaced',
  kicked: 'room:kicked',
} as const;

/** Ereignisnamen Client → Server. */
export const CLIENT_EVENTS = {
  command: 'game:command',
  notes: 'notes:update',
  teamNotes: 'team-notes:op',
  timeSync: 'time:sync',
} as const;

export const SOCKET_LIMITS = {
  maxPayloadBytes: 64 * 1024,
  commandsPer5s: 20,
  /** Regie (angemeldeter Host-Socket): moderiert zügig, eigenes größeres Budget. */
  hostCommandsPer5s: 100,
  notesPerSecond: 10,
  disconnectGraceMs: 15_000,
} as const;
