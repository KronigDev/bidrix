import type { SideState } from '@bidrix/game-engine';
import { Scale } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, cx, Dialog, Field, IconButton, Input } from '../../ui/index.ts';

/** Grenzen wie im Kommandoschema (`score.adjust`): Betrag ≤ 1000, Begründung 1–200 Zeichen. */
export const MAX_ADJUST = 1000;
export const REASON_MAX = 200;

interface Props {
  sides: SideState[];
  /** Vorgewählte Seite (die Zeile, an der der Knopf sitzt). */
  sideId: string;
  onSubmit: (sideId: string, delta: number, reason: string) => Promise<boolean>;
}

const signed = (n: number) => (n > 0 ? `+${String(n)}` : n < 0 ? `−${String(-n)}` : '0');

/** Punktkorrektur in zwei Schritten: Seite, Betrag und Pflichtgrund, dann Bestätigung. */
export function ScoreAdjustDialog({ sides, sideId, onSubmit }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [target, setTarget] = useState(sideId);
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ delta?: string; reason?: string }>({});
  const [busy, setBusy] = useState(false);
  const value = Number(delta.replace('−', '-'));
  const side = sides.find((x) => x.id === target);
  const own = sides.find((x) => x.id === sideId);

  const reset = () => {
    setStep('edit');
    setTarget(sideId);
    setDelta('');
    setReason('');
    setErrors({});
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
      trigger={
        <IconButton
          label={t('control.adjust.open', { side: own?.name ?? '' })}
          icon={<Scale strokeWidth={1.5} />}
          size="sm"
        />
      }
      title={t('control.adjust.title')}
      closeLabel={t('common.close')}
    >
      {step === 'edit' ? (
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const next: typeof errors = {};
            if (
              delta.trim() === '' ||
              !Number.isInteger(value) ||
              value === 0 ||
              Math.abs(value) > MAX_ADJUST
            )
              next.delta = t('control.adjust.deltaRange', { max: MAX_ADJUST });
            const r = reason.trim();
            if (r.length === 0) next.reason = t('control.adjust.reasonRequired');
            else if (r.length > REASON_MAX)
              next.reason = t('control.adjust.reasonTooLong', { max: REASON_MAX });
            setErrors(next);
            if (Object.keys(next).length === 0) setStep('confirm');
          }}
        >
          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-[0.8125rem] font-medium">{t('control.adjust.side')}</legend>
            <div className="flex flex-wrap gap-2">
              {sides.map((x) => (
                <label
                  key={x.id}
                  data-team={x.color}
                  className={cx(
                    'lx-press flex h-10 cursor-pointer items-center gap-2 rounded-sm border-2 px-3 text-sm font-semibold',
                    target === x.id ? 'border-team-ink bg-team text-team-on' : 'border-line',
                  )}
                >
                  <input
                    type="radio"
                    name="adjust-side"
                    value={x.id}
                    checked={target === x.id}
                    onChange={() => {
                      setTarget(x.id);
                    }}
                    className="accent-current"
                  />
                  {x.name}
                </label>
              ))}
            </div>
          </fieldset>
          <Field
            label={t('control.adjust.delta')}
            hint={t('control.adjust.deltaHint')}
            error={errors.delta ?? null}
          >
            <Input
              inputMode="numeric"
              value={delta}
              onChange={(e) => {
                setDelta(e.target.value.replace(/[^0-9+\-−]/gu, '').slice(0, 6));
              }}
              className="lx-num w-32"
              autoFocus
            />
          </Field>
          <Field
            label={t('control.adjust.reason')}
            hint={t('control.adjust.reasonHint', { max: REASON_MAX })}
            error={errors.reason ?? null}
          >
            <Input
              value={reason}
              maxLength={REASON_MAX}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" variant="primary">
              {t('control.adjust.next')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-4">
          <p className="lx-num font-display text-xl font-bold">
            {t('control.adjust.summary', { side: side?.name ?? '', delta: signed(value) })}
          </p>
          <p className="text-sm text-muted">{reason.trim()}</p>
          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                setStep('edit');
              }}
            >
              {t('control.adjust.back')}
            </Button>
            <Button
              variant="primary"
              busy={busy}
              onClick={() => {
                setBusy(true);
                void onSubmit(target, value, reason.trim()).then((ok) => {
                  setBusy(false);
                  if (ok) {
                    setOpen(false);
                    reset();
                  }
                });
              }}
            >
              {t('control.adjust.confirm')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
