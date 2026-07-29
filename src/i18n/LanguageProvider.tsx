// Language context.
//
// Holds the active language for the whole tree and the setter that changes it.
// Changing the language updates React state, so every component reading through
// useTranslation re-renders immediately — no reload, which is the whole point.
//
// The context value is memoised so the provider does not hand every consumer a
// new object on unrelated re-renders; only an actual language change propagates.

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"

import {
  DEFAULT_LANGUAGE,
  persistLanguage,
  readStoredLanguage,
  translate,
  type Language,
  type TranslationVars,
} from "./i18n"

export type LanguageContextValue = {
  language: Language
  setLanguage: (language: Language) => void
  // Bound to the active language, so a component only needs `t("key")`.
  t: (key: string, vars?: TranslationVars) => string
}

// The default value is only used if a consumer renders outside the provider,
// which the hook treats as a developer error. It still translates rather than
// throwing at module scope, so a stray render degrades to English text instead
// of a crash.
export const LanguageContext = createContext<LanguageContextValue>({
  language: DEFAULT_LANGUAGE,
  setLanguage: () => {},
  t: (key, vars) => translate(DEFAULT_LANGUAGE, key, vars),
})

// Reflects the active language onto <html lang>, and pins the direction to LTR.
// Hindi is a left-to-right script, so the layout must never flip — pinning dir
// explicitly stops any future language addition from silently doing so.
function applyDocumentLanguage(language: Language) {
  if (typeof document === "undefined") return
  document.documentElement.lang = language
  document.documentElement.dir = "ltr"
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  // Initialised from storage synchronously, so the first paint is already in
  // the stored language and there is no English-then-Hindi flash.
  const [language, setLanguageState] = useState<Language>(() => {
    const initial = readStoredLanguage()
    applyDocumentLanguage(initial)
    return initial
  })

  const setLanguage = useCallback((next: Language) => {
    setLanguageState((current) => {
      if (current === next) return current
      persistLanguage(next)
      applyDocumentLanguage(next)
      return next
    })
  }, [])

  // Keeps <html lang> correct if the state is ever changed by something other
  // than setLanguage (e.g. React fast-refresh in development).
  useEffect(() => {
    applyDocumentLanguage(language)
  }, [language])

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      t: (key, vars) => translate(language, key, vars),
    }),
    [language, setLanguage],
  )

  return (
    <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
  )
}
