import { MAX_TEAM_NOTE_ITEMS, TEAM_COLORS } from '@bidrix/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Relationales Schema von Bidrix in PostgreSQL. Alle Tabellen liegen im Schema `bidrix`.
 * Migrationen werden mit drizzle-kit erzeugt (apps/server/drizzle) und vom Owner ausgeführt.
 */
export const bidrix = pgSchema('bidrix');

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const created = () => ts('created_at').notNull().defaultNow();
const id = () => uuid('id').primaryKey().defaultRandom();
/** SQL-Literal-Liste aus festen Konstanten (keine Benutzereingaben), z. B. `'a', 'b'`. */
const literals = (values: readonly string[]) =>
  sql.raw(values.map((v) => `'${v.replaceAll("'", "''")}'`).join(', '));

export const users = bidrix.table(
  'users',
  {
    id: id(),
    username: varchar('username', { length: 40 }).notNull(),
    usernameLower: varchar('username_lower', { length: 40 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull(),
    disabled: boolean('disabled').notNull().default(false),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    createdAt: created(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_username_lower_key').on(t.usernameLower),
    check('users_role_check', sql`${t.role} in ('admin', 'moderator')`),
    check('users_username_lower_check', sql`${t.usernameLower} = lower(${t.username})`),
  ],
);

export const sessions = bidrix.table(
  'sessions',
  {
    tokenHash: bytea('token_hash').primaryKey(),
    id: uuid('id').notNull().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    csrf: text('csrf').notNull(),
    userAgent: varchar('user_agent', { length: 200 }),
    createdAt: created(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [
    uniqueIndex('sessions_id_key').on(t.id),
    index('sessions_user_idx').on(t.userId),
    index('sessions_expires_idx').on(t.expiresAt),
  ],
);

export const setupTokens = bidrix.table('setup_tokens', {
  tokenHash: bytea('token_hash').primaryKey(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: created(),
});

export const apiTokens = bidrix.table(
  'api_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 80 }).notNull(),
    tokenHash: bytea('token_hash').notNull(),
    scopes: text('scopes').array().notNull(),
    expiresAt: ts('expires_at'),
    lastUsedAt: ts('last_used_at'),
    revokedAt: ts('revoked_at'),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex('api_tokens_hash_key').on(t.tokenHash),
    index('api_tokens_user_idx').on(t.userId),
    check(
      'api_tokens_scopes_check',
      sql`${t.scopes} <@ array['question-sets:read', 'question-sets:write']::text[]`,
    ),
  ],
);

export const questionSets = bidrix.table(
  'question_sets',
  {
    id: id(),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 120 }).notNull(),
    description: varchar('description', { length: 2000 }).notNull().default(''),
    category: varchar('category', { length: 80 }).notNull(),
    difficulty: text('difficulty').notNull().default('medium'),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    language: text('language').notNull().default('de'),
    visibility: text('visibility').notNull().default('private'),
    status: text('status').notNull().default('draft'),
    seedKey: varchar('seed_key', { length: 80 }),
    /** SHA-256 des Inhalts, den der Seed-Import zuletzt geschrieben hat; weicht der Inhalt ab, wurde es bearbeitet. */
    seedHash: varchar('seed_hash', { length: 64 }),
    createdAt: created(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('question_sets_owner_idx').on(t.ownerId),
    uniqueIndex('question_sets_seed_key').on(t.seedKey),
    check('question_sets_difficulty_check', sql`${t.difficulty} in ('easy', 'medium', 'hard')`),
    check('question_sets_language_check', sql`${t.language} in ('de', 'en')`),
    check('question_sets_visibility_check', sql`${t.visibility} in ('private', 'instance')`),
    check('question_sets_status_check', sql`${t.status} in ('draft', 'published', 'archived')`),
  ],
);

/** Gelöschte mitgelieferte Sets: ihr `seed_key` wird beim Start nicht erneut importiert. */
export const seedTombstones = bidrix.table('seed_tombstones', {
  seedKey: varchar('seed_key', { length: 80 }).primaryKey(),
  deletedAt: ts('deleted_at').notNull().defaultNow(),
});

export const questions = bidrix.table(
  'questions',
  {
    id: id(),
    setId: uuid('set_id')
      .notNull()
      .references(() => questionSets.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    prompt: varchar('prompt', { length: 500 }).notNull(),
    category: varchar('category', { length: 80 }).notNull(),
    description: varchar('description', { length: 1000 }),
    hints: text('hints')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    source: varchar('source', { length: 500 }),
    asOf: date('as_of', { mode: 'string' }),
    thinkingSeconds: integer('thinking_seconds'),
    answerSeconds: integer('answer_seconds'),
    inheritThinking: boolean('inherit_thinking').notNull().default(true),
    inheritAnswer: boolean('inherit_answer').notNull().default(true),
    ordered: boolean('ordered').notNull().default(false),
    mediaRef: varchar('media_ref', { length: 500 }),
  },
  (t) => [
    uniqueIndex('questions_set_position_key').on(t.setId, t.position),
    check(
      'questions_thinking_check',
      sql`${t.thinkingSeconds} is null or ${t.thinkingSeconds} between 10 and 600`,
    ),
    check('questions_answer_check', sql`${t.answerSeconds} is null or ${t.answerSeconds} between 5 and 300`),
  ],
);

export const answers = bidrix.table(
  'answers',
  {
    id: id(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    text: varchar('text', { length: 200 }).notNull(),
    points: integer('points'),
    rank: integer('rank'),
  },
  (t) => [
    uniqueIndex('answers_question_position_key').on(t.questionId, t.position),
    check('answers_points_check', sql`${t.points} is null or ${t.points} between 1 and 100`),
    check('answers_rank_check', sql`${t.rank} is null or ${t.rank} between 1 and 500`),
  ],
);

export const answerAliases = bidrix.table(
  'answer_aliases',
  {
    id: id(),
    answerId: uuid('answer_id')
      .notNull()
      .references(() => answers.id, { onDelete: 'cascade' }),
    alias: varchar('alias', { length: 200 }).notNull(),
  },
  (t) => [uniqueIndex('answer_aliases_answer_alias_key').on(t.answerId, sql`lower(${t.alias})`)],
);

export const questionSetVersions = bidrix.table(
  'question_set_versions',
  {
    id: id(),
    setId: uuid('set_id')
      .notNull()
      .references(() => questionSets.id, { onDelete: 'cascade' }),
    versionNo: integer('version_no').notNull(),
    snapshot: jsonb('snapshot').notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex('question_set_versions_set_version_key').on(t.setId, t.versionNo)],
);

export const rooms = bidrix.table(
  'rooms',
  {
    id: id(),
    code: varchar('code', { length: 12 }).notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    hostUserId: uuid('host_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    questionSetId: uuid('question_set_id').references(() => questionSets.id, { onDelete: 'set null' }),
    config: jsonb('config').notNull(),
    pinHash: text('pin_hash'),
    spectatorsEnabled: boolean('spectators_enabled').notNull().default(false),
    locked: boolean('locked').notNull().default(false),
    status: text('status').notNull().default('open'),
    spectatorToken: varchar('spectator_token', { length: 64 }).notNull(),
    displayToken: varchar('display_token', { length: 64 }).notNull(),
    createdAt: created(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    closedAt: ts('closed_at'),
  },
  (t) => [
    uniqueIndex('rooms_active_code_key')
      .on(t.code)
      .where(sql`${t.status} <> 'closed'`),
    uniqueIndex('rooms_spectator_token_key').on(t.spectatorToken),
    uniqueIndex('rooms_display_token_key').on(t.displayToken),
    index('rooms_host_idx').on(t.hostUserId),
    check('rooms_status_check', sql`${t.status} in ('open', 'playing', 'finished', 'closed')`),
  ],
);

/** Teams leben am Raum, damit die Lobby sie vor Spielstart verwaltet. */
export const roomTeams = bidrix.table(
  'room_teams',
  {
    id: id(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 40 }).notNull(),
    color: text('color').notNull(),
    position: integer('position').notNull(),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex('room_teams_name_key').on(t.roomId, sql`lower(${t.name})`),
    uniqueIndex('room_teams_position_key').on(t.roomId, t.position),
    check('room_teams_color_check', sql`${t.color} in (${literals(TEAM_COLORS)})`),
  ],
);

export const roomParticipants = bidrix.table(
  'room_participants',
  {
    id: id(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id').references(() => roomTeams.id, { onDelete: 'set null' }),
    /** `device`: Spieler mit eigenem Gerät und Token; `host_managed`: Gastspieler ohne Token, nur über die Regie. */
    kind: text('kind').notNull().default('device'),
    displayName: varchar('display_name', { length: 32 }).notNull(),
    avatarSeed: varchar('avatar_seed', { length: 64 }).notNull(),
    tokenHash: bytea('token_hash'),
    joinedAt: ts('joined_at').notNull().defaultNow(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    kickedAt: ts('kicked_at'),
  },
  (t) => [
    uniqueIndex('room_participants_token_key').on(t.tokenHash),
    uniqueIndex('room_participants_name_key')
      .on(t.roomId, sql`lower(${t.displayName})`)
      .where(sql`${t.kickedAt} is null`),
    index('room_participants_room_idx').on(t.roomId),
    index('room_participants_team_idx').on(t.teamId),
    check('room_participants_kind_check', sql`${t.kind} in ('device', 'host_managed')`),
    check('room_participants_token_check', sql`(${t.kind} = 'host_managed') = (${t.tokenHash} is null)`),
  ],
);

export const gameSessions = bidrix.table(
  'game_sessions',
  {
    id: id(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    questionSetVersionId: uuid('question_set_version_id').references(() => questionSetVersions.id, {
      onDelete: 'set null',
    }),
    state: jsonb('state').notNull(),
    version: integer('version').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: created(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    uniqueIndex('game_sessions_active_room_key')
      .on(t.roomId)
      .where(sql`${t.status} = 'active'`),
    index('game_sessions_status_idx').on(t.status),
    check('game_sessions_version_check', sql`${t.version} >= 0`),
    check('game_sessions_status_check', sql`${t.status} in ('active', 'finished', 'aborted')`),
  ],
);

export const gameEvents = bidrix.table(
  'game_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    gameId: uuid('game_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    actionId: uuid('action_id').notNull(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id'),
    commandType: varchar('command_type', { length: 40 }).notNull(),
    payload: jsonb('payload').notNull(),
    result: jsonb('result').notNull(),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex('game_events_action_key').on(t.gameId, t.actionId),
    index('game_events_created_idx').on(t.createdAt),
    check('game_events_actor_check', sql`${t.actorType} in ('host', 'player', 'system')`),
  ],
);

/*
 * `side_id` (score_transactions, answer_attempts, bids) hat bewusst keinen Fremdschlüssel: Eine Seite ist im
 * Teammodus ein Team (`room_teams.id`), im Einzelmodus ein Spieler (`room_participants.id`).
 */
export const scoreTransactions = bidrix.table(
  'score_transactions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    gameId: uuid('game_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    sideId: uuid('side_id').notNull(),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    roundIndex: integer('round_index'),
    attemptId: varchar('attempt_id', { length: 64 }),
    eventId: bigint('event_id', { mode: 'number' }).references(() => gameEvents.id, { onDelete: 'set null' }),
    createdAt: created(),
  },
  (t) => [
    index('score_transactions_game_side_idx').on(t.gameId, t.sideId),
    check('score_transactions_delta_check', sql`${t.delta} <> 0`),
    check(
      'score_transactions_reason_check',
      sql`${t.reason} in ('bid_success', 'bid_failure', 'adjust', 'undo', 'round_repeat')`,
    ),
  ],
);

export const answerAttempts = bidrix.table(
  'answer_attempts',
  {
    id: varchar('id', { length: 64 }).primaryKey(),
    gameId: uuid('game_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    sideId: uuid('side_id').notNull(),
    /** Einreichender Spieler; `null` bei Einträgen der Regie. */
    playerId: uuid('player_id'),
    roundIndex: integer('round_index').notNull(),
    text: varchar('text', { length: 200 }).notNull(),
    source: text('source').notNull(),
    verdict: text('verdict').notNull(),
    answerId: varchar('answer_id', { length: 64 }),
    points: integer('points').notNull().default(0),
    at: ts('at').notNull(),
  },
  (t) => [
    index('answer_attempts_game_idx').on(t.gameId, t.roundIndex),
    check('answer_attempts_source_check', sql`${t.source} in ('player', 'host')`),
    check('answer_attempts_verdict_check', sql`${t.verdict} in ('pending', 'correct', 'wrong', 'duplicate')`),
  ],
);

/** Gebotshistorie für Spielhistorie und Auswertung; `amount` NULL = Pass. */
export const bids = bidrix.table(
  'bids',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    gameId: uuid('game_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    roundIndex: integer('round_index').notNull(),
    sideId: uuid('side_id').notNull(),
    amount: integer('amount'),
    source: text('source').notNull(),
    playerId: uuid('player_id'),
    createdAt: created(),
  },
  (t) => [
    index('bids_game_round_idx').on(t.gameId, t.roundIndex),
    check('bids_amount_check', sql`${t.amount} is null or ${t.amount} between 1 and 1000`),
    check('bids_source_check', sql`${t.source} in ('player', 'host')`),
  ],
);

/** Gemeinsame Antwortliste eines Teams; nur für Mitglieder des Teams lesbar. */
export const teamNotes = bidrix.table(
  'team_notes',
  {
    teamId: uuid('team_id')
      .notNull()
      .references(() => roomTeams.id, { onDelete: 'cascade' }),
    gameId: uuid('game_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    items: jsonb('items')
      .notNull()
      .default(sql`'[]'::jsonb`),
    version: integer('version').notNull().default(0),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.gameId] }),
    index('team_notes_game_idx').on(t.gameId),
    check(
      'team_notes_items_check',
      sql`case when jsonb_typeof(${t.items}) = 'array' then jsonb_array_length(${t.items}) <= ${sql.raw(String(MAX_TEAM_NOTE_ITEMS))} else false end`,
    ),
    check('team_notes_version_check', sql`${t.version} >= 0`),
  ],
);

export const privateNotes = bidrix.table(
  'private_notes',
  {
    participantId: uuid('participant_id')
      .notNull()
      .references(() => roomParticipants.id, { onDelete: 'cascade' }),
    gameId: uuid('game_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    items: jsonb('items')
      .notNull()
      .default(sql`'[]'::jsonb`),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.participantId, t.gameId] }),
    index('private_notes_game_idx').on(t.gameId),
    check(
      'private_notes_items_check',
      sql`jsonb_typeof(${t.items}) = 'array' and jsonb_array_length(${t.items}) <= 200`,
    ),
  ],
);

export const gameHistory = bidrix.table(
  'game_history',
  {
    id: id(),
    gameId: uuid('game_id'),
    roomName: varchar('room_name', { length: 80 }).notNull(),
    questionSetTitle: varchar('question_set_title', { length: 120 }).notNull(),
    hostUserId: uuid('host_user_id').references(() => users.id, { onDelete: 'set null' }),
    playedAt: ts('played_at').notNull().defaultNow(),
    mode: text('mode').notNull(),
    rounds: integer('rounds').notNull(),
    /** Rangliste (`computeResults`). */
    results: jsonb('results').notNull(),
    /** `{teamMode, sides:[{name,color,score,members}], rounds:[{prompt,bid,bidderName,result,awards}]}`. */
    payload: jsonb('payload')
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (t) => [index('game_history_host_idx').on(t.hostUserId), index('game_history_played_idx').on(t.playedAt)],
);

export const instanceSettings = bidrix.table(
  'instance_settings',
  {
    id: integer('id').primaryKey(),
    settings: jsonb('settings')
      .notNull()
      .default(sql`'{}'::jsonb`),
    lastHeartbeatAt: ts('last_heartbeat_at'),
  },
  (t) => [check('instance_settings_singleton_check', sql`${t.id} = 1`)],
);

export const auditLog = bidrix.table(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 80 }).notNull(),
    target: varchar('target', { length: 200 }),
    createdAt: created(),
  },
  (t) => [index('audit_log_created_idx').on(t.createdAt)],
);
