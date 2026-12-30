import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSQLiteContext } from "expo-sqlite";

import {
  getLanguagePreference,
  saveLanguagePreference,
} from "@/handlers/SettingsHandler";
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

interface LanguageContextValue {
  language: LanguageCode;
  setLanguage: (next: LanguageCode) => Promise<void>;
  isReady: boolean;
  t: (key: TranslationKey, params?: TranslationParams) => string;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(
  undefined,
);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const [language, setLanguageState] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const [isReady, setIsReady] = useState(false);
  const hasManualSelectionRef = useRef(false);

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const stored = await getLanguagePreference(db);
        const resolved = isLanguageCode(stored) ? stored : DEFAULT_LANGUAGE;
        if (active && !hasManualSelectionRef.current) {
          setActiveLanguage(resolved);
          setLanguageState(resolved);
        }
      } catch (err) {
        console.warn("Failed to load language preference:", err);
      } finally {
        if (active) {
          setIsReady(true);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [db]);

  const setLanguage = useCallback(
    async (next: LanguageCode) => {
      hasManualSelectionRef.current = true;
      setActiveLanguage(next);
      setLanguageState(next);
      try {
        await saveLanguagePreference(db, next);
      } catch (err) {
        console.warn("Failed to save language preference:", err);
      }
    },
    [db],
  );

  const translateCurrent = useCallback(
    (key: TranslationKey, params?: TranslationParams) =>
      translate(language, key, params),
    [language],
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      isReady,
      t: translateCurrent,
    }),
    [language, setLanguage, isReady, translateCurrent],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
}
