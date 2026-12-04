import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';
import enCommon from './en/common.json';
import ptBrCommon from './pt-BR/common.json';

export const SUPPORTED_LANGUAGES = ['pt-BR', 'en'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export function normalizeLanguage(language?: string): SupportedLanguage {
  if (!language) {
    return 'en';
  }
  if (language.toLowerCase().startsWith('pt')) {
    return 'pt-BR';
  }
  return 'en';
}

function syncDocumentLanguage(language: string): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalizeLanguage(language);
  }
}

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      'pt-BR': { common: ptBrCommon },
      en: { common: enCommon },
    },
    ns: ['common'],
    defaultNS: 'common',
    fallbackLng: 'en',
    supportedLngs: ['pt-BR', 'en', 'pt'],
    nonExplicitSupportedLngs: true,
    load: 'currentOnly',
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
      lookupLocalStorage: 'opendashboard.locale',
      convertDetectedLanguage: (lng) => normalizeLanguage(lng),
    },
    interpolation: {
      escapeValue: false,
    },
  });

syncDocumentLanguage(i18n.resolvedLanguage ?? i18n.language);

i18n.on('languageChanged', (lng) => {
  syncDocumentLanguage(lng);
});

export default i18n;
