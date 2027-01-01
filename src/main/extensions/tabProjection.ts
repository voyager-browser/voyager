import type { BrowserState, TabState } from '../../shared/types'
import type { ExtensionTab, ExtensionTabsQueryInfo } from '../../shared/extensionTabs'
import type { WindowController } from '../window/WindowController'
import { activeWindow, allWindows } from '../window/windowRegistry'
import { markTabAccessed, pruneTabMetadata, tabMetadata, tabMutedInfo } from './tabMetadata'

export interface ExtensionTabEntry {
  window: WindowController
  state: BrowserState
  tab: TabState
  internalId: string
  webContentsId: number
}

export interface MutableExtensionTabEntry extends ExtensionTabEntry {
  webContentsId: number
}

/** Remember native ids while the window is alive for late shutdown callbacks. */
const windowIds = new WeakMap<WindowController, number>()

function extensionWindowIdFor(owner: WindowController): number {
  if (owner.window.isDestroyed()) return windowIds.get(owner) ?? 0
  try {
    const id = owner.window.id
    windowIds.set(owner, id)
    return id
  } catch {
    return windowIds.get(owner) ?? 0
  }
}

export function entriesForWindow(
  owner: WindowController,
  state: BrowserState
): MutableExtensionTabEntry[] {
  if (owner.window.isDestroyed()) return []
  const entries: MutableExtensionTabEntry[] = []
  for (const tab of state.tabs) {
    // A tab webContents can be destroyed between the snapshot and this map.
    const webContentsId = owner.tabs.webContentsIdForTab(tab.id)
    if (webContentsId === null) continue
    entries.push({
      window: owner,
      state,
      tab,
      internalId: tab.id,
      webContentsId
    })
  }
  return entries
}

/** Every tab in the profile that has a live tab webContents. */
export function extensionTabEntries(profileId: string): MutableExtensionTabEntry[] {
  const entries = allWindows()
    .filter((window) => window.profile === profileId && !window.window.isDestroyed())
    .flatMap((window) => {
      const state = window.tabs.snapshot()
      return entriesForWindow(window, state)
    })
  pruneTabMetadata(new Set(entries.map((entry) => entry.webContentsId)))
  return entries
}

/** Chrome uses -2 for "current window"; Voyager maps that to the sender's owner. */
export function extensionWindowId(
  owner: WindowController | null,
  requested?: number
): number | null {
  if (requested === undefined || requested === -2) return owner?.window.id ?? null
  if (requested === -1) return null
  return requested
}

export function asExtensionTab(entry: ExtensionTabEntry): ExtensionTab {
  const index = entry.state.tabs.findIndex((tab) => tab.id === entry.internalId)
  const active = entry.state.activeTabId === entry.internalId
  const metadata = tabMetadata(entry.webContentsId)
  if (active) markTabAccessed(entry.webContentsId)
  return {
    id: entry.webContentsId,
    index: Math.max(index, 0),
    windowId: extensionWindowIdFor(entry.window),
    active,
    pinned: entry.tab.pinned,
    muted: entry.tab.muted,
    mutedInfo: tabMutedInfo(entry.webContentsId, entry.tab.muted),
    highlighted: active,
    selected: active,
    discarded: entry.tab.discarded ?? false,
    autoDiscardable: metadata.autoDiscardable ?? true,
    audible: entry.tab.hasAudio ?? false,
    frozen: metadata.frozen ?? false,
    incognito: entry.window.isIncognito,
    groupId: metadata.groupId ?? -1,
    splitViewId: metadata.splitViewId ?? -1,
    status:
      (entry.tab.discarded ?? false) ? 'unloaded' : entry.tab.loading ? 'loading' : 'complete',
    url: entry.tab.url || undefined,
    title: entry.tab.title || undefined,
    favIconUrl: entry.tab.favicon ?? undefined,
    sessionId: `tab:${entry.webContentsId}`,
    ...metadata
  }
}

function extensionTabMatches(value: unknown, expected: unknown): boolean {
  if (expected === undefined) return true
  if (Array.isArray(expected)) return expected.includes(value)
  return expected === value
}

/** Match a Chrome-style `*` / `?` pattern without compiling a dynamic RegExp. */
function wildcardMatches(pattern: string, value: string): boolean {
  const singleChar = /[^\n\r\u2028\u2029]/
  let p = 0
  let v = 0
  let star = -1
  let resume = 0
  while (v < value.length) {
    if (p < pattern.length && pattern[p] === '*') {
      star = p
      resume = v
      p += 1
    } else if (
      p < pattern.length &&
      (pattern[p] === value[v] || (pattern[p] === '?' && singleChar.test(value[v])))
    ) {
      p += 1
      v += 1
    } else if (star !== -1 && singleChar.test(value[v])) {
      p = star + 1
      resume += 1
      v = resume
    } else {
      return false
    }
  }
  while (p < pattern.length && pattern[p] === '*') p += 1
  return p === pattern.length
}

function extensionPatternMatches(value: string | undefined, expected: string | string[]): boolean {
  if (value === undefined) return false
  const patterns = Array.isArray(expected) ? expected : [expected]
  return patterns.some(
    (pattern) => pattern === '<all_urls>' || value === pattern || wildcardMatches(pattern, value)
  )
}

export function queryExtensionTabs(
  entries: ExtensionTabEntry[],
  query: ExtensionTabsQueryInfo | undefined,
  owner: WindowController | null
): ExtensionTabEntry[] {
  if (!query) return entries
  const requestedWindowId = extensionWindowId(owner, query.windowId)
  const focused = activeWindow() ?? owner
  return entries.filter((entry) => {
    const tab = asExtensionTab(entry)
    if (!extensionTabMatches(tab.active, query.active)) return false
    if (!extensionTabMatches(tab.audible, query.audible)) return false
    if (!extensionTabMatches(tab.autoDiscardable, query.autoDiscardable)) return false
    if (!extensionTabMatches(tab.discarded, query.discarded)) return false
    if (!extensionTabMatches(tab.frozen, query.frozen)) return false
    if (!extensionTabMatches(tab.groupId, query.groupId)) return false
    if (!extensionTabMatches(tab.highlighted, query.highlighted)) return false
    if (!extensionTabMatches(tab.muted, query.muted)) return false
    if (!extensionTabMatches(tab.pinned, query.pinned)) return false
    if (!extensionTabMatches(tab.selected, query.selected)) return false
    if (!extensionTabMatches(tab.splitViewId, query.splitViewId)) return false
    if (!extensionTabMatches(tab.status, query.status)) return false
    if (!extensionTabMatches(tab.index, query.index)) return false
    if (query.windowId !== undefined && tab.windowId !== requestedWindowId) return false
    if (query.currentWindow && entry.window !== owner) return false
    if (query.lastFocusedWindow && entry.window !== focused) return false
    if (query.windowType !== undefined && !extensionTabMatches('normal', query.windowType)) {
      return false
    }
    if (query.url !== undefined && !extensionPatternMatches(tab.url, query.url)) return false
    if (query.title !== undefined && !extensionPatternMatches(tab.title, query.title)) {
      return false
    }
    return true
  })
}
