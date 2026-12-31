import { useSyncExternalStore } from 'react'
import { getLocale, setLocale, subscribeLocale, t as translate, type Locale } from '@shared/i18n'

export function useI18n(): {
  locale: Locale
  t: (key: string, vars?: Record<string, string | number>) => string
  setLocale: (locale: Locale) => void
} {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale)
  return { locale, t: translate, setLocale }
}

export { translate as t }
