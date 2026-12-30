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
import {
  DEFAULT_LANGUAGE,
  isLanguageCode,
  setActiveLanguage,
  translate,
} from "./core";
import type {
  LanguageCode,
  TranslationKey,
  TranslationParams,
} from "./types";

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
