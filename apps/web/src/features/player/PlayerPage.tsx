import type { Phase, PlayerView } from '@bidrix/game-engine';
import { fold, normalize } from '@bidrix/shared';
import { useQuery } from '@tanstack/react-query';
import { Check, Pause } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { clearNotes, notesScope, useNotes, type NoteItem } from '../../lib/notes.ts';
import { useSocketFactory } from '../../lib/socket-context.tsx';
import { useGameSocket } from '../../lib/socket.ts';
import type { TeamNotesStore } from '../../lib/team-notes.ts';
import { Button, ConfirmDialog, Skeleton, Spinner, toast, Toaster } from '../../ui/index.ts';
import { useCommand } from '../../lib/useCommand.ts';
import { ConnectionBar, ConnectionEnd } from '../system/Reconnect.tsx';
import { BidHistory, BidPad } from './BidPad.tsx';
import type { ListItem, SubmitFromList } from './NotesList.tsx';
import { PlayerLists } from './PlayerLists.tsx';
import { PlayerLobby } from './PlayerLobby.tsx';
import { effectivePhase, form, sideOf, StatusBand } from './PlayerStatus.tsx';
import { ProofPanel } from './ProofPanel.tsx';
import { Results } from './Results.tsx';
import { Outcome, QuestionBlock } from './RoundInfo.tsx';
import { Standings } from './Standings.tsx';
import { useTeamNotesApi } from './TeamNotes.tsx';

interface PlayMe {
  participant: { id: string; name: string; avatarSeed: string };
  roomId: string;
  roomName: string;
}

/** Phasen, in denen Frage und Listen zu sehen sind. */
const ROUND_PHASES: readonly Phase[] = ['round_intro', 'thinking', 'bidding', 'proving', 'round_resolution'];
/** Nach der Überlegungszeit erlaubt der Server bei gesperrter Teamliste noch das Abhaken. */
const TEAM_TOGGLE_PHASES: readonly Phase[] = ['bidding', 'proving', 'round_resolution', 'standings'];
const TERMINAL = ['closed', 'kicked', 'replaced', 'denied'];

function Screen({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      {children}
      {/* Eigene Route ohne App-Rahmen: Fehlermeldungen (abgelehnte Gebote, gesperrte Listen) brauchen hier ihren Toaster. */}
      <Toaster closeLabel={t('common.close')} />
    </div>
  );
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

/** Verbundene Spieleransicht eines Raums (auch von der Dev-Seite dev/player.html genutzt). */
export function PlayerGame({ roomId, roomName }: { roomId: string; roomName: string }) {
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
        <StatusBand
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
          teamNotes={game.teamNotes}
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
  send: Parameters<typeof useCommand>[0];
  notesIn: NoteItem[] | null;
  saveNotes: Parameters<typeof useNotes>[1]['saveNotes'];
  teamNotes: TeamNotesStore;
}

const norm = (s: string) => fold(s.trim());

/**
 * Inhalt je Phase. Bleibt über Broadcasts hinweg gemountet; Eingaben (Gebot, Notizfeld, Begriff) liegen in
 * stabilen Komponenten und werden durch neue Ansichten nie zurückgesetzt. Kommandos sperren je Schlüssel bis zur
 * Bestätigung oder bis zum neuen Zustand (kein doppeltes Gebot durch Doppeltippen).
 */
function GameBody({ roomId, view, send, notesIn, saveNotes, teamNotes }: BodyProps) {
  const { t } = useTranslation();
  const phase = effectivePhase(view);
  const f = form(view);
  const cmd = useCommand(send, view.version);
  const mySide = sideOf(view, view.me.sideId);
  const notes = useNotes(roomId, {
    notesIn,
    saveNotes,
    editable: view.me.notesEditable.private,
    scope: notesScope(view),
  });
  const team = useTeamNotesApi(teamNotes, {
    editable: view.me.notesEditable.team,
    canToggle: view.me.sideId !== null && TEAM_TOGGLE_PHASES.includes(phase),
  });

  useTurnCue(view.me.canBid);

  const pending = view.me.sideId ? (view.pendingProofsBySide[view.me.sideId] ?? []) : [];
  const pendingTexts = new Set(pending.map((a) => norm(a.text)));
  // Für getippte Begriffe dieselbe Gleichheit wie der Server (`normalize`, nicht `fold`): „Mueller“ neben einem
  // offenen „Müller“ ist ein eigener Versuch und wird gesendet.
  const pendingExact = new Set(pending.map((a) => normalize(a.text)));
  const submitProof = (text: string, noteItemId?: string) =>
    cmd.run(
      { type: 'proof.submit', text, ...(noteItemId ? { noteItemId } : {}) },
      noteItemId ? `proof:${noteItemId}` : 'proof:text',
    );
  /**
   * Getippter Begriff. Wartet er schon auf ein Urteil, ist das Ziel erreicht: nichts senden, Feld leeren, ruhiger
   * Hinweis statt Fehler. Kommt die Ablehnung trotzdem vom Server (zweites Gerät im Team war schneller), gilt dasselbe:
   * Feld leeren – der Begriff steht ja in „Wartet auf die Regie“.
   */
  const submitTyped = async (text: string): Promise<boolean> => {
    if (pendingExact.has(normalize(text))) {
      toast(errorMessage(t, { code: 'ALREADY_PENDING' }), 'info');
      return true;
    }
    const ack = await cmd.runAck({ type: 'proof.submit', text }, 'proof:text');
    return ack !== null && (ack.ok || ack.error === 'ALREADY_PENDING');
  };
  const submit: SubmitFromList | null = view.me.canSubmitProof
    ? {
        onSubmit: (item: ListItem) => {
          void submitProof(item.text, item.id);
        },
        isSubmitted: (item: ListItem) => pendingTexts.has(norm(item.text)) || cmd.isBusy(`proof:${item.id}`),
      }
    : null;

  const inRound = ROUND_PHASES.includes(phase);
  const results = view.results;
  const solo = f === 'solo';
  const teams = view.config.teamMode === 'teams';
  // Wählbar nur, wenn die Spieler selbst wählen (sonst lehnt die Engine mit FORBIDDEN ab).
  const chooseTeam =
    teams && view.config.teamSelection === 'players' && (view.phase === 'lobby' || view.me.sideId === null)
      ? (teamId: string) => {
          void cmd.run({ type: 'player.chooseTeam', teamId }, 'team');
        }
      : null;

  return (
    <>
      <div aria-live="assertive" className="sr-only">
        {view.me.canBid ? t(`player.band.turn.mine.${f}`) : ''}
      </div>
      <main className="mx-auto grid w-full max-w-2xl gap-6 px-4 pt-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] md:max-w-5xl">
        {view.phase === 'paused' ? (
          <p
            role="status"
            className="flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2.5 text-sm font-medium text-warning"
          >
            <Pause aria-hidden strokeWidth={1.75} className="size-4" />
            {t('player.paused')}
          </p>
        ) : null}

        {phase === 'lobby' ||
        (teams && phase !== 'finished' && phase !== 'aborted' && view.me.sideId === null) ? (
          <PlayerLobby
            view={view}
            readyBusy={cmd.isBusy('player.ready')}
            onReady={(ready) => void cmd.run({ type: 'player.ready', ready })}
            onChooseTeam={chooseTeam}
            teamBusy={cmd.isBusy('team')}
          />
        ) : null}

        {phase === 'round_prep' ? <p className="py-10 text-center text-muted">{t('player.prep')}</p> : null}

        {phase === 'aborted' ? (
          <p role="status" className="py-10 text-center font-medium">
            {t('player.aborted')}
          </p>
        ) : null}

        {inRound ? (
          <div className="grid gap-6 md:grid-cols-2 md:items-start md:gap-8">
            <div className="grid gap-6">
              <QuestionBlock view={view} />
              {(phase === 'thinking' || phase === 'round_intro') && mySide ? (
                <div className="grid gap-1.5">
                  <Button
                    variant={mySide.thinkingDone ? 'secondary' : 'primary'}
                    size="xl"
                    aria-pressed={mySide.thinkingDone}
                    disabled={phase !== 'thinking'}
                    busy={cmd.isBusy('thinking.done')}
                    icon={mySide.thinkingDone ? <Check strokeWidth={2.25} /> : undefined}
                    onClick={() =>
                      // Erst ausstehende Notizen sichern: die Regie kann gleich danach das Überlegen beenden.
                      void notes.flush().then((saved) => {
                        if (!saved) toast(t('player.notes.saveFailed'), 'danger');
                        return cmd.run({ type: 'thinking.done', done: !mySide.thinkingDone });
                      })
                    }
                    className={mySide.thinkingDone ? 'w-full border-success text-success' : 'w-full'}
                  >
                    {t(`player.done.${f}`)}
                  </Button>
                  {mySide.thinkingDone ? (
                    <p className="text-center text-sm text-muted">{t(`player.done.hint.${f}`)}</p>
                  ) : null}
                </div>
              ) : null}
              {phase === 'bidding' ? (
                <>
                  <BidPad
                    view={view}
                    busy={cmd.isBusy('bid')}
                    onBid={(amount) => void cmd.run({ type: 'bid.place', amount }, 'bid')}
                    onPass={() => void cmd.run({ type: 'bid.pass' }, 'bid')}
                  />
                  <BidHistory view={view} />
                </>
              ) : null}
              {phase === 'proving' ? (
                <ProofPanel view={view} busy={cmd.isBusy('proof:text')} onSubmit={submitTyped} />
              ) : null}
              {phase === 'round_resolution' ? <Outcome view={view} /> : null}
            </div>
            <PlayerLists view={view} notes={notes} team={team} submit={submit} />
          </div>
        ) : null}

        {phase === 'standings' && results ? (
          <Standings results={results} sideId={view.me.sideId} solo={solo} />
        ) : null}
        {phase === 'finished' && results ? (
          <Results results={results} sideId={view.me.sideId} solo={solo} />
        ) : null}
      </main>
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
