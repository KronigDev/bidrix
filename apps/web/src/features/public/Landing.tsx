import type { TeamColor } from '@bidrix/shared';
import { ArrowRight, Gavel } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { useInstance } from '../../lib/queries.ts';
import { isCompleteCode } from '../../lib/roomCode.ts';
import { Button, buttonClass, cx, Field, TeamChip } from '../../ui/index.ts';
import { CodeInput } from './CodeInput.tsx';

/** Beispiel einer Bietrunde: Höchstgebot auf der Bieterkarte, darunter die Leiter (neueste Sprosse oben). */
const LADDER: { team: 'a' | 'b'; amount: number | null }[] = [
  { team: 'b', amount: null },
  { team: 'a', amount: 12 },
  { team: 'b', amount: 10 },
  { team: 'a', amount: 8 },
  { team: 'b', amount: 5 },
];
const TEAM_COLOR: Record<'a' | 'b', TeamColor> = { a: 'violet', b: 'teal' };

function DemoBid() {
  const { t } = useTranslation();
  const name = (k: 'a' | 'b') => t(k === 'a' ? 'landing.demoTeamA' : 'landing.demoTeamB');
  const high = LADDER.find((r) => r.amount !== null);
  return (
    <figure aria-label={t('landing.demoLabel')} className="lx-plate grid gap-5 p-5 sm:p-6">
      <figcaption className="grid gap-1">
        <span className="font-display text-lg font-bold leading-snug text-ink sm:text-xl">
          {t('landing.demoQuestion')}
        </span>
        <span className="text-sm text-muted">{t('landing.demoWanted')}</span>
      </figcaption>
      <div className="grid gap-5 xs:grid-cols-[auto_1fr] xs:items-start">
        {high ? (
          <div
            className={cx(
              'lx-board grid min-w-40 justify-items-start gap-2 rounded-lg bg-board px-5 pb-4 pt-7 text-board-ink',
              // Oberkante steigt nach rechts – wie die hochgehaltene Bieterkarte der Bildmarke.
              '[clip-path:polygon(0_9%,100%_0,100%_100%,0_100%)]',
            )}
          >
            <span className="text-xs font-semibold uppercase tracking-wide text-board-muted">
              {t('landing.demoHigh')}
            </span>
            <span className="lx-figure text-figure-md">{high.amount}</span>
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
              <Gavel aria-hidden strokeWidth={1.5} className="size-4" />
              {name(high.team)}
            </span>
          </div>
        ) : null}
        <ol aria-label={t('landing.demoLadder')} className="grid gap-1.5">
          {LADDER.map((rung, i) =>
            rung.amount === null ? (
              <li
                key={i}
                className="lx-state-pending flex h-10 items-center justify-between gap-3 rounded-sm border-2 px-2.5 text-sm font-medium text-muted"
              >
                <TeamChip color={TEAM_COLOR[rung.team]} name={name(rung.team)} size="sm" variant="outline" />
                {t('landing.demoPass')}
              </li>
            ) : (
              <li
                key={i}
                className={cx(
                  'flex h-10 items-center justify-between gap-3 rounded-sm px-2.5',
                  rung === high ? 'border-2 border-ink bg-surface' : 'border border-line',
                )}
              >
                <TeamChip color={TEAM_COLOR[rung.team]} name={name(rung.team)} size="sm" />
                <span
                  className={cx('lx-num font-display font-bold', rung === high ? 'text-lg' : 'text-muted')}
                >
                  {rung.amount}
                </span>
              </li>
            ),
          )}
        </ol>
      </div>
    </figure>
  );
}

export function Landing() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const instance = useInstance().data;
  const [code, setCode] = useState('');
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (isCompleteCode(code)) void navigate(`/join/${code}`);
    else void navigate('/join', { state: { code } });
  };
  const steps = (['step1', 'step2', 'step3', 'step4'] as const).map(
    (k) => [t(`landing.${k}`), t(`landing.${k}Body`)] as const,
  );
  return (
    <div className="mx-auto grid max-w-6xl gap-14 px-4 pb-14 pt-6 sm:px-6 lg:gap-20 lg:pt-14">
      {instance?.setupRequired ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-ink"
        >
          <span>{t('landing.setupBanner')}</span>
          <Link to="/setup" className={buttonClass('secondary', 'sm')}>
            {t('landing.setupCta')}
          </Link>
        </div>
      ) : null}

      <section className="grid items-center gap-10 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
        <div className="grid gap-8">
          <div className="grid gap-4">
            <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
              {t('app.claim')}
            </h1>
            <p className="max-w-xl text-lg text-muted">{t('landing.lead')}</p>
          </div>
          <form onSubmit={submit} className="grid max-w-md gap-3" aria-labelledby="join-title">
            <h2 id="join-title" className="font-semibold">
              {t('landing.joinTitle')}
            </h2>
            <Field label={t('landing.codeLabel')} hint={t('landing.codeHint')}>
              <CodeInput value={code} onChange={setCode} />
            </Field>
            <Button type="submit" variant="primary" size="lg" icon={<ArrowRight strokeWidth={1.5} />} iconEnd>
              {t('landing.join')}
            </Button>
          </form>
        </div>
        <DemoBid />
      </section>

      <section aria-labelledby="steps-title" className="grid gap-8 border-t border-line pt-10">
        <h2 id="steps-title" className="font-display text-2xl font-bold tracking-tight">
          {t('landing.stepsTitle')}
        </h2>
        <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(([title, body], i) => (
            <li
              key={title}
              className="grid grid-cols-[2rem_1fr] content-start gap-x-3 gap-y-1 sm:grid-cols-1 sm:gap-y-2"
            >
              <span
                aria-hidden
                className="lx-num row-span-2 font-display text-3xl font-bold leading-none text-accent-ink sm:row-span-1"
              >
                {i + 1}
              </span>
              <span className="font-semibold">{title}</span>
              <span className="text-sm text-muted">{body}</span>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="host-title"
        className="lx-plate flex flex-wrap items-center justify-between gap-x-8 gap-y-4 p-5 sm:p-6"
      >
        <div className="grid max-w-2xl gap-1">
          <h2 id="host-title" className="font-semibold">
            {t('landing.hostTitle')}
          </h2>
          <p className="text-sm text-muted">{t('landing.hostHint')}</p>
        </div>
        <Link to="/app" className={buttonClass('secondary', 'md')}>
          {t('landing.host')}
        </Link>
      </section>
    </div>
  );
}
