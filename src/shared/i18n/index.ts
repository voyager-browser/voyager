import en from './locales/en.json'
import es from './locales/es.json'
import zhCN from './locales/zh-CN.json'
import {
  DEFAULT_LANGUAGE_SETTING,
  DEFAULT_LOCALE,
  LOCALE_LABELS,
  SUPPORTED_LOCALES,
  isLanguageSetting,
  isLocale,
  resolveLocaleFromSystem,
  type LanguageSetting,
  type Locale,
  type TranslationDictionary
} from './types'

export {
  DEFAULT_LANGUAGE_SETTING,
  DEFAULT_LOCALE,
  LOCALE_LABELS,
  SUPPORTED_LOCALES,
  isLanguageSetting,
  isLocale,
  resolveLocaleFromSystem
}
export type { LanguageSetting, Locale, TranslationDictionary }

const dictionaries: Record<Locale, TranslationDictionary> = {
  en,
  es,
  'zh-CN': zhCN
}

let currentLocale: Locale = DEFAULT_LOCALE
const listeners = new Set<(locale: Locale) => void>()

export function getLocale(): Locale {
  return currentLocale
}

export function setLocale(locale: Locale): void {
  if (currentLocale === locale) return
  currentLocale = locale
  for (const listener of listeners) listener(locale)
}

export function subscribeLocale(listener: (locale: Locale) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const dict = dictionaries[currentLocale] ?? dictionaries[DEFAULT_LOCALE]
  const fallback = dictionaries[DEFAULT_LOCALE]
  const template = dict[key] ?? fallback[key] ?? key
  if (!vars) return template
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => {
    const value = vars[name]
    return value === undefined ? '' : String(value)
  })
}

export function availableLocales(): Array<{ value: Locale; label: string }> {
  return SUPPORTED_LOCALES.map((value) => ({ value, label: LOCALE_LABELS[value] }))
}
