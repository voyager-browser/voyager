export const SUPPORTED_LOCALES = ['en', 'es', 'fr', 'zh-CN', 'zh-TW'] as const

export type Locale = (typeof SUPPORTED_LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'en'

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  es: 'Español',
  fr: 'Français',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文'
}

export type LanguageSetting = Locale | 'system'

export const DEFAULT_LANGUAGE_SETTING: LanguageSetting = 'system'

export type TranslationDictionary = Record<string, string | undefined>

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value)
}

export function isLanguageSetting(value: unknown): value is LanguageSetting {
  return value === 'system' || isLocale(value)
}

export function resolveLocaleFromSystem(preferred: readonly string[]): Locale {
  for (const candidate of preferred) {
    const normalized = candidate.trim()
    if (!normalized) continue
    if (isLocale(normalized)) return normalized
    const lower = normalized.toLowerCase()
    if (lower.startsWith('zh')) {
      if (
        lower.includes('tw') ||
        lower.includes('hk') ||
        lower.includes('mo') ||
        lower.includes('hant')
      ) {
        return 'zh-TW'
      }
      return 'zh-CN'
    }
    if (lower.startsWith('fr')) return 'fr'
    if (lower.startsWith('es')) return 'es'
    if (lower.startsWith('en')) return 'en'
    const base = lower.split('-')[0]
    const match = SUPPORTED_LOCALES.find((locale) => locale.toLowerCase() === base)
    if (match) return match
  }
  return DEFAULT_LOCALE
}
