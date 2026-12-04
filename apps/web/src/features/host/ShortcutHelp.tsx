import { useTranslation } from 'react-i18next';
import { SHORTCUTS } from '../../lib/shortcuts.ts';
import { Dialog, Kbd } from '../../ui/index.ts';

export function ShortcutHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('control.help')}
      description={t('control.helpHint')}
      closeLabel={t('common.close')}
    >
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-sm">
        {SHORTCUTS.map((s) => (
          <div key={s.key} className="contents">
            <dt className="justify-self-start">
              <Kbd>{s.key}</Kbd>
            </dt>
            <dd>{t(s.labelKey)}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
