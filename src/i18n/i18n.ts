// Internationalisation core.
//
// A deliberately small, dependency-free i18n layer. react-i18next is the
// obvious alternative, but it is ~40 kB and brings a plugin system, a
// suspense-based loader and ICU parsing this app does not need — SHEild has two
// languages and flat interpolation. A custom layer keeps the bundle untouched
// and keeps the whole mechanism auditable in one file.
//
// Design rules that matter for a safety app:
//
//   * Nothing ever renders blank. A missing key falls back to English, then to
//     the key itself, so a half-translated screen degrades to readable English
//     rather than to an empty button.
//   * The stored preference is read synchronously, so the very first paint is
//     already in the right language — no flash of English before Hindi loads.
//   * Hindi is LTR, so the document direction is never changed. Only the `lang`
//     attribute moves, which is what a screen reader needs to pick the right
//     voice.

import en from "./en.json"
import hi from "./hi.json"

export const LANGUAGES = ["en", "hi"] as const

export type Language = (typeof LANGUAGES)[number]

export const DEFAULT_LANGUAGE: Language = "en"

// Persisted per-browser, alongside the app's other `sheild.*` preference keys.
export const LANGUAGE_STORAGE_KEY = "sheild.language"

// The dictionaries are plain nested objects. Typed loosely on purpose: the two
// files are kept in sync by hand and by the fallback below, not by the compiler
// forcing every key to exist in both before the app will build.
type Dict = Record<string, unknown>

const DICTIONARIES: Record<Language, Dict> = { en, hi }

// One place that knows how each language is labelled — in English and in its
// own script — so the switcher never hardcodes "हिन्दी" as a magic string.
export const LANGUAGE_META: Record<
  Language,
  { label: string; nativeLabel: string; english: string }
> = {
  en: { label: "English", nativeLabel: "English", english: "English" },
  hi: { label: "हिन्दी", nativeLabel: "हिन्दी", english: "Hindi" },
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value)
}

// ==========================================
// Storage
// ==========================================

// Read synchronously at module load so the provider's initial state is already
// correct. A try/catch because localStorage throws in private mode and inside
// some embedded webviews.
export function readStoredLanguage(): Language {
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (isLanguage(stored)) return stored
  } catch {
    /* storage unavailable; fall through to the default */
  }
  return DEFAULT_LANGUAGE
}

export function persistLanguage(language: Language) {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
  } catch {
    /* storage unavailable; the choice still applies for this session */
  }
}

// ==========================================
// Lookup
// ==========================================

// Walks a dot-path ("settings.language") into a dictionary. Returns the string
// if one is found, otherwise undefined — the caller decides how to fall back.
function lookup(dict: Dict, key: string): string | undefined {
  let node: unknown = dict

  for (const part of key.split(".")) {
    if (node && typeof node === "object" && part in (node as Dict)) {
      node = (node as Dict)[part]
    } else {
      return undefined
    }
  }

  return typeof node === "string" ? node : undefined
}

// Values that can be interpolated into a string. Numbers are formatted per the
// active language, so "1,000" and "१,०००"-style grouping is the browser's job.
export type TranslationVars = Record<string, string | number>

function interpolate(
  template: string,
  vars: TranslationVars | undefined,
  language: Language,
): string {
  if (!vars) return template

  // Replaces {name} tokens. An unknown token is left verbatim rather than
  // blanked, so a mismatch is visible in testing instead of silently dropped.
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name]
    if (value === undefined) return match
    return typeof value === "number" ? value.toLocaleString(language) : String(value)
  })
}

/**
 * Resolves a key for a language.
 *
 * Fallback chain: requested language → English → the key itself. The last step
 * is what guarantees a screen is never blank: a typo'd or missing key renders
 * as its own name, which is ugly but visible, rather than as nothing.
 */
export function translate(
  language: Language,
  key: string,
  vars?: TranslationVars,
): string {
  const primary = lookup(DICTIONARIES[language], key)
  if (primary !== undefined) return interpolate(primary, vars, language)

  if (language !== DEFAULT_LANGUAGE) {
    const fallback = lookup(DICTIONARIES[DEFAULT_LANGUAGE], key)
    if (fallback !== undefined) {
      return interpolate(fallback, vars, DEFAULT_LANGUAGE)
    }
  }

  return key
}
