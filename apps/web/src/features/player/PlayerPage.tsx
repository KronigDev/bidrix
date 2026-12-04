import type { Phase, PlayerView } from '@bidrix/game-engine';
import { useQuery } from '@tanstack/react-query';
import { Check, Pause } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { clearNotes, notesScope, useNotes, type NoteItem } from '../../lib/notes.ts';
import { useSocketFactory } from '../../lib/socket-context.tsx';
import { useGameSocket, type Command } from '../../lib/socket.ts';
import { Button, ConfirmDialog, Skeleton, Spinner, toast } from '../../ui/index.ts';
import { ConnectionBar, ConnectionEnd } from '../system/Reconnect.tsx';
import { AnswerBar, EMPTY_DRAFT, type AnswerDraft } from './AnswerBar.tsx';
import { Board, QuestionBlock } from './Board.tsx';
import { NotesList } from './NotesList.tsx';
import { PlayerLobby } from './PlayerLobby.tsx';
import { AttemptLine, effectivePhase, PlayerHeader, TURN_PHASES, TurnBanner } from './PlayerStatus.tsx';
import { Results } from './Results.tsx';
import { Standings } from './Standings.tsx';

interface PlayMe {
  participant: { id: string; name: string; avatarSeed: string };
  roomId: string;
  roomName: string;
}

/** Phasen, in denen Frage, Tafel und die eigene Liste zu sehen sind. */
const ROUND_PHASES: readonly Phase[] = [
  'round_intro',
  'thinking',
  'thinking_done',
  'player_select',
  'answering',
  'answer_submitted',
  'answer_review',
  'round_resolution',
];
const TERMINAL = ['closed', 'kicked', 'replaced', 'denied'];

function Screen({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh flex-col bg-bg text-ink">{children}</div>;
}

/** `/play/:roomId` – Spieleransicht, mobil zuerst. Ohne Teilnehmer-Sitzung geht es zum Beitreten. */
export function PlayerPage() {
  const { t } = useTranslation();
  const { roomId = '' } = useParams();
  const me = useQuery({
    queryKey: ['play', roomId, 'me'],
    queryFn: () => api.get<PlayMe>(`/api/play/${roomId}/me`),
    retry: false,
  });
  if (me.error instanceof ApiError && (me.error.status === 401 || me.error.status === 404)) {
    return <Navigate to="/join" replace />;
  }
  if (me.isPending) {
    return (
      <Screen>
        <p role="status" className="m-auto flex items-center gap-2 text-muted">
          <Spinner /> {t('player.loading')}
        </p>
      </Screen>
    );
  }
  if (me.isError) {
    return (
      <Screen>
        <section role="alert" className="m-auto grid max-w-sm gap-4 px-6 text-center">
          <p className="font-semibold">{t('player.loadError')}</p>
          <p className="text-sm text-muted">{errorMessage(t, me.error)}</p>
          <Button variant="primary" onClick={() => void me.refetch()}>
            {t('player.retry')}
          </Button>
        </section>
      </Screen>
    );
  }
  return <PlayerGame roomId={roomId} roomName={me.data.roomName} />;
}

function PlayerGame({ roomId, roomName }: { roomId: string; roomName: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const connect = useSocketFactory();
  const game = useGameSocket<PlayerView>({ kind: 'player', roomId }, { connect });
  const [leaving, setLeaving] = useState(false);
  // Aus dem Raum entfernt oder Raum geschlossen: die private Liste hat hier nichts mehr verloren.
  const gone = game.status === 'kicked' || game.status === 'closed';
  useEffect(() => {
    if (gone) clearNotes(roomId);
  }, [gone, roomId]);

  if (TERMINAL.includes(game.status)) {
    return (
      <Screen>
        <ConnectionEnd status={game.status} />
      </Screen>
    );
  }

  const leave = async () => {
    try {
      await api.post(`/api/play/${roomId}/leave`);
    } catch (e) {
      toast(errorMessage(t, e), 'danger');
      return;
    }
    clearNotes(roomId);
    void navigate('/', { replace: true });
  };

  return (
    <Screen>
      {game.view ? (
        <PlayerHeader
          view={game.view}
          roomName={roomName}
          status={game.status}
          serverOffsetMs={game.serverOffsetMs}
          onLeave={() => {
            setLeaving(true);
          }}
        />
      ) : null}
      <ConnectionBar status={game.status} />
      {game.view ? (
        <GameBody
          roomId={roomId}
          view={game.view}
          send={game.send}
          notesIn={game.notesIn}
          saveNotes={game.saveNotes}
        />
      ) : (
        <div
          role="status"
          aria-label={t('player.waitingForState')}
          className="mx-auto grid w-full max-w-2xl gap-3 p-4"
        >
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-24" />
          <Skeleton className="h-40" />
        </div>
      )}
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={t('player.leave.title')}
        body={t('player.leave.body')}
        confirmLabel={t('player.leave.confirm')}
        cancelLabel={t('player.leave.cancel')}
        tone="danger"
        onConfirm={leave}
      />
    </Screen>
  );
}

interface BodyProps {
  roomId: string;
  view: PlayerView;
  send: (c: Command) => Promise<{ ok: true; version: number } | { ok: false; error: string }>;
  notesIn: NoteItem[] | null;
  saveNotes: Parameters<typeof useNotes>[1]['saveNotes'];
}

type Busy = 'ready' | 'done' | 'submit' | 'pass' | null;

/**
 * Inhalt je Phase. Bleibt über Broadcasts hinweg gemountet; Eingaben (Antwortentwurf, Notizfeld) liegen in
 * stabilen Komponenten und werden durch neue Ansichten nie zurückgesetzt.
 */
function GameBody({ roomId, view, send, notesIn, saveNotes }: BodyProps) {
  const { t } = useTranslation();
  const phase = effectivePhase(view);
  const meId = view.me.playerId;
  const me = view.players.find((p) => p.id === meId);
  const [draft, setDraft] = useState<AnswerDraft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState<Busy>(null);
  const notes = useNotes(roomId, {
    notesIn,
    saveNotes,
    editable: view.me.notesEditable,
    scope: notesScope(view),
  });

  const myTurn = view.activePlayerId === meId && TURN_PHASES.includes(phase);
  useTurnCue(myTurn);

  const run = async (kind: Exclude<Busy, null>, command: Command): Promise<boolean> => {
    setBusy(kind);
    try {
      const ack = await send(command);
      if (!ack.ok) toast(errorMessage(t, { code: ack.error }), 'danger');
      return ack.ok;
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    const ok = await run('submit', {
      type: 'answer.submit',
      text: draft.text.trim(),
      noteItemId: draft.noteItemId,
    });
    if (ok) setDraft(EMPTY_DRAFT);
  };

  const inRound = ROUND_PHASES.includes(phase);
  const results = view.results;

  return (
    <>
      <div aria-live="assertive" className="sr-only">
        {myTurn ? t('player.turn.mine') : ''}
      </div>
      <TurnBanner view={view} />
      <main
        className={
          view.me.canAnswer
            ? 'mx-auto grid w-full max-w-2xl gap-5 px-4 pt-4 pb-[calc(9.5rem+env(safe-area-inset-bottom))]'
            : 'mx-auto grid w-full max-w-2xl gap-5 px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))]'
        }
      >
        {view.phase === 'paused' ? (
          <p
            role="status"
            className="flex items-center gap-2 rounded-sm bg-warning-soft px-3 py-2 text-sm font-medium text-warning"
          >
            <Pause aria-hidden strokeWidth={1.5} className="size-4" />
            {t('player.paused')}
          </p>
        ) : null}

        {phase === 'lobby' ? (
          <PlayerLobby
            view={view}
            busy={busy === 'ready'}
            onReady={(ready) => void run('ready', { type: 'player.ready', ready })}
          />
        ) : null}

        {phase === 'round_prep' ? <p className="py-10 text-center text-muted">{t('player.prep')}</p> : null}

        {phase === 'aborted' ? (
          <p role="status" className="py-10 text-center font-medium">
            {t('player.aborted')}
          </p>
        ) : null}

        {inRound ? (
          <>
            <QuestionBlock view={view} />
            <AttemptLine view={view} />
            {phase === 'round_resolution' ? (
              <p className="text-sm text-muted">{t('player.resolution')}</p>
            ) : null}
            <Board view={view} />
            {phase === 'thinking' && me ? (
              <div className="grid gap-1.5">
                <Button
                  variant={me.thinkingDone ? 'secondary' : 'primary'}
                  size="lg"
                  aria-pressed={me.thinkingDone}
                  busy={busy === 'done'}
                  icon={me.thinkingDone ? <Check strokeWidth={2} /> : undefined}
                  onClick={() =>
                    // Erst ausstehende Notizen sichern: die Moderation kann gleich danach das Überlegen beenden.
                    // Scheitert das Speichern, sagen wir es offen; „Fertig“ geht trotzdem raus, der Hook speichert erneut.
                    void notes.flush().then((saved) => {
                      if (!saved) toast(t('player.notes.saveFailed'), 'danger');
                      return run('done', { type: 'thinking.done', done: !me.thinkingDone });
                    })
                  }
                  className={me.thinkingDone ? 'w-full border-success text-success' : 'w-full'}
                >
                  {t('player.done.button')}
                </Button>
                {me.thinkingDone ? <p className="text-xs text-muted">{t('player.done.hint')}</p> : null}
              </div>
            ) : null}
            <NotesList
              notes={notes}
              canUse={view.me.canAnswer}
              onUse={(item) => {
                setDraft({ text: item.text, noteItemId: item.id });
              }}
            />
          </>
        ) : null}

        {phase === 'standings' && results ? <Standings results={results} meId={meId} /> : null}
        {phase === 'finished' && results ? <Results results={results} meId={meId} /> : null}
      </main>
      {view.me.canAnswer ? (
        <AnswerBar
          draft={draft}
          onDraft={setDraft}
          busy={busy === 'submit' || busy === 'pass' ? busy : null}
          onSubmit={() => void submit()}
          onPass={() => void run('pass', { type: 'answer.pass' })}
        />
      ) : null}
    </>
  );
}

/** Einmaliger Hinweis beim Zugbeginn: Vibration, sofern das Gerät sie anbietet. */
function useTurnCue(myTurn: boolean) {
  const prev = useRef(myTurn);
  useEffect(() => {
    if (myTurn && !prev.current && 'vibrate' in navigator) {
      try {
        navigator.vibrate([60, 40, 60]);
      } catch {
        /* Vibration nicht erlaubt */
      }
    }
    prev.current = myTurn;
  }, [myTurn]);
}
