import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { SettingsPage } from './components/SettingsPage'
import { ThemeProvider } from './components/providers/ThemeProvider'
import { DEFAULT_LOCALE, isLocale, setLocale } from '../../shared/i18n'
import './styles/globals.css'

void window.voyager.settings.get().then((prefs) => {
  const nextLocale = isLocale(prefs.language) ? prefs.language : DEFAULT_LOCALE
  setLocale(nextLocale)
  document.documentElement.lang = nextLocale
})
window.voyager.settings.onChanged((prefs) => {
  const nextLocale = isLocale(prefs.language) ? prefs.language : DEFAULT_LOCALE
  setLocale(nextLocale)
  document.documentElement.lang = nextLocale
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
