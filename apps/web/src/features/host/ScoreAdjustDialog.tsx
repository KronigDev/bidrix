import type { PlayerState } from '@bidrix/game-engine';
import { Scale } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Field, IconButton, Input } from '../../ui/index.ts';

interface Props {
  player: PlayerState;
  onSubmit: (delta: number, reason: string) => Promise<boolean>;
}

/** Punktkorrektur in zwei Schritten: Eingabe mit Pflichtgrund, dann Bestätigung. */
export function ScoreAdjustDialog({ player, onSubmit }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ delta?: string; reason?: string }>({});
  const [busy, setBusy] = useState(false);
  const value = Number(delta);
  const signed = value > 0 ? `+${String(value)}` : String(value);

  const reset = () => {
    setStep('edit');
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
      trigger={<IconButton label={t('control.adjust')} icon={<Scale strokeWidth={1.5} />} size="sm" />}
      title={t('control.adjustTitle', { name: player.name })}
      closeLabel={t('common.close')}
    >
      {step === 'edit' ? (
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const next: typeof errors = {};
            if (!Number.isInteger(value) || value === 0 || delta.trim() === '')
              next.delta = t('control.deltaRequired');
            if (!reason.trim()) next.reason = t('control.reasonRequired');
            setErrors(next);
            if (Object.keys(next).length === 0) setStep('confirm');
          }}
        >
          <Field label={t('control.delta')} hint={t('control.deltaHint')} error={errors.delta ?? null}>
            <Input
              type="number"
              inputMode="numeric"
              step={1}
              value={delta}
              onChange={(e) => {
                setDelta(e.target.value);
              }}
              className="lx-num"
              autoFocus
            />
          </Field>
          <Field label={t('control.reason')} error={errors.reason ?? null}>
            <Input
              value={reason}
              maxLength={500}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" variant="primary">
              {t('control.next')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-4">
          <p className="lx-num font-display text-xl font-bold">
            {t('control.adjustSummary', { name: player.name, delta: signed })}
          </p>
          <p className="text-sm text-muted">{reason}</p>
          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                setStep('edit');
              }}
            >
              {t('control.back')}
            </Button>
            <Button
              variant="primary"
              busy={busy}
              onClick={() => {
                setBusy(true);
                void onSubmit(value, reason.trim()).then((ok) => {
                  setBusy(false);
                  if (ok) {
                    setOpen(false);
                    reset();
                  }
                });
              }}
            >
              {t('control.confirmAdjust')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
