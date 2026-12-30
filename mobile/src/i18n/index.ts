export type {
  LanguageCode,
  TranslationDict,
  TranslationKey,
  TranslationParams,
} from "./types";
export {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  getActiveLanguage,
  isLanguageCode,
  setActiveLanguage,
  t,
  translate,
} from "./core";
export { LanguageProvider, useLanguage } from "./language-context";
