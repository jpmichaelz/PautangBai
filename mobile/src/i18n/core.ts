import { ceb } from "./ceb";
import { en } from "./en";
import { fil } from "./fil";
import type {
  LanguageCode,
  TranslationDict,
  TranslationKey,
  TranslationParams,
} from "./types";

const DICTIONARIES: Record<LanguageCode, TranslationDict> = {
  en,
  ceb,
  fil,
};

export const DEFAULT_LANGUAGE: LanguageCode = "en";

export const LANGUAGE_OPTIONS: readonly {
  code: LanguageCode;
  label: string;
}[] = [
  { code: "en", label: "English" },
  { code: "ceb", label: "Bisaya" },
  { code: "fil", label: "Filipino" },
];

export function isLanguageCode(value: unknown): value is LanguageCode {
  return value === "en" || value === "ceb" || value === "fil";
}

let activeLanguage: LanguageCode = DEFAULT_LANGUAGE;

export function getActiveLanguage(): LanguageCode {
  return activeLanguage;
}

export function setActiveLanguage(language: LanguageCode): void {
  activeLanguage = language;
}

export function translate(
  lang: LanguageCode,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const dict = DICTIONARIES[lang] ?? en;
  const template = dict[key] ?? en[key];
  if (!params) {
    return template;
  }

  return template.replace(/\{(\w+)\}/g, (match, paramName: string) => {
    if (
      Object.prototype.hasOwnProperty.call(params, paramName) &&
      params[paramName] !== undefined
    ) {
      return String(params[paramName]);
    }
    return match;
  });
}

export function t(key: TranslationKey, params?: TranslationParams): string {
  return translate(activeLanguage, key, params);
}
