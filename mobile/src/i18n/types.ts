import type { en } from "./en";

export type LanguageCode = "en" | "ceb" | "fil";
export type TranslationKey = keyof typeof en;
export type TranslationDict = Record<TranslationKey, string>;
export type TranslationParams = Record<string, string | number>;
