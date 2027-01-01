import { useEffect, useState } from 'react'
import { ThemeProvider } from './components/providers/ThemeProvider'
import { BookmarksBar } from './components/BookmarksBar'
import { BookmarksManager } from './components/BookmarksManager'
import { DownloadsPanel } from './components/DownloadsPanel'
import { MainMenu } from './components/MainMenu'
import { FindBar } from './components/FindBar'
import { HistoryPanel } from './components/HistoryPanel'
import { NameWindowDialog } from './components/NameWindowDialog'
import { ExtensionInstallPrompt } from './components/ExtensionInstallPrompt'
import { ExtensionPermissionPrompt } from './components/ExtensionPermissionPrompt'
import { ExtensionStoreInstallPrompt } from './components/ExtensionStoreInstallPrompt'
import { ExtensionStoreInstallProgressOverlay } from './components/ExtensionStoreInstallProgress'
import { PermissionPrompt } from './components/PermissionPrompt'
import { PromptDialog } from './components/PromptDialog'
import { QrCodeDialog } from './components/QrCodeDialog'
import { SplitViewPicker } from './components/SplitViewPicker'
import { TabSearchPalette } from './components/TabSearchPalette'
import { TitleBar } from './components/TitleBar'
import { Toolbar } from './components/Toolbar'
import { VerticalTabStrip } from './components/VerticalTabStrip'
import { focusOmnibox, installChromeShortcuts } from './lib/shortcuts'
import type { MenuAnchor } from './lib/menuAnchor'
import { DEFAULT_SEARCH_ENGINE, isSearchEngineId } from '../../shared/search'
import type { UserPreferences } from '../../shared/types'
import { useBookmarksStore } from './state/bookmarksStore'
import { useBrowserStore } from './state/browserStore'
import { useDownloadsStore } from './state/downloadsStore'
import { useHistoryStore } from './state/historyStore'
import { usePermissionsStore } from './state/permissionsStore'
import { useUiStore } from './state/uiStore'

export default function App(): React.JSX.Element {
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyClearPrompt, setHistoryClearPrompt] = useState(0)
  const [downloadsOpen, setDownloadsOpen] = useState(false)
  const [mainMenuAnchor, setMainMenuAnchor] = useState<MenuAnchor | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [nameWindowOpen, setNameWindowOpen] = useState(false)
  const bookmarksManagerOpen = useUiStore((state) => state.bookmarksManagerOpen)
  const verticalTabs = useBrowserStore((state) => state.verticalTabs)
  const incognito = useBrowserStore((state) => state.incognito)

  useEffect(() => {
    document.documentElement.classList.toggle('incognito', incognito)
    return () => document.documentElement.classList.remove('incognito')
  }, [incognito])

  useEffect(() => {
    const { applyState } = useBrowserStore.getState()
    void window.voyager.tabs.getState().then(applyState)
    return window.voyager.tabs.onStateChanged(applyState)
  }, [])

  useEffect(() => {
    const { applyState, applyClipboard } = useBookmarksStore.getState()
    void window.voyager.bookmarks.getState().then(applyState)
    const unsubscribes = [
      window.voyager.bookmarks.onStateChanged(applyState),
      window.voyager.bookmarks.onClipboardChanged(applyClipboard)
    ]
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe())
  }, [])

  useEffect(() => {
    const { applyState } = useHistoryStore.getState()
    void window.voyager.history.getState().then(applyState)
    return window.voyager.history.onStateChanged(applyState)
  }, [])

  useEffect(() => {
    const { applyState } = useDownloadsStore.getState()
    void window.voyager.downloads.getState().then(applyState)
    return window.voyager.downloads.onStateChanged(applyState)
  }, [])

  useEffect(() => {
    const { applyState } = usePermissionsStore.getState()
    void window.voyager.permissions.getState().then(applyState)
    return window.voyager.permissions.onStateChanged(applyState)
  }, [])

  // Chrome-focused keyboard shortcuts.
  useEffect(() => installChromeShortcuts(), [])

  // Extension menus and popups live in their own in-window views. Clicking
  // anywhere in the chrome dismisses them, just like Chrome's toolbar UI.
  // Dialogs are exempt: answering one must not destroy the extension page that
  // is waiting for the permission result.
  useEffect(() => {
    const dismiss = (event: MouseEvent): void => {
      const target = event.target
      if (target instanceof Element && target.closest('[role="dialog"]')) return
      void window.voyager.extensions.closePanel()
    }
    document.addEventListener('mousedown', dismiss)
    return () => document.removeEventListener('mousedown', dismiss)
  }, [])

  // Keep the chrome in sync with persisted preferences and per-window state.
  useEffect(() => {
    void window.voyager.windows.getState().then((state) => {
      useBrowserStore.getState().applyWindowState(state)
    })
    const applyPreferences = (prefs: UserPreferences): void => {
      const store = useBrowserStore.getState()
      store.setSearchEngine(
        isSearchEngineId(prefs.searchEngine) ? prefs.searchEngine : DEFAULT_SEARCH_ENGINE
      )
      store.setVerticalTabs(Boolean(prefs.verticalTabs))
      store.setShowHomeButton(Boolean(prefs.showHomeButton))
      if (typeof prefs.homeUrl === 'string' && prefs.homeUrl.trim()) {
        store.setHomeUrl(prefs.homeUrl)
      }
    }
    void window.voyager.settings.get().then(applyPreferences)
    return window.voyager.settings.onChanged(applyPreferences)
  }, [])

  // Shortcuts routed from the main process (page focused) and from the chrome
  // keydown handler share one set of window events.
  useEffect(() => {
    const openHistory = (): void => setHistoryOpen(true)
    const openDownloads = (): void => setDownloadsOpen(true)
    const openMainMenu = (event: Event): void => {
      setMainMenuAnchor((event as CustomEvent<MenuAnchor>).detail ?? null)
    }
    const openFind = (): void => setFindOpen(true)
    const openNameWindow = (): void => setNameWindowOpen(true)
    const openHistoryClear = (): void => {
      setHistoryOpen(true)
      setHistoryClearPrompt((value) => value + 1)
    }

    window.addEventListener('voyager:open-history', openHistory)
    window.addEventListener('voyager:open-downloads', openDownloads)
    window.addEventListener('voyager:open-main-menu', openMainMenu)
    window.addEventListener('voyager:open-find', openFind)
    window.addEventListener('voyager:name-window', openNameWindow)
    window.addEventListener('voyager:open-history-clear', openHistoryClear)

    const unsubFocus = window.voyager.ui.onFocusOmnibox(focusOmnibox)
    const unsubSearch = window.voyager.ui.onOpenTabSearch(() =>
      useUiStore.getState().openTabSearch()
    )
    const unsubHistory = window.voyager.ui.onOpenHistory(openHistory)
    const unsubDownloads = window.voyager.ui.onOpenDownloads(openDownloads)
    const unsubFind = window.voyager.ui.onFindInPage(openFind)
    const unsubBookmarks = window.voyager.ui.onOpenBookmarksManager(() =>
      useUiStore.getState().openBookmarksManager()
    )

    return () => {
      window.removeEventListener('voyager:open-history', openHistory)
      window.removeEventListener('voyager:open-downloads', openDownloads)
      window.removeEventListener('voyager:open-main-menu', openMainMenu)
      window.removeEventListener('voyager:open-find', openFind)
      window.removeEventListener('voyager:name-window', openNameWindow)
      window.removeEventListener('voyager:open-history-clear', openHistoryClear)
      unsubFocus()
      unsubSearch()
      unsubHistory()
      unsubDownloads()
      unsubFind()
      unsubBookmarks()
    }
  }, [])

  return (
    <ThemeProvider>
      {verticalTabs ? (
        // Keep the URL bar pinned across the top on every platform so it never
        // sits underneath the macOS traffic lights. Tabs live in the rail below.
        <div className="flex h-full flex-col overflow-hidden">
          <Toolbar dragHandle />
          <div className="flex min-h-0 flex-1">
            <VerticalTabStrip />
            <div className="flex min-w-0 flex-1 flex-col">
              <BookmarksBar />
            </div>
          </div>
        </div>
      ) : (
        <div className="flex h-full flex-col overflow-hidden">
          <TitleBar />
          <Toolbar />
          <BookmarksBar />
        </div>
      )}
      <TabSearchPalette />
      <ExtensionStoreInstallPrompt />
      <ExtensionStoreInstallProgressOverlay />
      <HistoryPanel
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        clearPrompt={historyClearPrompt}
      />
      <DownloadsPanel
        open={downloadsOpen}
        onClose={() => setDownloadsOpen(false)}
        items={useDownloadsStore((state) => state.items)}
        onClear={() => {
          void window.voyager.downloads.clear()
        }}
      />
      <MainMenu anchor={mainMenuAnchor} onClose={() => setMainMenuAnchor(null)} />
      <FindBar open={findOpen} onClose={() => setFindOpen(false)} />
      <PermissionPrompt />
      <ExtensionPermissionPrompt />
      <ExtensionInstallPrompt />
      <PromptDialog />
      <QrCodeDialog />
      <NameWindowDialog open={nameWindowOpen} onClose={() => setNameWindowOpen(false)} />
      <SplitViewPicker />
      <BookmarksManager
        open={bookmarksManagerOpen}
        onClose={() => useUiStore.getState().closeBookmarksManager()}
      />
    </ThemeProvider>
  )
}
