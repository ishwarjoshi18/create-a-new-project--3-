// The translation hook.
//
// One import for a component that needs text: `const { t } = useTranslation()`,
// then `t("dashboard.title")`. It also exposes the active language and the
// setter, so the switcher and any language-aware formatting read from the same
// place rather than touching storage directly.

import { useContext } from "react"

import { LanguageContext } from "./LanguageProvider"
import { LANGUAGES, LANGUAGE_META, type Language } from "./i18n"

export function useTranslation() {
  const context = useContext(LanguageContext)

  return {
    // t("key") or t("key", { name }) → the translated, interpolated string.
    t: context.t,
    language: context.language,
    setLanguage: context.setLanguage,
    // The list and labels the switcher renders, so no screen hardcodes them.
    languages: LANGUAGES,
    languageMeta: LANGUAGE_META,
  }
}

export type { Language }
