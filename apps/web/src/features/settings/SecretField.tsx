import { Check, Copy } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Field, Textarea } from '../../ui/index.ts';

/**
 * Einmalig angezeigtes Geheimnis (API-Token, Einmalpasswort): nur lesbar, vollständig sichtbar (umbricht statt zu
 * scrollen), beim Fokus markiert, kopierbar.
 */
export function SecretField({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      ref.current?.focus();
      ref.current?.select();
    }
  };
  return (
    <div className="grid gap-2">
      <Field label={label}>
        <Textarea
          ref={ref}
          readOnly
          autoFocus
          rows={2}
          value={value}
          spellCheck={false}
          className="min-h-0! resize-none break-all font-mono text-[0.8125rem] [field-sizing:content]"
          onFocus={(e) => {
            e.currentTarget.select();
          }}
        />
      </Field>
      <div>
        <Button
          icon={copied ? <Check strokeWidth={1.5} /> : <Copy strokeWidth={1.5} />}
          onClick={() => void copy()}
        >
          {copied ? t('common.copied') : t('common.copy')}
        </Button>
      </div>
    </div>
  );
}
