import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { nativeTheme, WebContentsView, type WebContents, type Input } from 'electron'
import { DEFAULT_NEW_TAB_URL, EXTENSIONS_URL, SETTINGS_URL } from '../../shared/constants'
import { VOYAGER_FAVICON } from '../../shared/favicons'
import { IpcChannels } from '../../shared/ipc-channels'
import { matchShortcut, type BrowserAction } from '../../shared/keyboard'
import type { BrowserState, NewTabRequest, TabState } from '../../shared/types'
import { isNewTab, isVoyagerInternalUrl, startPageQuery, startPageUrl } from '../../shared/url'
import { chromeWebStoreExtensionId } from '../../shared/chromeWebStore'
import {
  requestStoreInstallPrompt,
  sendStoreInstallProgress
} from '../extensions/storeInstallPrompt'
import { installExtensionFromStore } from '../extensions/extensions'
import { sessionForProfile } from '../profiles/session'
import { currentHistoryState, recordVisit, updateHistoryTitle } from '../history/history'
import {
  clearContentBlockingPage,
  resetContentBlockingPage,
  trackContentBlockingPage
} from '../contentBlocking/contentBlocking'
import { openSettingsWindow } from '../window/settingsWindow'
import { startPageAppearance } from '../theme/theme'
import { getSettings } from '../store'
import type { WindowController } from '../window/WindowController'

interface TabEntry {
  id: string
  view: WebContentsView
  title: string
  url: string
  loading: boolean
  favicon: string | null
  pinned: boolean
  muted: boolean
  hasAudio: boolean
  crashed: boolean
  discarded: boolean
  discarding: boolean
}

function isInternalUrl(url: string): boolean {
  return url.startsWith('voyager://')
}

/**
 * Owns every tab in the window. Each tab is a sandboxed WebContentsView whose
 * lifecycle events are projected into a TabState snapshot; any change is
 * broadcast to the chrome renderer so it always mirrors reality.
 */
export class TabManager {
  private readonly entries = new Map<string, TabEntry>()
  private order: string[] = []
  private activeId: string | null = null
  private splitId: string | null = null
  private readonly closedTabs: { url: string; title: string }[] = []
  private readonly promptedStoreInstalls = new Set<string>()

  constructor(
    private readonly window: WindowController,
    private readonly onStateChanged: (state: BrowserState) => void
  ) {}

  get activeTabId(): string | null {
    return this.activeId
  }

  /** Return keyboard focus to the active page, e.g. after a prompt closes. */
  focusActivePage(): void {
    this.activeWebContents()?.focus()
  }

  /** Resolve the tab that owns a WebContents, used for permission scoping. */
  tabIdForWebContents(webContents: WebContents): string | null {
    if (webContents.isDestroyed()) return null
    for (const [id, entry] of this.entries) {
      const candidate = entry.view.webContents
      if (!candidate.isDestroyed() && candidate.id === webContents.id) return id
    }
    return null
  }

  /** Numeric WebContents id used by Chrome's extension tab API. */
  webContentsIdForTab(id: string): number | null {
    const contents = this.entries.get(id)?.view.webContents
    if (!contents || contents.isDestroyed()) return null
    return contents.id
  }

  activeWebContentsId(): number | null {
    const contents = this.activeWebContents()
    if (!contents || contents.isDestroyed()) return null
    return contents.id
  }

  /** Keep internal pages on the Voyager favicon without shadowing site icons. */
  private syncInternalFavicon(entry: TabEntry, url: string): void {
    if (isVoyagerInternalUrl(url)) {
      entry.favicon = VOYAGER_FAVICON
    } else if (entry.favicon === VOYAGER_FAVICON) {
      entry.favicon = null
    }
  }

  private maybePromptStoreInstall(entry: TabEntry, url: string): void {
    if (this.window.isIncognito) return
    const extensionId = chromeWebStoreExtensionId(url)
    if (!extensionId) return
    const key = `${entry.id}:${url}`
    if (this.promptedStoreInstalls.has(key)) return
    this.promptedStoreInstalls.add(key)
    requestStoreInstallPrompt(this.window, { tabId: entry.id, extensionId, url }, () => {
      void this.installStoreExtension(entry.id, extensionId)
    })
  }

  private async installStoreExtension(tabId: string, extensionId: string): Promise<void> {
    const profileId = this.window.profile
    const send = (
      phase: 'downloading' | 'extracting' | 'installing' | 'done' | 'error',
      progress: number | null,
      message?: string
    ): void => {
      sendStoreInstallProgress(this.window, {
        tabId,
        extensionId,
        phase,
        progress,
        ...(message ? { message } : {})
      })
    }
    try {
      send('downloading', 0)
      const state = await installExtensionFromStore(
        sessionForProfile(profileId),
        profileId,
        extensionId,
        {
          onProgress: (phase, progress) => send(phase, progress)
        }
      )
      this.window.sendToChrome(IpcChannels.ExtensionsStateChanged, state)
      send('done', 100)
    } catch (error) {
      send('error', null, error instanceof Error ? error.message : 'Extension install failed.')
    }
  }

  snapshot(): BrowserState {
    const tabs: TabState[] = []
    for (const id of this.order) {
      const entry = this.entries.get(id)
      if (!entry) continue
      const wc = entry.view.webContents
      if (wc.isDestroyed()) continue
      tabs.push({
        id,
        title: isNewTab(entry.url) ? 'New Tab' : entry.title,
        url: entry.url,
        loading: entry.discarded ? false : entry.loading,
        favicon: entry.favicon,
        canGoBack: entry.discarded ? false : wc.navigationHistory.canGoBack(),
        canGoForward: entry.discarded ? false : wc.navigationHistory.canGoForward(),
        pinned: entry.pinned,
        muted: entry.muted || wc.isAudioMuted(),
        hasAudio: entry.discarded ? false : entry.hasAudio,
        crashed: entry.crashed,
        discarded: entry.discarded
      })
    }
    return { tabs, activeTabId: this.activeId, splitTabId: this.splitId }
  }

  /** Show two tabs side by side (active/primary left, secondary right). */
  openSplit(firstId: string, secondId: string): void {
    if (firstId === secondId) return
    if (!this.entries.has(firstId) || !this.entries.has(secondId)) return
    const primaryId = this.activeId === secondId ? secondId : firstId
    const secondaryId = primaryId === firstId ? secondId : firstId
    if (this.activeId !== primaryId) this.activate(primaryId)
    this.splitId = secondaryId
    const secondary = this.entries.get(secondaryId)
    if (!secondary) return
    if (secondary.discarded) this.restoreDiscardedTab(secondary)
    this.window.setSplitView(secondary.view)
    this.broadcast()
  }

  closeSplit(): void {
    if (!this.splitId) return
    this.splitId = null
    this.window.setSplitView(null)
    this.broadcast()
  }

  create(request: NewTabRequest = {}): string {
    const requestedUrl = request.url ?? DEFAULT_NEW_TAB_URL
    const isExtensionsPage = requestedUrl.startsWith(EXTENSIONS_URL)
    const url = isNewTab(requestedUrl)
      ? this.startUrl()
      : isExtensionsPage
        ? this.extensionsUrl()
        : requestedUrl
    // Trusted internal management pages need the full chrome preload to access
    // Voyager APIs; normal tabs keep the restricted tab preload.
    const preload = isExtensionsPage
      ? join(__dirname, '../preload/index.js')
      : join(__dirname, '../preload/tab.js')
    const webPreferences: {
      contextIsolation: boolean
      nodeIntegration: boolean
      sandbox: boolean
      preload: string
      partition?: string
    } = {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
    const partition = this.window.partition
    if (partition) webPreferences.partition = partition
    const view = new WebContentsView({ webPreferences })
    const entry: TabEntry = {
      id: randomUUID(),
      view,
      title: '',
      url: '',
      loading: false,
      favicon: null,
      pinned: false,
      muted: false,
      hasAudio: false,
      crashed: false,
      discarded: false,
      discarding: false
    }

    this.entries.set(entry.id, entry)
    if (request.index === undefined) {
      this.order.push(entry.id)
    } else {
      const index = Math.max(0, Math.min(request.index, this.order.length))
      this.order.splice(index, 0, entry.id)
    }
    this.window.attachTabView(entry.view)
    this.wireEvents(entry)

    this.syncInternalFavicon(entry, url)
    void entry.view.webContents.loadURL(url)

    if (request.active ?? true) {
      this.activate(entry.id)
      if (isNewTab(url)) {
        this.window.focusOmnibox()
      }
    } else {
      this.window.hideTabView(entry.view)
    }
    return entry.id
  }

  activate(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    if (this.activeId === id) {
      if (entry.discarded) this.restoreDiscardedTab(entry)
      else entry.view.webContents.focus()
      return
    }
    // Activating another tab exits split view; the user can create a new split.
    if (this.splitId) this.closeSplit()
    const previous = this.activeId
    this.activeId = id
    if (previous) {
      const previousEntry = this.entries.get(previous)
      if (previousEntry) this.deactivateTab(previousEntry)
    }
    if (entry.discarded) {
      this.window.showTabView(entry.view)
      this.restoreDiscardedTab(entry)
    } else {
      this.window.showTabView(entry.view)
    }
    this.broadcast()
  }

  private memorySaverEnabled(): boolean {
    return getSettings(this.window.profile, 'memorySaver', false) === true
  }

  private canDiscard(entry: TabEntry): boolean {
    if (!this.memorySaverEnabled()) return false
    if (entry.discarded || entry.loading || entry.hasAudio || entry.crashed) return false
    if (!entry.url || isNewTab(entry.url)) return false
    return true
  }

  private deactivateTab(entry: TabEntry): void {
    this.window.hideTabView(entry.view)
    if (this.canDiscard(entry)) {
      this.discardTab(entry)
    }
  }

  private discardTab(entry: TabEntry): void {
    entry.discarded = true
    entry.discarding = true
    entry.hasAudio = false
    entry.loading = false
    void entry.view.webContents.loadURL('about:blank')
  }

  private restoreDiscardedTab(entry: TabEntry): void {
    if (!entry.discarded) return
    const url = entry.url
    entry.discarded = false
    entry.discarding = false
    entry.loading = true
    this.broadcast()
    if (url) void entry.view.webContents.loadURL(url)
  }

  close(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return

    if (this.splitId && (id === this.splitId || id === this.activeId)) {
      this.closeSplit()
    }

    this.closedTabs.push({
      url: isNewTab(entry.url) ? DEFAULT_NEW_TAB_URL : entry.url,
      title: entry.title?.trim() || entry.url
    })
    if (this.closedTabs.length > 12) this.closedTabs.shift()
    this.window.refreshClosedTabs()

    const index = this.order.indexOf(id)
    this.order.splice(index, 1)
    this.entries.delete(id)

    this.window.detachTabView(entry.view)
    entry.view.webContents.close()

    if (this.activeId === id) {
      this.activeId = null
      const nextId = this.order[Math.min(index, this.order.length - 1)]
      if (nextId) {
        this.activate(nextId)
      } else {
        // Closing the last tab closes the window instead of reopening a blank tab.
        this.window.window.close()
        return
      }
    }
    this.broadcast()
  }

  reorder(ids: string[]): void {
    const known = ids.filter((id) => this.entries.has(id))
    const missing = this.order.filter((id) => !known.includes(id))
    this.order = [...known, ...missing]
    this.normalizeOrder()
    this.broadcast()
  }

  pinToggle(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    entry.pinned = !entry.pinned
    this.normalizeOrder()
    this.broadcast()
  }

  /** Discard a tab on demand, independent of the Memory Saver setting. */
  discard(id: string): void {
    const entry = this.entries.get(id)
    if (!entry || entry.discarded) return
    this.discardTab(entry)
    this.broadcast()
  }

  duplicate(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    this.create(isNewTab(entry.url) ? {} : { url: entry.url, active: true })
  }

  goBack(): void {
    const wc = this.activeWebContents()
    if (wc && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
  }

  goForward(): void {
    const wc = this.activeWebContents()
    if (wc && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
  }

  /** Reload a specific tab when an id is given, otherwise the active tab. */
  reload(id?: string): void {
    if (id) {
      const entry = this.entries.get(id)
      if (!entry) return
      if (entry.discarded) this.restoreDiscardedTab(entry)
      else entry.view.webContents.reload()
      return
    }
    this.activeWebContents()?.reload()
  }

  reloadIgnoringCache(): void {
    this.activeWebContents()?.reloadIgnoringCache()
  }

  /** Refresh every open page, e.g. after an explicit theme-mode change. */
  reloadAll(): void {
    // Start pages derive their colors from the URL, so reloading the old URL
    // would preserve the previous theme. Rebuild them and reload other pages.
    this.refreshStartPages()
    for (const entry of this.entries.values()) {
      if (!isNewTab(entry.url) && !entry.view.webContents.isDestroyed()) {
        entry.view.webContents.reload()
      }
    }
  }

  /** Rebuild any start-page tabs with the current engine and incognito state. */
  refreshStartPages(): void {
    for (const entry of this.entries.values()) {
      if (isNewTab(entry.url) && !entry.view.webContents.isDestroyed()) {
        void entry.view.webContents.loadURL(this.startUrl())
      }
    }
  }

  stop(): void {
    this.activeWebContents()?.stop()
  }

  navigate(url: string): void {
    if (url.startsWith(SETTINGS_URL)) {
      openSettingsWindow(undefined, this.window.profile)
      return
    }
    if (url.startsWith(EXTENSIONS_URL)) {
      this.create({ url: EXTENSIONS_URL, active: true })
      return
    }
    const wc = this.activeWebContents()
    if (!wc) return
    const entry = this.entries.get(this.activeId ?? '') ?? null
    if (isNewTab(url)) {
      const target = this.startUrl()
      if (entry) this.syncInternalFavicon(entry, target)
      void wc.loadURL(target)
      return
    }
    if (entry) this.syncInternalFavicon(entry, url)
    const trimmedUrl = url.trimStart()
    const lowerUrl = trimmedUrl.toLowerCase()
    if (lowerUrl.startsWith('javascript:')) {
      let code = trimmedUrl.slice('javascript:'.length)
      try {
        code = decodeURIComponent(code)
      } catch {
        // Leave malformed escapes untouched; executeJavaScript will report.
      }
      void wc.executeJavaScript(code, true).catch(() => undefined)
      return
    }
    // Block dangerous schemes that must not be navigated/executed from URL input.
    if (lowerUrl.startsWith('vbscript:') || lowerUrl.startsWith('data:')) {
      return
    }
    void wc.loadURL(url)
  }

  findInPage(query: string, forward = true): void {
    this.activeWebContents()?.findInPage(query, { forward })
  }

  stopFindInPage(): void {
    this.activeWebContents()?.stopFindInPage('clearSelection')
  }

  zoomIn(): void {
    const wc = this.activeWebContents()
    if (!wc) return
    const current = wc.getZoomFactor()
    wc.setZoomFactor(Math.min(current + 0.1, 5.0))
  }

  zoomOut(): void {
    const wc = this.activeWebContents()
    if (!wc) return
    const current = wc.getZoomFactor()
    wc.setZoomFactor(Math.max(current - 0.1, 0.25))
  }

  zoomReset(): void {
    this.activeWebContents()?.setZoomFactor(1.0)
  }

  print(): void {
    this.activeWebContents()?.print()
  }

  async printToPdf(): Promise<Buffer | null> {
    const wc = this.activeWebContents()
    if (!wc) return null
    return wc.printToPDF({})
  }

  get isActiveLoading(): boolean {
    return this.entries.get(this.activeId ?? '')?.loading ?? false
  }

  reopenLastClosed(): void {
    // Delegate so the Recently Closed menu is rebuilt with fresh indices after the pop.
    this.reopenClosedTab()
  }

  reopenClosedTab(index?: number): void {
    const entry =
      index === undefined
        ? this.closedTabs.pop()
        : this.closedTabs.splice(Math.max(0, Math.min(index, this.closedTabs.length - 1)), 1)[0]
    if (entry) this.create({ url: entry.url, active: true })
    this.window.refreshClosedTabs()
  }

  getClosedTabs(): { url: string; title: string }[] {
    return this.closedTabs.map((entry) => ({ url: entry.url, title: entry.title }))
  }

  toggleDevTools(): void {
    const wc = this.activeWebContents()
    if (!wc) return
    if (wc.isDevToolsOpened()) {
      wc.closeDevTools()
    } else {
      // Dock DevTools to the right of the page. Chromium then crops the page
      // viewport instead of drawing DevTools on top of it or detaching it.
      wc.openDevTools({ mode: 'right' })
    }
  }

  activateNth(n: number): void {
    const index = Math.min(Math.max(n, 1), this.order.length) - 1
    const id = this.order[index]
    if (id) this.activate(id)
  }

  activateNext(): void {
    if (this.order.length === 0) return
    const current = this.activeId ? this.order.indexOf(this.activeId) : -1
    this.activate(this.order[(current + 1) % this.order.length])
  }

  activatePrevious(): void {
    if (this.order.length === 0) return
    const current = this.activeId ? this.order.indexOf(this.activeId) : 0
    this.activate(this.order[(current - 1 + this.order.length) % this.order.length])
  }

  muteToggle(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    entry.muted = !entry.muted
    entry.view.webContents.setAudioMuted(entry.muted)
    this.broadcast()
  }

  closeOthers(id: string): void {
    for (const otherId of [...this.order]) {
      if (otherId !== id) this.close(otherId)
    }
  }

  closeToRight(id: string): void {
    const index = this.order.indexOf(id)
    if (index === -1) return
    for (const otherId of this.order.slice(index + 1)) this.close(otherId)
  }

  /** Resolve the internal start page for this window's profile. */
  private startUrl(): string {
    const appearance = startPageAppearance(
      this.window.profile,
      nativeTheme.shouldUseDarkColors,
      this.window.isIncognito
    )
    const devServerUrl = process.env['ELECTRON_RENDERER_URL']
    if (devServerUrl) {
      const query = startPageQuery(this.window.searchEngine, this.window.isIncognito, appearance)
      return `${devServerUrl}/start.html?${query.toString()}`
    }
    return startPageUrl(this.window.searchEngine, this.window.isIncognito, appearance)
  }

  private extensionsUrl(): string {
    const devServerUrl = process.env['ELECTRON_RENDERER_URL']
    if (devServerUrl) return `${devServerUrl.replace(/\/$/, '')}/extensions.html`
    return EXTENSIONS_URL
  }

  /** Pinned tabs always win the leftmost block, in their relative order. */
  private normalizeOrder(): void {
    const pinned = this.order.filter((id) => this.entries.get(id)?.pinned ?? false)
    const rest = this.order.filter((id) => !pinned.includes(id))
    this.order = [...pinned, ...rest]
  }

  private openExternalUrl(url: string): void {
    if (!/^https?:\/\//i.test(url)) return
    this.create({ url })
  }

  private wireEvents(entry: TabEntry): void {
    const wc = entry.view.webContents

    // window.open and target=_blank become new tabs instead of new windows.
    wc.setWindowOpenHandler(({ url }) => {
      if (url.startsWith(SETTINGS_URL)) {
        openSettingsWindow(undefined, this.window.profile)
        return { action: 'deny' }
      }
      this.create({ url })
      return { action: 'deny' }
    })

    wc.addListener('will-navigate', (event, url) => {
      if (url.startsWith(SETTINGS_URL)) {
        event.preventDefault()
        openSettingsWindow(undefined, this.window.profile)
        return
      }
      if (isInternalUrl(url)) {
        event.preventDefault()
        this.create({ url })
      }
    })

    // Links clicked inside this tab's DevTools should open as Voyager tabs.
    wc.on('devtools-open-url', (_event, url) => {
      this.openExternalUrl(url)
    })
    wc.on('devtools-opened', () => {
      const devtools = wc.devToolsWebContents
      if (!devtools) return
      devtools.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//i.test(url)) this.create({ url })
        return { action: 'deny' }
      })
      devtools.on('will-navigate', (event, url) => {
        if (!/^https?:\/\//i.test(url)) return
        event.preventDefault()
        this.create({ url })
      })
    })

    // Extension popups behave like Chrome's toolbar popups: any click in page
    // content dismisses them, including the new-tab page behind the toolbar.
    wc.on('input-event', (_event, input) => {
      if (input.type === 'mouseDown' || input.type === 'contextMenu') {
        this.window.closeExtensionPanel()
      }
    })

    // Browser shortcuts keep working while the page itself has focus.
    wc.on('before-input-event', (event, input) => {
      this.handleBeforeInput(event, input)
    })

    wc.on('page-title-updated', () => {
      if (entry.discarding || entry.discarded) return
      const newTitle = wc.getTitle()
      entry.title = newTitle
      const profileId = this.window.profile
      if (entry.url.startsWith('http') && !isNewTab(entry.url) && !this.window.isIncognito) {
        // A title change is not a visit. Only rename an entry that is already in history;
        // recording here would resurrect URLs the user deleted or cleared while the tab
        // stayed open. Real navigations are recorded by did-navigate / did-navigate-in-page.
        if (updateHistoryTitle(profileId, entry.url, newTitle)) {
          try {
            this.window.sendToChrome(
              IpcChannels.HistoryStateChanged,
              currentHistoryState(profileId)
            )
          } catch {
            // Ignore.
          }
        }
      }
      this.broadcast()
    })
    wc.on('page-favicon-updated', (_event, favicons) => {
      if (entry.discarding || entry.discarded) return
      this.syncInternalFavicon(entry, entry.url)
      if (!isVoyagerInternalUrl(entry.url)) entry.favicon = favicons[0] ?? null
      this.broadcast()
    })
    wc.on('did-start-loading', () => {
      if (entry.discarding) return
      entry.loading = true
      this.broadcast()
    })
    wc.on('did-stop-loading', () => {
      if (entry.discarding) {
        entry.discarding = false
        entry.loading = false
        this.broadcast()
        return
      }
      entry.loading = false
      this.broadcast()
    })
    wc.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
      if (!isMainFrame || isInPlace) return
      resetContentBlockingPage(wc.id, this.window.profile, url)
    })
    wc.on('did-navigate', (_event, url) => {
      if (entry.discarding || (entry.discarded && url === 'about:blank')) return
      entry.url = url
      this.syncInternalFavicon(entry, url)
      trackContentBlockingPage(wc.id, this.window.profile, url)
      this.maybePromptStoreInstall(entry, url)
      // Record history for main frame navigations to real pages.
      if (!isNewTab(url) && url.startsWith('http') && !this.window.isIncognito) {
        try {
          const profileId = this.window.profile
          recordVisit(profileId, { url, title: wc.getTitle() || entry.title || url })
          this.window.sendToChrome(IpcChannels.HistoryStateChanged, currentHistoryState(profileId))
        } catch {
          // Ignore history write failures; navigation should not be blocked.
        }
      }
      this.broadcast()
    })
    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) {
        if (entry.discarding || (entry.discarded && url === 'about:blank')) return
        entry.url = url
        this.syncInternalFavicon(entry, url)
        trackContentBlockingPage(wc.id, this.window.profile, url)
        this.maybePromptStoreInstall(entry, url)
        if (!isNewTab(url) && url.startsWith('http') && !this.window.isIncognito) {
          try {
            const profileId = this.window.profile
            recordVisit(profileId, { url, title: entry.title || url })
            this.window.sendToChrome(
              IpcChannels.HistoryStateChanged,
              currentHistoryState(profileId)
            )
          } catch {
            /* ignore */
          }
        }
        this.broadcast()
      }
    })
    wc.on('did-fail-load', (_event, _code, _description, url, isMainFrame) => {
      if (isMainFrame) {
        entry.url = url
        this.syncInternalFavicon(entry, url)
        trackContentBlockingPage(wc.id, this.window.profile, url)
      }
      this.broadcast()
    })
    wc.on('destroyed', () => {
      clearContentBlockingPage(wc.id)
    })
    wc.on('render-process-gone', () => {
      entry.crashed = true
      this.broadcast()
    })
    wc.on('media-started-playing', () => {
      entry.hasAudio = true
      this.broadcast()
    })
    wc.on('media-paused', () => {
      entry.hasAudio = false
      this.broadcast()
    })
  }

  private broadcast(): void {
    if (this.window.window.isDestroyed()) return
    this.onStateChanged(this.snapshot())
  }

  private handleBeforeInput(event: Electron.Event, input: Input): void {
    if (input.type !== 'keyDown') return
    const matched = matchShortcut(
      {
        key: input.key,
        code: input.code,
        meta: input.meta,
        ctrl: input.control,
        shift: input.shift,
        alt: input.alt
      },
      process.platform
    )
    if (!matched) return
    if (!this.canHandleShortcut(matched.action)) return
    event.preventDefault()
    this.performShortcut(matched.action, matched.index)
  }

  private canHandleShortcut(action: BrowserAction): boolean {
    if (action === 'stop') return this.isActiveLoading
    if (action === 'back') {
      return this.activeWebContents()?.navigationHistory.canGoBack() ?? false
    }
    if (action === 'forward') {
      return this.activeWebContents()?.navigationHistory.canGoForward() ?? false
    }
    return true
  }

  private performShortcut(action: BrowserAction, index?: number): void {
    switch (action) {
      case 'new-tab':
        this.create()
        break
      case 'close-tab':
        if (this.activeId) this.close(this.activeId)
        break
      case 'reopen-tab':
        this.reopenLastClosed()
        break
      case 'next-tab':
        this.activateNext()
        break
      case 'prev-tab':
        this.activatePrevious()
        break
      case 'select-tab-n':
        this.activateNth(index ?? 1)
        break
      case 'select-tab-last':
        this.activateNth(this.order.length)
        break
      case 'focus-omnibox':
        this.window.focusOmnibox()
        break
      case 'find-in-page':
        this.window.sendToChrome(IpcChannels.UiFindInPage)
        break
      case 'open-tab-search':
        this.window.sendToChrome(IpcChannels.UiOpenTabSearch)
        break
      case 'reload':
        this.reload()
        break
      case 'force-reload':
        this.reloadIgnoringCache()
        break
      case 'stop':
        this.stop()
        break
      case 'back':
        this.goBack()
        break
      case 'forward':
        this.goForward()
        break
      case 'toggle-bookmarks-bar':
        this.window.toggleBookmarksBar()
        break
      case 'bookmark-page':
        this.window.bookmarkActivePage()
        break
      case 'open-bookmarks-manager':
        this.window.sendToChrome(IpcChannels.UiOpenBookmarksManager)
        break
      case 'open-history':
        this.window.sendToChrome(IpcChannels.UiOpenHistory)
        break
      case 'open-downloads':
        this.window.sendToChrome(IpcChannels.UiOpenDownloads)
        break
      case 'open-settings':
        openSettingsWindow(undefined, this.window.profile)
        break
      case 'dev-tools':
        this.toggleDevTools()
        break
    }
  }

  private activeWebContents(): WebContents | null {
    if (this.activeId === null) return null
    const contents = this.entries.get(this.activeId)?.view.webContents
    if (!contents || contents.isDestroyed()) return null
    return contents
  }
}
