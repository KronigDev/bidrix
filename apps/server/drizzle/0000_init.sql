CREATE SCHEMA "bidrix";
--> statement-breakpoint
CREATE TABLE "bidrix"."answer_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"answer_id" uuid NOT NULL,
	"alias" varchar(200) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bidrix"."answer_attempts" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"game_id" uuid NOT NULL,
	"side_id" uuid NOT NULL,
	"player_id" uuid,
	"round_index" integer NOT NULL,
	"text" varchar(200) NOT NULL,
	"source" text NOT NULL,
	"verdict" text NOT NULL,
	"answer_id" varchar(64),
	"points" integer DEFAULT 0 NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "answer_attempts_source_check" CHECK ("bidrix"."answer_attempts"."source" in ('player', 'host')),
	CONSTRAINT "answer_attempts_verdict_check" CHECK ("bidrix"."answer_attempts"."verdict" in ('pending', 'correct', 'wrong', 'duplicate'))
);
--> statement-breakpoint
CREATE TABLE "bidrix"."answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"text" varchar(200) NOT NULL,
	"points" integer,
	"rank" integer,
	CONSTRAINT "answers_points_check" CHECK ("bidrix"."answers"."points" is null or "bidrix"."answers"."points" between 1 and 100),
	CONSTRAINT "answers_rank_check" CHECK ("bidrix"."answers"."rank" is null or "bidrix"."answers"."rank" between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "bidrix"."api_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"scopes" text[] NOT NULL,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_tokens_scopes_check" CHECK ("bidrix"."api_tokens"."scopes" <@ array['question-sets:read', 'question-sets:write']::text[])
);
--> statement-breakpoint
CREATE TABLE "bidrix"."audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"actor_user_id" uuid,
	"action" varchar(80) NOT NULL,
	"target" varchar(200),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bidrix"."bids" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"game_id" uuid NOT NULL,
	"round_index" integer NOT NULL,
	"side_id" uuid NOT NULL,
	"amount" integer,
	"source" text NOT NULL,
	"player_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bids_amount_check" CHECK ("bidrix"."bids"."amount" is null or "bidrix"."bids"."amount" between 1 and 1000),
	CONSTRAINT "bids_source_check" CHECK ("bidrix"."bids"."source" in ('player', 'host'))
);
--> statement-breakpoint
CREATE TABLE "bidrix"."game_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"game_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"action_id" uuid NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"command_type" varchar(40) NOT NULL,
	"payload" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_events_actor_check" CHECK ("bidrix"."game_events"."actor_type" in ('host', 'player', 'system'))
);
--> statement-breakpoint
CREATE TABLE "bidrix"."game_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" uuid,
	"room_name" varchar(80) NOT NULL,
	"question_set_title" varchar(120) NOT NULL,
	"host_user_id" uuid,
	"played_at" timestamp with time zone DEFAULT now() NOT NULL,
	"mode" text NOT NULL,
	"rounds" integer NOT NULL,
	"results" jsonb NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bidrix"."game_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"question_set_version_id" uuid,
	"state" jsonb NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "game_sessions_version_check" CHECK ("bidrix"."game_sessions"."version" >= 0),
	CONSTRAINT "game_sessions_status_check" CHECK ("bidrix"."game_sessions"."status" in ('active', 'finished', 'aborted'))
);
--> statement-breakpoint
CREATE TABLE "bidrix"."instance_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_heartbeat_at" timestamp with time zone,
	CONSTRAINT "instance_settings_singleton_check" CHECK ("bidrix"."instance_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "bidrix"."private_notes" (
	"participant_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "private_notes_participant_id_game_id_pk" PRIMARY KEY("participant_id","game_id"),
	CONSTRAINT "private_notes_items_check" CHECK (jsonb_typeof("bidrix"."private_notes"."items") = 'array' and jsonb_array_length("bidrix"."private_notes"."items") <= 200)
);
--> statement-breakpoint
CREATE TABLE "bidrix"."question_set_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"set_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bidrix"."question_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid,
	"title" varchar(120) NOT NULL,
	"description" varchar(2000) DEFAULT '' NOT NULL,
	"category" varchar(80) NOT NULL,
	"difficulty" text DEFAULT 'medium' NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"language" text DEFAULT 'de' NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"seed_key" varchar(80),
	"seed_hash" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_sets_difficulty_check" CHECK ("bidrix"."question_sets"."difficulty" in ('easy', 'medium', 'hard')),
	CONSTRAINT "question_sets_language_check" CHECK ("bidrix"."question_sets"."language" in ('de', 'en')),
	CONSTRAINT "question_sets_visibility_check" CHECK ("bidrix"."question_sets"."visibility" in ('private', 'instance')),
	CONSTRAINT "question_sets_status_check" CHECK ("bidrix"."question_sets"."status" in ('draft', 'published', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "bidrix"."questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"set_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"prompt" varchar(500) NOT NULL,
	"category" varchar(80) NOT NULL,
	"description" varchar(1000),
	"hints" text[] DEFAULT '{}'::text[] NOT NULL,
	"source" varchar(500),
	"as_of" date,
	"thinking_seconds" integer,
	"answer_seconds" integer,
	"inherit_thinking" boolean DEFAULT true NOT NULL,
	"inherit_answer" boolean DEFAULT true NOT NULL,
	"ordered" boolean DEFAULT false NOT NULL,
	"media_ref" varchar(500),
	CONSTRAINT "questions_thinking_check" CHECK ("bidrix"."questions"."thinking_seconds" is null or "bidrix"."questions"."thinking_seconds" between 10 and 600),
	CONSTRAINT "questions_answer_check" CHECK ("bidrix"."questions"."answer_seconds" is null or "bidrix"."questions"."answer_seconds" between 5 and 300)
);
--> statement-breakpoint
CREATE TABLE "bidrix"."room_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"team_id" uuid,
	"kind" text DEFAULT 'device' NOT NULL,
	"display_name" varchar(32) NOT NULL,
	"avatar_seed" varchar(64) NOT NULL,
	"token_hash" "bytea",
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kicked_at" timestamp with time zone,
	CONSTRAINT "room_participants_kind_check" CHECK ("bidrix"."room_participants"."kind" in ('device', 'host_managed')),
	CONSTRAINT "room_participants_token_check" CHECK (("bidrix"."room_participants"."kind" = 'host_managed') = ("bidrix"."room_participants"."token_hash" is null))
);
--> statement-breakpoint
CREATE TABLE "bidrix"."room_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"name" varchar(40) NOT NULL,
	"color" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_teams_color_check" CHECK ("bidrix"."room_teams"."color" in ('coral', 'azure', 'lime', 'violet', 'amber', 'teal', 'rose', 'slate'))
);
--> statement-breakpoint
CREATE TABLE "bidrix"."rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(12) NOT NULL,
	"name" varchar(80) NOT NULL,
	"host_user_id" uuid NOT NULL,
	"question_set_id" uuid,
	"config" jsonb NOT NULL,
	"pin_hash" text,
	"spectators_enabled" boolean DEFAULT false NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"spectator_token" varchar(64) NOT NULL,
	"display_token" varchar(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "rooms_status_check" CHECK ("bidrix"."rooms"."status" in ('open', 'playing', 'finished', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "bidrix"."score_transactions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"game_id" uuid NOT NULL,
	"side_id" uuid NOT NULL,
	"delta" integer NOT NULL,
	"reason" text NOT NULL,
	"round_index" integer,
	"attempt_id" varchar(64),
	"event_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "score_transactions_delta_check" CHECK ("bidrix"."score_transactions"."delta" <> 0),
	CONSTRAINT "score_transactions_reason_check" CHECK ("bidrix"."score_transactions"."reason" in ('bid_success', 'bid_failure', 'adjust', 'undo', 'round_repeat'))
);
--> statement-breakpoint
CREATE TABLE "bidrix"."seed_tombstones" (
	"seed_key" varchar(80) PRIMARY KEY NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bidrix"."sessions" (
	"token_hash" "bytea" PRIMARY KEY NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"csrf" text NOT NULL,
	"user_agent" varchar(200),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bidrix"."setup_tokens" (
	"token_hash" "bytea" PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bidrix"."team_notes" (
	"team_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_notes_team_id_game_id_pk" PRIMARY KEY("team_id","game_id"),
	CONSTRAINT "team_notes_items_check" CHECK (case when jsonb_typeof("bidrix"."team_notes"."items") = 'array' then jsonb_array_length("bidrix"."team_notes"."items") <= 300 else false end),
	CONSTRAINT "team_notes_version_check" CHECK ("bidrix"."team_notes"."version" >= 0)
);
--> statement-breakpoint
CREATE TABLE "bidrix"."users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" varchar(40) NOT NULL,
	"username_lower" varchar(40) NOT NULL,
	"password_hash" text NOT NULL,
	"role" text NOT NULL,
	"disabled" boolean DEFAULT false NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_role_check" CHECK ("bidrix"."users"."role" in ('admin', 'moderator')),
	CONSTRAINT "users_username_lower_check" CHECK ("bidrix"."users"."username_lower" = lower("bidrix"."users"."username"))
);
--> statement-breakpoint
ALTER TABLE "bidrix"."answer_aliases" ADD CONSTRAINT "answer_aliases_answer_id_answers_id_fk" FOREIGN KEY ("answer_id") REFERENCES "bidrix"."answers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."answer_attempts" ADD CONSTRAINT "answer_attempts_game_id_game_sessions_id_fk" FOREIGN KEY ("game_id") REFERENCES "bidrix"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."answers" ADD CONSTRAINT "answers_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "bidrix"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."api_tokens" ADD CONSTRAINT "api_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "bidrix"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."audit_log" ADD CONSTRAINT "audit_log_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "bidrix"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."bids" ADD CONSTRAINT "bids_game_id_game_sessions_id_fk" FOREIGN KEY ("game_id") REFERENCES "bidrix"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."game_events" ADD CONSTRAINT "game_events_game_id_game_sessions_id_fk" FOREIGN KEY ("game_id") REFERENCES "bidrix"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."game_history" ADD CONSTRAINT "game_history_host_user_id_users_id_fk" FOREIGN KEY ("host_user_id") REFERENCES "bidrix"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."game_sessions" ADD CONSTRAINT "game_sessions_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "bidrix"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."game_sessions" ADD CONSTRAINT "game_sessions_question_set_version_id_question_set_versions_id_fk" FOREIGN KEY ("question_set_version_id") REFERENCES "bidrix"."question_set_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."private_notes" ADD CONSTRAINT "private_notes_participant_id_room_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "bidrix"."room_participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."private_notes" ADD CONSTRAINT "private_notes_game_id_game_sessions_id_fk" FOREIGN KEY ("game_id") REFERENCES "bidrix"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."question_set_versions" ADD CONSTRAINT "question_set_versions_set_id_question_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "bidrix"."question_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."question_sets" ADD CONSTRAINT "question_sets_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "bidrix"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."questions" ADD CONSTRAINT "questions_set_id_question_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "bidrix"."question_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."room_participants" ADD CONSTRAINT "room_participants_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "bidrix"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."room_participants" ADD CONSTRAINT "room_participants_team_id_room_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "bidrix"."room_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."room_teams" ADD CONSTRAINT "room_teams_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "bidrix"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."rooms" ADD CONSTRAINT "rooms_host_user_id_users_id_fk" FOREIGN KEY ("host_user_id") REFERENCES "bidrix"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."rooms" ADD CONSTRAINT "rooms_question_set_id_question_sets_id_fk" FOREIGN KEY ("question_set_id") REFERENCES "bidrix"."question_sets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."score_transactions" ADD CONSTRAINT "score_transactions_game_id_game_sessions_id_fk" FOREIGN KEY ("game_id") REFERENCES "bidrix"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."score_transactions" ADD CONSTRAINT "score_transactions_event_id_game_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "bidrix"."game_events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "bidrix"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."team_notes" ADD CONSTRAINT "team_notes_team_id_room_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "bidrix"."room_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bidrix"."team_notes" ADD CONSTRAINT "team_notes_game_id_game_sessions_id_fk" FOREIGN KEY ("game_id") REFERENCES "bidrix"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "answer_aliases_answer_alias_key" ON "bidrix"."answer_aliases" USING btree ("answer_id",lower("alias"));--> statement-breakpoint
CREATE INDEX "answer_attempts_game_idx" ON "bidrix"."answer_attempts" USING btree ("game_id","round_index");--> statement-breakpoint
CREATE UNIQUE INDEX "answers_question_position_key" ON "bidrix"."answers" USING btree ("question_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "api_tokens_hash_key" ON "bidrix"."api_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "api_tokens_user_idx" ON "bidrix"."api_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "audit_log_created_idx" ON "bidrix"."audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "bids_game_round_idx" ON "bidrix"."bids" USING btree ("game_id","round_index");--> statement-breakpoint
CREATE UNIQUE INDEX "game_events_action_key" ON "bidrix"."game_events" USING btree ("game_id","action_id");--> statement-breakpoint
CREATE INDEX "game_events_created_idx" ON "bidrix"."game_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "game_history_host_idx" ON "bidrix"."game_history" USING btree ("host_user_id");--> statement-breakpoint
CREATE INDEX "game_history_played_idx" ON "bidrix"."game_history" USING btree ("played_at");--> statement-breakpoint
CREATE UNIQUE INDEX "game_sessions_active_room_key" ON "bidrix"."game_sessions" USING btree ("room_id") WHERE "bidrix"."game_sessions"."status" = 'active';--> statement-breakpoint
CREATE INDEX "game_sessions_status_idx" ON "bidrix"."game_sessions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "private_notes_game_idx" ON "bidrix"."private_notes" USING btree ("game_id");--> statement-breakpoint
CREATE UNIQUE INDEX "question_set_versions_set_version_key" ON "bidrix"."question_set_versions" USING btree ("set_id","version_no");--> statement-breakpoint
CREATE INDEX "question_sets_owner_idx" ON "bidrix"."question_sets" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "question_sets_seed_key" ON "bidrix"."question_sets" USING btree ("seed_key");--> statement-breakpoint
CREATE UNIQUE INDEX "questions_set_position_key" ON "bidrix"."questions" USING btree ("set_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "room_participants_token_key" ON "bidrix"."room_participants" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "room_participants_name_key" ON "bidrix"."room_participants" USING btree ("room_id",lower("display_name")) WHERE "bidrix"."room_participants"."kicked_at" is null;--> statement-breakpoint
CREATE INDEX "room_participants_room_idx" ON "bidrix"."room_participants" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "room_participants_team_idx" ON "bidrix"."room_participants" USING btree ("team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "room_teams_name_key" ON "bidrix"."room_teams" USING btree ("room_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "room_teams_position_key" ON "bidrix"."room_teams" USING btree ("room_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_active_code_key" ON "bidrix"."rooms" USING btree ("code") WHERE "bidrix"."rooms"."status" <> 'closed';--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_spectator_token_key" ON "bidrix"."rooms" USING btree ("spectator_token");--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_display_token_key" ON "bidrix"."rooms" USING btree ("display_token");--> statement-breakpoint
CREATE INDEX "rooms_host_idx" ON "bidrix"."rooms" USING btree ("host_user_id");--> statement-breakpoint
CREATE INDEX "score_transactions_game_side_idx" ON "bidrix"."score_transactions" USING btree ("game_id","side_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_id_key" ON "bidrix"."sessions" USING btree ("id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "bidrix"."sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "bidrix"."sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "team_notes_game_idx" ON "bidrix"."team_notes" USING btree ("game_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_lower_key" ON "bidrix"."users" USING btree ("username_lower");