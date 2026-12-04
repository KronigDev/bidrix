// Nur Entwicklung: zeigt alle gemeinsamen Komponenten in einem Thema, für Sichtprüfung und Screenshots.
// Texte sind fest verdrahtet (kein Produkt-UI, daher keine i18n-Schlüssel).
import { TEAM_COLORS } from '@bidrix/shared';
import { Check, Gavel, Minus, Plus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Kbd,
  Select,
  Skeleton,
  Switch,
  Tabs,
  TeamChip,
  Timer,
  toast,
  Toaster,
  TooltipProvider,
  Tooltip,
} from '../ui/index.ts';

// Fester Zeitpunkt beim Laden: der zweite Timer läuft sichtbar im Dringend-Bereich.
const SOON = Date.now() + 8_000;
const TEAM_NAMES = [
  'Korallenriff',
  'Blauwal',
  'Limette',
  'Veilchen',
  'Bernstein',
  'Petrol',
  'Rosenkohl',
  'Schiefer',
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid content-start gap-4">
      <h2 className="font-display text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

function BidStepper() {
  const [bid, setBid] = useState(8);
  return (
    <div className="lx-plate grid gap-4 rounded-lg p-5">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-sm font-medium text-muted">Aktuelles Gebot: 7</span>
        <TeamChip color="azure" name="Blauwal" size="sm" />
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <IconButton
          label="Weniger"
          icon={<Minus strokeWidth={2} />}
          className="size-14 rounded-md border border-state [&>svg]:size-6"
          onClick={() => {
            setBid((b) => Math.max(8, b - 1));
          }}
        />
        <output aria-label="Dein Gebot" className="lx-figure text-center text-figure-lg text-ink">
          {bid}
        </output>
        <IconButton
          label="Mehr"
          icon={<Plus strokeWidth={2} />}
          className="size-14 rounded-md border border-state [&>svg]:size-6"
          onClick={() => {
            setBid((b) => b + 1);
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Button size="xl" variant="secondary">
          Passen
        </Button>
        <Button size="xl" variant="primary" icon={<Gavel strokeWidth={1.75} />}>
          {`${String(bid)} bieten`}
        </Button>
      </div>
    </div>
  );
}

function Proof({ found, of, strikes }: { found: number; of: number; strikes: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="lx-plate flex items-center gap-5 rounded-lg p-5">
      <div className="relative size-24 shrink-0">
        <svg viewBox="0 0 80 80" className="size-full -rotate-90" aria-hidden>
          <circle cx="40" cy="40" r={r} fill="none" stroke="var(--lx-surface-2)" strokeWidth="8" />
          <circle
            cx="40"
            cy="40"
            r={r}
            fill="none"
            stroke="var(--lx-accent)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${String((found / of) * c)} ${String(c)}`}
          />
        </svg>
        <span className="lx-figure absolute inset-0 grid place-items-center text-2xl">
          {found}/{of}
        </span>
      </div>
      <div className="grid gap-2">
        <p className="text-sm font-medium text-muted">Beweis: noch {of - found} Begriffe</p>
        <ul className="flex gap-2" aria-label={`${String(strikes)} von 3 Kreuzen`}>
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className={
                i < strikes
                  ? 'grid size-10 place-items-center rounded-sm bg-danger text-danger-fg'
                  : 'lx-state-pending grid size-10 place-items-center rounded-sm border-2'
              }
            >
              {i < strikes ? <X aria-hidden strokeWidth={2.5} className="size-6" /> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function Gallery() {
  const [on, setOn] = useState(true);
  const dark = document.documentElement.dataset.theme === 'dark';
  return (
    <TooltipProvider>
      <header className="lx-on-board sticky top-0 z-30">
        <div className="flex h-14 items-center gap-4 px-6">
          <img src="/brand/logo-on-brand.svg" alt="Bidrix" className="h-6 w-auto" />
          <nav aria-label="Beispiel" className="hidden text-sm font-medium sm:flex">
            <a
              className="relative flex h-14 items-center px-3 text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-ink"
              href="#a"
            >
              Räume
            </a>
            <a className="flex h-14 items-center px-3 text-muted hover:text-ink" href="#b">
              Fragensets
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="ghost">
              Einstellungen
            </Button>
            <Button size="sm" variant="primary">
              Neuer Raum
            </Button>
            <a className="text-sm font-semibold underline" href={dark ? '?theme=light' : '?theme=dark'}>
              {dark ? 'Hell' : 'Dunkel'}
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-12 px-6 py-10">
        <div className="grid gap-2">
          <h1 className="font-display text-4xl font-extrabold tracking-tight">Wer bietet mehr?</h1>
          <p className="max-w-prose text-muted">
            Bidrix-Designsystem: Gebotsorange als Tafel und Aktion, Tinte für Text, Karmin nur für falsch.
            Zahlen stehen tabellarisch in Bricolage Grotesque, alles andere in Instrument Sans.
          </p>
        </div>

        <div className="grid gap-12 lg:grid-cols-2">
          <Section title="Knöpfe">
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary">Spiel starten</Button>
              <Button variant="secondary">Abbrechen</Button>
              <Button variant="ghost">Zurück</Button>
              <Button variant="danger" icon={<X strokeWidth={2} />}>
                Falsch
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" size="sm">
                Klein
              </Button>
              <Button variant="primary" size="lg">
                Groß
              </Button>
              <Button variant="primary" disabled>
                Deaktiviert
              </Button>
              <Button variant="primary" busy>
                Speichern
              </Button>
              <Tooltip content="Antwort rückgängig (Z)">
                <IconButton label="Rückgängig" icon={<Minus />} />
              </Tooltip>
            </div>
          </Section>

          <Section title="Eingaben">
            <Field label="Teamname" hint="Höchstens 24 Zeichen.">
              <Input defaultValue="Korallenriff" />
            </Field>
            <Field label="Raumcode" error="Diesen Raum gibt es nicht.">
              <Input defaultValue="QX7-42" className="font-mono uppercase" />
            </Field>
            <Field label="Fragenset">
              <Select
                options={[
                  { value: 'a', label: 'Hauptstädte Europas' },
                  { value: 'b', label: 'Chemische Elemente' },
                ]}
              />
            </Field>
            <Switch
              checked={on}
              onCheckedChange={setOn}
              label="Kreuze zählen"
              hint="Drei Fehler beenden den Beweis."
            />
          </Section>

          <Section title="Bieten (Spieler)">
            <BidStepper />
          </Section>

          <Section title="Beweis">
            <Proof found={7} of={12} strikes={2} />
            <div className="flex items-center gap-6">
              <span className="text-sm text-muted">Zeit</span>
              <Timer
                className="text-3xl"
                label="Antwortzeit"
                serverOffsetMs={0}
                timer={{
                  kind: 'answer',
                  durationMs: 60_000,
                  deadlineAt: null,
                  remainingMs: 42_300,
                  running: false,
                  expired: false,
                }}
              />
              <Timer
                className="text-3xl"
                label="Antwortzeit knapp"
                serverOffsetMs={0}
                timer={{
                  kind: 'answer',
                  durationMs: 60_000,
                  deadlineAt: SOON,
                  remainingMs: null,
                  running: true,
                  expired: false,
                }}
              />
            </div>
          </Section>

          <Section title="Teams">
            <div className="flex flex-wrap gap-2">
              {TEAM_COLORS.map((c, i) => (
                <TeamChip key={c} color={c} name={TEAM_NAMES[i] ?? c} trailing={String(12 - i)} />
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {TEAM_COLORS.map((c, i) => (
                <TeamChip key={c} color={c} variant="outline" name={TEAM_NAMES[i] ?? c} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {['Anna Schmidt', 'Ben', 'Cem Yılmaz', 'Dora', 'Emil Graf', 'Fritzi', 'Gül', 'Hannes'].map(
                (n) => (
                  <Avatar key={n} seed={n} name={n} size={36} />
                ),
              )}
            </div>
          </Section>

          <Section title="Status">
            <div className="flex flex-wrap gap-2">
              <Badge>Lobby</Badge>
              <Badge tone="accent">Bieten</Badge>
              <Badge tone="success" icon={<Check strokeWidth={2} />}>
                Richtig
              </Badge>
              <Badge tone="danger" icon={<X strokeWidth={2} />}>
                Falsch
              </Badge>
              <Badge tone="warning">Verbindung instabil</Badge>
            </div>
            <p className="text-sm text-muted">
              Rückgängig <Kbd>Z</Kbd> · Richtig <Kbd>R</Kbd> · Falsch <Kbd>F</Kbd> · Bieten <Kbd>Enter</Kbd>
            </p>
            <div className="flex flex-wrap gap-3">
              <Dialog
                trigger={<Button>Dialog öffnen</Button>}
                title="Regeln"
                description="So läuft eine Runde."
                closeLabel="Schließen"
                footer={<Button variant="primary">Verstanden</Button>}
              >
                <p className="text-sm">
                  Teams bieten, wie viele Begriffe sie nennen können. Das höchste Gebot muss liefern.
                </p>
              </Dialog>
              <ConfirmDialog
                trigger={<Button variant="danger">Spiel beenden</Button>}
                title="Spiel beenden?"
                body="Das Spiel wird für alle beendet."
                confirmLabel="Beenden"
                cancelLabel="Abbrechen"
                tone="danger"
                onConfirm={() => undefined}
              />
              <Button
                onClick={() => {
                  toast('Gebot angenommen: 9', 'success');
                }}
              >
                Toast
              </Button>
            </div>
          </Section>

          <Section title="Tabs, Leerzustand, Laden">
            <Tabs
              label="Listen"
              items={[
                {
                  value: 'me',
                  label: 'Meine Liste',
                  content: <p className="text-sm text-muted">7 Begriffe notiert.</p>,
                },
                {
                  value: 'team',
                  label: 'Teamliste',
                  content: <p className="text-sm text-muted">12 Begriffe.</p>,
                },
              ]}
            />
            <EmptyState
              title="Noch keine Fragensets"
              body="Importiere ein Set oder lege eines an."
              action={<Button variant="primary">Set anlegen</Button>}
            />
            <div className="grid gap-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </Section>
        </div>

        <Section title="Tafel-Paneel (.lx-board)">
          <div className="lx-board grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-md bg-board p-4 text-board-ink">
            <div className="grid gap-1">
              <span className="text-xs text-board-muted">Raumcode</span>
              <span className="font-mono text-3xl font-bold tracking-widest">QX7-42</span>
              <button
                type="button"
                className="justify-self-start text-xs text-board-muted underline hover:text-board-ink"
              >
                Neuen Code erzeugen
              </button>
            </div>
            <Button variant="secondary">Link kopieren</Button>
          </div>
        </Section>

        <Section title="Tafel (Bühne)">
          <div className="lx-on-board grid gap-6 rounded-lg p-8 md:grid-cols-[minmax(0,1fr)_auto]">
            <div className="grid content-start gap-3">
              <img src="/brand/logo-on-brand.svg" alt="Bidrix" className="h-8 w-auto justify-self-start" />
              <p className="font-display text-3xl font-bold text-balance">Nenne Hauptstädte Europas.</p>
              <p className="text-muted">Runde 2 von 6 · Blauwal ist dran</p>
            </div>
            <div className="grid justify-items-end gap-1">
              <span className="text-sm font-semibold text-muted">Höchstes Gebot</span>
              <span className="lx-figure text-figure-stage">14</span>
              <TeamChip color="azure" name="Blauwal" size="lg" />
            </div>
          </div>
        </Section>
      </main>
      <Toaster closeLabel="Schließen" />
    </TooltipProvider>
  );
}
