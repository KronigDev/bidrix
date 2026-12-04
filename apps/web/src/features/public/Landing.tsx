import { ArrowRight } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { useInstance } from '../../lib/queries.ts';
import { isCompleteCode } from '../../lib/roomCode.ts';
import { Button, buttonClass, Field } from '../../ui/index.ts';
import { CodeInput } from './CodeInput.tsx';

/** Beispieltafel ohne Inhalte: aufgedeckte Schilder zeigen nur einen neutralen Balken – keine Antworten,
 *  damit die Startseite nichts über mögliche Listen verrät. */
const DEMO = [
  { shown: true, bar: 'w-24' },
  { shown: true, bar: 'w-32' },
  { shown: false, bar: '' },
  { shown: true, bar: 'w-20' },
  { shown: false, bar: '' },
];

function DemoBoard() {
  const { t } = useTranslation();
  return (
    <figure
      aria-label={t('landing.demoLabel')}
      className="lx-board rounded-lg bg-board p-4 text-board-ink sm:p-5"
    >
      <figcaption className="mb-4 flex items-baseline justify-between gap-3 px-1">
        <span className="font-display text-base font-semibold leading-snug sm:text-lg">
          {t('landing.demoQuestion')}
        </span>
        <span className="lx-num shrink-0 font-mono text-sm text-board-muted">3/5</span>
      </figcaption>
      <ol className="grid gap-2">
        {DEMO.map((row, i) => (
          <li
            key={i}
            className={
              row.shown
                ? 'flex h-11 items-center gap-3 rounded-sm bg-white pr-3 text-[#111827] shadow-[inset_0_-2px_0_rgb(0_0_0/0.08)]'
                : 'flex h-11 items-center gap-3 rounded-sm border-2 border-dashed border-white/80 pr-3 text-board-muted'
            }
          >
            <span
              className={
                row.shown
                  ? 'lx-num grid h-full w-10 place-items-center border-r border-black/10 font-mono text-sm font-semibold text-[#B93A0A]'
                  : 'lx-num grid h-full w-10 place-items-center border-r border-white/25 font-mono text-sm'
              }
            >
              {i + 1}
            </span>
            {row.shown ? (
              <span aria-hidden className={`h-2.5 rounded-full bg-[#111827]/80 ${row.bar}`} />
            ) : (
              <span className="text-sm">{t('landing.demoHidden')}</span>
            )}
          </li>
        ))}
      </ol>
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
  const steps = [
    [t('landing.step1'), t('landing.step1Body')],
    [t('landing.step2'), t('landing.step2Body')],
    [t('landing.step3'), t('landing.step3Body')],
  ] as const;
  return (
    <div className="mx-auto grid max-w-6xl gap-16 px-4 pb-12 pt-6 sm:px-6 lg:pt-14">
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
            <h2 id="join-title" className="sr-only">
              {t('landing.joinTitle')}
            </h2>
            <Field label={t('landing.codeLabel')} hint={t('landing.codeHint')}>
              <CodeInput value={code} onChange={setCode} />
            </Field>
            <Button type="submit" variant="primary" size="lg" icon={<ArrowRight strokeWidth={1.5} />} iconEnd>
              {t('landing.join')}
            </Button>
          </form>
          <p className="text-sm text-muted">
            {t('landing.hostHint')}{' '}
            <Link to="/app" className="font-medium text-accent-ink underline">
              {t('landing.host')}
            </Link>
          </p>
        </div>
        <DemoBoard />
      </section>

      <section aria-labelledby="steps-title" className="grid gap-6 border-t border-line pt-10">
        <h2 id="steps-title" className="text-lg font-semibold">
          {t('landing.stepsTitle')}
        </h2>
        <ol className="grid gap-8 md:grid-cols-3">
          {steps.map(([title, body], i) => (
            <li key={title} className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <span
                aria-hidden
                className="lx-num row-span-2 font-display text-3xl font-bold leading-none text-accent-ink"
              >
                {i + 1}
              </span>
              <span className="font-semibold">{title}</span>
              <span className="text-sm text-muted">{body}</span>
            </li>
          ))}
        </ol>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6 text-sm text-muted">
        <span>{t('landing.footer')}</span>
        {instance ? (
          <span className="flex items-center gap-3">
            {instance.repositoryUrl ? (
              <a
                href={instance.repositoryUrl}
                rel="noreferrer noopener"
                target="_blank"
                className="underline hover:text-ink"
              >
                {instance.repositoryUrl.replace(/^https?:\/\//u, '')}
              </a>
            ) : null}
            <span className="lx-num font-mono">v{instance.version}</span>
          </span>
        ) : null}
      </footer>
    </div>
  );
}
