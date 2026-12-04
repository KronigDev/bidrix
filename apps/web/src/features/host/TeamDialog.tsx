import type { SideState } from '@bidrix/game-engine';
import { TEAM_COLORS, type TeamColor } from '@bidrix/shared';
import { useMutation } from '@tanstack/react-query';
import { Check, Lock } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '../../lib/errors.ts';
import { Button, cx, Dialog, Field, Input, TeamChip } from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { lobbyApi } from './lobbyApi.ts';

/** Erste Teamfarbe, die noch kein Team trägt (sonst reihum). */
export function nextTeamColor(teams: readonly SideState[]): TeamColor {
  const used = new Set(teams.map((x) => x.color));
  return TEAM_COLORS.find((c) => !used.has(c)) ?? TEAM_COLORS[teams.length % TEAM_COLORS.length] ?? 'coral';
}

/** Farbwahl, beschränkt auf `TEAM_COLORS`; Farben anderer Teams sind gesperrt, damit jedes Team unterscheidbar bleibt. */
function ColorPicker({
  value,
  onChange,
  taken,
}: {
  value: TeamColor;
  onChange: (c: TeamColor) => void;
  taken: ReadonlyMap<TeamColor, string>;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={`${id}-l`} className="grid gap-2">
      <span id={`${id}-l`} className="text-[0.8125rem] font-medium text-ink">
        {t('lobby.teamColor')}
      </span>
      <div className="grid grid-cols-4 gap-2 xs:grid-cols-8">
        {TEAM_COLORS.map((c) => {
          const owner = taken.get(c);
          const label = owner
            ? `${t(`lobby.colors.${c}`)} (${t('lobby.colorTaken', { name: owner })})`
            : t(`lobby.colors.${c}`);
          return (
            <label
              key={c}
              data-team={c}
              title={label}
              className={cx(
                'relative grid aspect-square cursor-pointer place-items-center rounded-sm bg-team text-team-on',
                'transition-[scale] duration-(--lx-dur-fast) ease-out',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
                value === c && 'ring-2 ring-ink ring-offset-2 ring-offset-surface',
                owner ? 'cursor-not-allowed opacity-45' : 'hover:scale-105',
              )}
            >
              <input
                type="radio"
                name={id}
                value={c}
                checked={value === c}
                disabled={owner !== undefined}
                aria-label={label}
                onChange={() => {
                  onChange(c);
                }}
                className="sr-only"
              />
              {value === c ? (
                <Check aria-hidden className="size-4" strokeWidth={2.5} />
              ) : owner ? (
                // Vergeben: Form statt nur Blässe.
                <Lock aria-hidden className="size-3.5" strokeWidth={2} />
              ) : null}
            </label>
          );
        })}
      </div>
    </div>
  );
}

/** Team umbenennen und umfärben. Die Vorschau zeigt Name und Farbe zusammen – wie überall im Spiel. */
export function TeamDialog({
  roomId,
  team,
  teams,
  open,
  onOpenChange,
}: {
  roomId: string;
  team: SideState;
  teams: SideState[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(team.name);
  const [color, setColor] = useState<TeamColor>(team.color);
  const taken = new Map(teams.filter((x) => x.id !== team.id).map((x) => [x.color, x.name] as const));
  const save = useMutation({
    mutationFn: () =>
      lobbyApi.updateTeam(roomId, team.id, {
        ...(name.trim() !== team.name ? { name: name.trim() } : {}),
        ...(color !== team.color ? { color } : {}),
      }),
    onSuccess: () => {
      onOpenChange(false);
    },
  });
  const changed = name.trim() !== team.name || color !== team.color;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (o) {
          setName(team.name);
          setColor(team.color);
          save.reset();
        }
      }}
      title={t('lobby.editTeamTitle')}
      closeLabel={t('common.close')}
    >
      <form
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          if (!changed) {
            onOpenChange(false);
            return;
          }
          save.mutate();
        }}
      >
        {save.error ? <FormAlert>{errorMessage(t, save.error)}</FormAlert> : null}
        <Field label={t('lobby.teamName')}>
          <Input
            value={name}
            maxLength={40}
            onChange={(e) => {
              setName(e.target.value);
            }}
            autoFocus
          />
        </Field>
        <ColorPicker value={color} onChange={setColor} taken={taken} />
        <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
          <TeamChip color={color} name={name.trim() || team.name} />
          <Button type="submit" variant="primary" busy={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
