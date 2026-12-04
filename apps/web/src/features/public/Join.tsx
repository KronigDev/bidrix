import { useMutation, useQuery } from '@tanstack/react-query';
import { Dices } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { isCompleteCode, normalizeCodeInput, randomSeed } from '../../lib/roomCode.ts';
import { Avatar, Button, Field, Input, Skeleton } from '../../ui/index.ts';
import { AuthPanel, FormAlert } from './AuthPanel.tsx';
import { CodeInput } from './CodeInput.tsx';

interface JoinInfo {
  roomName: string;
  requiresPin: boolean;
  full: boolean;
  acceptingPlayers: boolean;
}

const PROFILE_KEY = 'bidrix.player';

function loadProfile(): { name: string; seed: string } {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    const p = raw ? (JSON.parse(raw) as { name?: unknown; seed?: unknown }) : {};
    return {
      name: typeof p.name === 'string' ? p.name : '',
      seed: typeof p.seed === 'string' && p.seed ? p.seed : randomSeed(),
    };
  } catch {
    return { name: '', seed: randomSeed() };
  }
}

function saveProfile(name: string, seed: string): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ name, seed }));
  } catch {
    /* Speicher gesperrt */
  }
}

/** Ohne Code in der URL: Code eingeben. */
function CodeStep({ initial }: { initial: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [code, setCode] = useState(initial);
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (isCompleteCode(code)) void navigate(`/join/${code}`);
  };
  return (
    <AuthPanel title={t('join.title')}>
      <form onSubmit={submit} className="grid gap-4">
        <Field label={t('landing.codeLabel')} hint={t('landing.codeHint')}>
          <CodeInput value={code} onChange={setCode} />
        </Field>
        <Button type="submit" variant="primary" size="lg" disabled={!isCompleteCode(code)}>
          {t('join.lookup')}
        </Button>
      </form>
    </AuthPanel>
  );
}

function JoinForm({ code }: { code: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const info = useQuery({
    queryKey: ['join', code],
    queryFn: () => api.get<JoinInfo>(`/api/join/${code}`),
    retry: false,
  });
  const [profile] = useState(loadProfile);
  const [name, setName] = useState(profile.name);
  const [seed, setSeed] = useState(profile.seed);
  const [pin, setPin] = useState('');
  const [nameErr, setNameErr] = useState<string | null>(null);
  const join = useMutation({
    mutationFn: () =>
      api.post<{ roomId: string; participantId: string }>(`/api/join/${code}`, {
        name: name.trim(),
        avatarSeed: seed,
        ...(info.data?.requiresPin ? { pin } : {}),
      }),
    onSuccess: (r) => {
      saveProfile(name.trim(), seed);
      void navigate(`/play/${r.roomId}`, { replace: true });
    },
  });

  if (info.isPending) {
    return (
      <AuthPanel title={t('join.title')}>
        <Skeleton className="h-40" />
      </AuthPanel>
    );
  }
  if (info.error) {
    return (
      <AuthPanel
        title={t('join.title')}
        aside={
          <Link to="/join" className="font-medium text-accent-ink underline">
            {t('join.otherCode')}
          </Link>
        }
      >
        <FormAlert>{errorMessage(t, info.error)}</FormAlert>
      </AuthPanel>
    );
  }

  const room = info.data;
  const code409 = join.error instanceof ApiError ? join.error.code : null;
  const nameError =
    nameErr ?? (code409 === 'NAME_TAKEN' || code409 === 'VALIDATION' ? errorMessage(t, join.error) : null);
  const pinError = code409 === 'WRONG_PIN' ? errorMessage(t, join.error) : null;
  const generalError = join.error && !nameError && !pinError ? errorMessage(t, join.error) : null;
  const blocked = room.full ? t('join.full') : !room.acceptingPlayers ? t('join.closedForPlayers') : null;

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameErr(t('join.nameRequired'));
      return;
    }
    setNameErr(null);
    join.mutate();
  };

  return (
    <AuthPanel
      title={t('join.title')}
      aside={
        <Link to="/join" className="font-medium text-accent-ink underline">
          {t('join.otherCode')}
        </Link>
      }
    >
      <div className="lx-board flex items-center justify-between gap-4 rounded-md bg-board px-4 py-3 text-board-ink">
        <h2 className="font-display text-lg font-semibold">
          <span className="sr-only">{t('join.room')}: </span>
          {room.roomName}
        </h2>
        <span className="font-mono text-lg font-semibold tracking-[0.2em]">{code}</span>
      </div>
      {blocked ? (
        <p className="rounded-sm border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-ink">
          {blocked}
        </p>
      ) : null}
      <form onSubmit={submit} noValidate className="grid gap-4">
        {generalError ? <FormAlert>{generalError}</FormAlert> : null}
        <Field label={t('join.name')} hint={t('join.nameHint')} error={nameError}>
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameErr(null);
            }}
            maxLength={32}
            autoComplete="nickname"
            autoFocus
            required
          />
        </Field>
        <div className="grid gap-1.5">
          <span className="text-[0.8125rem] font-medium">{t('join.avatar')}</span>
          <div className="flex items-center gap-3">
            <Avatar seed={seed} name={name || '?'} size={44} />
            <Button
              size="sm"
              icon={<Dices strokeWidth={1.5} />}
              onClick={() => {
                setSeed(randomSeed());
              }}
            >
              {t('join.reroll')}
            </Button>
          </div>
        </div>
        {room.requiresPin ? (
          <Field label={t('join.pin')} hint={t('join.pinHint')} error={pinError}>
            <Input
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
              }}
              inputMode="numeric"
              autoComplete="off"
              maxLength={20}
              className="font-mono tracking-widest"
            />
          </Field>
        ) : null}
        <Button type="submit" variant="primary" size="lg" busy={join.isPending}>
          {t('join.submit')}
        </Button>
      </form>
    </AuthPanel>
  );
}

export function Join() {
  const params = useParams();
  const location = useLocation();
  const raw = params.code ?? '';
  const code = normalizeCodeInput(raw);
  if (!isCompleteCode(code)) {
    const state = location.state as { code?: unknown } | null;
    return <CodeStep initial={typeof state?.code === 'string' ? state.code : code} />;
  }
  return <JoinForm key={code} code={code} />;
}
