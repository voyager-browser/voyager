import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { SettingsPage } from './components/SettingsPage'
import { ThemeProvider } from './components/providers/ThemeProvider'
import {
  DEFAULT_LANGUAGE_SETTING,
  isLanguageSetting,
  resolveLocaleFromSystem,
  setLocale
} from '../../shared/i18n'
import './styles/globals.css'

function applyLanguage(settingValue: unknown): void {
  const setting = isLanguageSetting(settingValue) ? settingValue : DEFAULT_LANGUAGE_SETTING
  const nextLocale =
    setting === 'system'
      ? resolveLocaleFromSystem(
          navigator.languages.length > 0 ? navigator.languages : [navigator.language]
        )
      : setting
  setLocale(nextLocale)
  document.documentElement.lang = nextLocale
}

void window.voyager.settings.get().then((prefs) => {
  applyLanguage(prefs.language)
})
window.voyager.settings.onChanged((prefs) => {
  applyLanguage(prefs.language)
})

const container = document.getElementById('root')
if (!container) {
  throw new Error('Root container #root was not found')
}

createRoot(container).render(
  <StrictMode>
    <ThemeProvider>
      <SettingsPage />
    </ThemeProvider>
  </StrictMode>
)
