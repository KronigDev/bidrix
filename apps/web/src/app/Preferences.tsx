import { Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LANGS, setLanguage, type Lang } from '../lib/i18n.ts';
import { useTheme, type ThemeChoice } from '../lib/theme.tsx';
import { cx } from '../ui/index.ts';

const segment = 'flex items-center rounded-sm border border-line bg-surface p-0.5';
const option = (on: boolean) =>
  cx(
    'grid h-7 min-w-7 place-items-center rounded-[4px] px-1.5 text-xs font-semibold transition-colors duration-150',
    on ? 'bg-surface-2 text-ink' : 'text-muted hover:text-ink',
  );

/** Sprache und Darstellung – immer sichtbar, ohne Menü. */
export function Preferences({ compact = false }: { compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const { theme, setTheme } = useTheme();
  const themes: { value: ThemeChoice; icon: typeof Sun }[] = [
    { value: 'light', icon: Sun },
    { value: 'dark', icon: Moon },
    { value: 'system', icon: Monitor },
  ];
  return (
    <div className="flex items-center gap-2">
      <div role="group" aria-label={t('lang.label')} className={segment}>
        {LANGS.map((l: Lang) => (
          <button
            key={l}
            type="button"
            aria-label={`${l.toUpperCase()} – ${t(`lang.${l}`)}`}
            aria-pressed={i18n.language === l}
            lang={l}
            onClick={() => {
              setLanguage(l);
            }}
            className={option(i18n.language === l)}
          >
            {l.toUpperCase()}
          </button>
        ))}
      </div>
      {compact ? null : (
        <div role="group" aria-label={t('theme.label')} className={segment}>
          {themes.map(({ value, icon: Icon }) => (
            <button
              key={value}
              type="button"
              aria-label={t(`theme.${value}`)}
              title={t(`theme.${value}`)}
              aria-pressed={theme === value}
              onClick={() => {
                setTheme(value);
              }}
              className={option(theme === value)}
            >
              <Icon aria-hidden className="size-3.5" strokeWidth={1.5} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
