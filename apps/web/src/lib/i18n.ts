import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { de, en } from './locales.ts';

export const LANGS = ['de', 'en'] as const;
export type Lang = (typeof LANGS)[number];
const KEY = 'bidrix.lang';

function stored(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'en' ? 'en' : 'de';
  } catch {
    return 'de';
  }
}

void i18n.use(initReactI18next).init({
  resources: { de: { translation: de }, en: { translation: en } },
  lng: stored(),
  fallbackLng: 'de',
  interpolation: { escapeValue: false },
  returnNull: false,
});

i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng;
});
document.documentElement.lang = i18n.language;

export function setLanguage(lang: Lang): void {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* Speicher gesperrt */
  }
  void i18n.changeLanguage(lang);
}

export { i18n };
