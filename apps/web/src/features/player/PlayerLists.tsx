import type { PlayerView } from '@bidrix/game-engine';
import { MAX_PRIVATE_NOTE_ITEMS } from '@bidrix/shared';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NOTE_MAX_CHARS } from '../../lib/notes.ts';
import { Tabs } from '../../ui/index.ts';
import { NotesList, type ListApi, type SubmitFromList } from './NotesList.tsx';
import { TeamNotes } from './TeamNotes.tsx';

/** Welche Listen der Spieler sieht: Einstellung `listMode`, Teamliste nur im Teammodus mit Team. */
export function listsOf(view: PlayerView): { private: boolean; team: boolean } {
  const team =
    view.config.teamMode === 'teams' && view.config.listMode !== 'private_only' && view.me.sideId !== null;
  return { private: view.config.listMode !== 'team_only' || !team, team };
}

interface ListsProps {
  view: PlayerView;
  notes: ListApi;
  team: ListApi;
  submit: SubmitFromList | null;
}

/** „Meine Liste“ / „Teamliste“ als Tabs; gibt es nur eine Liste, steht sie mit Überschrift allein. */
export function PlayerLists({ view, notes, team, submit }: ListsProps) {
  const { t } = useTranslation();
  const show = listsOf(view);
  const [tab, setTab] = useState<'private' | 'team'>('private');
  const names = useMemo(() => new Map(view.players.map((p) => [p.id, p.name])), [view.players]);
  const privateLabel = t('player.lists.private');
  const teamLabel = t('player.lists.team');

  const privateList = (
    <NotesList
      notes={notes}
      kind="private"
      label={privateLabel}
      maxChars={NOTE_MAX_CHARS}
      maxItems={MAX_PRIVATE_NOTE_ITEMS}
      submit={submit}
    />
  );
  const teamList = (
    <TeamNotes api={team} label={teamLabel} submit={submit} names={names} meId={view.me.playerId} />
  );

  if (show.private && show.team) {
    return (
      <div className="grid">
        <Tabs
          size="lg"
          keepMounted
          label={t('player.lists.label')}
          value={tab}
          onValueChange={(v) => {
            setTab(v === 'team' ? 'team' : 'private');
          }}
          items={[
            {
              value: 'private',
              label: <TabLabel text={privateLabel} count={notes.items.length} />,
              content: privateList,
            },
            {
              value: 'team',
              label: <TabLabel text={teamLabel} count={team.items.length} />,
              content: teamList,
            },
          ]}
        />
      </div>
    );
  }
  return (
    <section aria-labelledby="player-list-title" className="grid gap-3">
      <h2 id="player-list-title" className="font-display text-lg font-bold">
        {show.team ? teamLabel : privateLabel}
      </h2>
      {show.team ? teamList : privateList}
    </section>
  );
}

function TabLabel({ text, count }: { text: string; count: number }): ReactNode {
  return (
    <>
      {text}
      <span className="lx-num min-w-6 rounded-full bg-surface-2 px-1.5 text-xs font-semibold text-muted">
        {count}
      </span>
    </>
  );
}
