import { DEFAULT_GAME_CONFIG, type GameConfig } from '@bidrix/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { Button, Dialog, Field, Input, Select, Switch } from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { ConfigForm, ModeChoice, validateConfig, type ConfigErrors } from './ConfigForm.tsx';
import {
  ALL_QUESTIONS,
  normalizeChoice,
  QuestionPicker,
  usePublishedQuestions,
  type QuestionChoice,
} from './QuestionPicker.tsx';

export interface SetSummary {
  id: string;
  title: string;
  status: string;
  questionCount: number;
  category?: string | null;
}

export function usePublishedSets() {
  return useQuery({
    queryKey: ['question-sets', 'published'],
    queryFn: async () => (await api.get<{ sets: SetSummary[] }>('/api/question-sets?status=published')).sets,
  });
}

/** Spielvorgaben der Instanz (Verwaltung → Instanz); ohne Antwort gelten die Bidrix-Standards. */
export function useGameDefaults() {
  return useQuery({
    queryKey: ['game-defaults'],
    queryFn: async () => (await api.get<{ config: GameConfig }>('/api/game-defaults')).config,
    staleTime: 60_000,
    retry: false,
  });
}

export function CreateRoomDialog({ trigger }: { trigger: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const sets = usePublishedSets();
  const defaults = useGameDefaults();
  const [open, setOpenState] = useState(false);
  const [name, setName] = useState('');
  const [setId, setSetId] = useState('');
  const [pin, setPin] = useState('');
  const [spectators, setSpectators] = useState(false);
  // Unberührt (`null`) folgt die Konfiguration den Vorgaben der Instanz – auch wenn sie erst bei offenem Dialog
  // eintreffen. Die erste Änderung im Formular hält einen eigenen Stand fest.
  const [draft, setConfig] = useState<GameConfig | null>(null);
  const config: GameConfig = draft ?? {
    ...(defaults.data ?? DEFAULT_GAME_CONFIG),
    questionIds: null,
    shuffleQuestions: false,
  };
  const [errors, setErrors] = useState<ConfigErrors>({});
  const setOpen = (next: boolean) => {
    // Jeder neue Raum startet mit den aktuellen Vorgaben der Instanz.
    if (next && !open) {
      setConfig(null);
      setErrors({});
    }
    setOpenState(next);
  };
  const [rulesOpen, setRulesOpen] = useState(false);
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [choice, setChoice] = useState<QuestionChoice>(ALL_QUESTIONS);
  const [teamNames, setTeamNames] = useState<[string, string]>(() => [
    t('lobby.teamDefault', { n: 1 }),
    t('lobby.teamDefault', { n: 2 }),
  ]);
  const [formErr, setFormErr] = useState<{ name?: string; pin?: string; teams?: string }>({});
  const teamMode = config.teamMode === 'teams';
  const chosen = setId || sets.data?.[0]?.id || '';
  const questions = usePublishedQuestions(chosen);
  const allIds = questions.data?.map((q) => q.id);
  const selectedCount = choice.questionIds?.length ?? allIds?.length ?? 0;

  const create = useMutation({
    mutationFn: (body: unknown) => api.post<{ room: { id: string } }>('/api/rooms', body),
    onSuccess: (r) => {
      setOpen(false);
      void navigate(`/app/rooms/${r.room.id}`);
    },
  });

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    const fe: typeof formErr = {};
    if (!name.trim()) fe.name = t('errors.VALIDATION');
    if (pin && !/^\d{4,12}$/u.test(pin)) fe.pin = t('createRoom.pinHint');
    const names = teamNames.map((n) => n.trim()) as [string, string];
    if (teamMode && (!names[0] || !names[1] || names[0].toLowerCase() === names[1].toLowerCase()))
      fe.teams = t('createRoom.teamNamesDistinct');
    setFormErr(fe);
    const v = validateConfig({
      ...config,
      questionIds: normalizeChoice(choice.questionIds, allIds),
      shuffleQuestions: choice.shuffle,
    });
    if (!v.ok) {
      // Fehler der Fragenauswahl zeigt die Fragenliste selbst; die übrigen gehören zu den Regeln.
      const { questionIds: questionErr, ...rest } = v.errors;
      setErrors(rest);
      if (Object.keys(rest).length > 0) setRulesOpen(true);
      if (questionErr) setQuestionsOpen(true);
      return;
    }
    setErrors({});
    if (Object.keys(fe).length > 0 || !chosen) return;
    create.mutate({
      name: name.trim(),
      questionSetId: chosen,
      config: v.config,
      spectatorsEnabled: spectators,
      ...(teamMode ? { teamNames: names } : {}),
      ...(pin ? { pin } : {}),
    });
  };

  const noSets = sets.data?.length === 0;
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={t('createRoom.title')}
      closeLabel={t('common.close')}
      wide
    >
      {noSets ? (
        <div className="grid gap-3">
          <p className="text-muted">{t('dashboard.noSets')}</p>
          <Link to="/app/sets" className="font-medium text-accent-ink underline">
            {t('dashboard.toSets')}
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-5">
          {create.error ? <FormAlert>{errorMessage(t, create.error)}</FormAlert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('createRoom.name')} error={formErr.name ?? null}>
              <Input
                value={name}
                maxLength={80}
                placeholder={t('createRoom.namePlaceholder')}
                onChange={(e) => {
                  setName(e.target.value);
                }}
                autoFocus
              />
            </Field>
            <Field label={t('createRoom.set')} hint={t('createRoom.setHint')}>
              <Select
                value={chosen}
                onChange={(e) => {
                  setSetId(e.target.value);
                  // Eine Auswahl gehört zu ihrem Set.
                  setChoice(ALL_QUESTIONS);
                }}
                options={(sets.data ?? []).map((s) => ({
                  value: s.id,
                  label: `${s.title} (${String(s.questionCount)})`,
                }))}
              />
            </Field>
            <Field label={t('createRoom.pin')} hint={t('createRoom.pinHint')} error={formErr.pin ?? null}>
              <Input
                value={pin}
                inputMode="numeric"
                maxLength={12}
                onChange={(e) => {
                  setPin(e.target.value.replace(/\D/gu, ''));
                }}
                className="font-mono tracking-widest"
              />
            </Field>
            <div className="self-center">
              <Switch
                checked={spectators}
                onCheckedChange={setSpectators}
                label={t('createRoom.spectators')}
                hint={t('createRoom.spectatorsHint')}
              />
            </div>
          </div>
          <div className="grid gap-4 border-t border-line pt-5">
            <ModeChoice
              value={config.teamMode}
              onChange={(m) => {
                setConfig({ ...config, teamMode: m });
              }}
            />
            {teamMode ? (
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                {([0, 1] as const).map((i) => (
                  <Field
                    key={i}
                    label={t('createRoom.teamName', { n: i + 1 })}
                    error={i === 1 ? (formErr.teams ?? null) : null}
                  >
                    <Input
                      value={teamNames[i]}
                      maxLength={40}
                      onChange={(e) => {
                        const next: [string, string] = [...teamNames];
                        next[i] = e.target.value;
                        setTeamNames(next);
                      }}
                    />
                  </Field>
                ))}
                <p className="text-[0.8125rem] text-muted sm:col-span-2">{t('createRoom.teamNamesHint')}</p>
              </div>
            ) : null}
          </div>
          <div className="grid gap-3">
            <button
              type="button"
              aria-expanded={questionsOpen}
              onClick={() => {
                setQuestionsOpen((o) => !o);
              }}
              className="flex items-center justify-between rounded-sm py-1 text-left"
            >
              <span className="grid">
                <span className="font-semibold">{t('createRoom.q.title')}</span>
                <span className="text-sm text-muted">
                  {choice.questionIds === null
                    ? t('createRoom.q.summaryAll', { count: selectedCount })
                    : t('createRoom.q.summarySome', { selected: selectedCount, total: allIds?.length ?? 0 })}
                  {choice.shuffle ? ` · ${t('createRoom.q.shuffled')}` : ''}
                </span>
              </span>
              <ChevronDown
                aria-hidden
                strokeWidth={1.5}
                className={questionsOpen ? 'size-5 rotate-180 text-muted' : 'size-5 text-muted'}
              />
            </button>
            <div hidden={!questionsOpen}>
              <QuestionPicker
                questions={questions.data}
                loading={questions.isPending && chosen !== ''}
                failed={questions.isError}
                value={choice}
                onChange={setChoice}
                rounds={config.rounds}
              />
            </div>
          </div>
          <div className="grid gap-3">
            <button
              type="button"
              aria-expanded={rulesOpen}
              onClick={() => {
                setRulesOpen((o) => !o);
              }}
              className="flex items-center justify-between rounded-sm py-1 text-left"
            >
              <span className="grid">
                <span className="font-semibold">{t('createRoom.rules')}</span>
                <span className="text-sm text-muted">
                  {Object.keys(errors).length ? t('createRoom.fixErrors') : t('createRoom.rulesHint')}
                </span>
              </span>
              <ChevronDown
                aria-hidden
                strokeWidth={1.5}
                className={rulesOpen ? 'size-5 rotate-180 text-muted' : 'size-5 text-muted'}
              />
            </button>
            <div hidden={!rulesOpen}>
              <ConfigForm value={config} onChange={setConfig} errors={errors} />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <Button
              onClick={() => {
                setOpen(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" busy={create.isPending}>
              {t('createRoom.submit')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
