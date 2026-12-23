/** A single restored tab. */
export interface SessionTabRecord {
  url: string
  title: string
  pinned: boolean
}

/** Persisted state for one browser window. */
export interface SessionWindowRecord {
  id: string
  tabs: SessionTabRecord[]
  activeIndex: number
}

/** Shape persisted on disk for the last session. */
export interface SessionShape {
  windows: SessionWindowRecord[]
  /** @deprecated Legacy single-window format kept for migration reads. */
  tabs?: SessionTabRecord[]
  /** @deprecated Legacy single-window format kept for migration reads. */
  activeIndex?: number
}

function isSessionTabRecord(value: unknown): value is SessionTabRecord {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.url === 'string' &&
    typeof record.title === 'string' &&
    typeof record.pinned === 'boolean'
  )
}

function isSessionWindowRecord(value: unknown): value is SessionWindowRecord {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    Array.isArray(record.tabs) &&
    record.tabs.every(isSessionTabRecord) &&
    typeof record.activeIndex === 'number'
  )
}

/**
 * Read window snapshots from the session store, migrating the legacy
 * single-window format (`tabs`/`activeIndex`) when present.
 */
export function readSessionWindows(snapshot: SessionShape): SessionWindowRecord[] {
  if (Array.isArray(snapshot.windows) && snapshot.windows.length > 0) {
    return snapshot.windows.filter(isSessionWindowRecord).map((window) => ({
      id: window.id,
      tabs: window.tabs.map((tab) => ({ url: tab.url, title: tab.title, pinned: tab.pinned })),
      activeIndex:
        Number.isFinite(window.activeIndex) && window.activeIndex >= 0
          ? Math.floor(window.activeIndex)
          : 0
    }))
  }

  const legacyTabs = Array.isArray(snapshot.tabs) ? snapshot.tabs.filter(isSessionTabRecord) : []
  if (legacyTabs.length === 0) return []

  const legacyIndex =
    typeof snapshot.activeIndex === 'number' && Number.isFinite(snapshot.activeIndex)
      ? Math.floor(snapshot.activeIndex)
      : 0
  return [
    {
      id: 'legacy-window',
      tabs: legacyTabs.map((tab) => ({ url: tab.url, title: tab.title, pinned: tab.pinned })),
      activeIndex: legacyIndex
    }
  ]
}

/** Persist only the normalized multi-window shape. */
export function writeSessionWindows(
  store: { set: <K extends keyof SessionShape>(key: K, value: SessionShape[K]) => void },
  windows: SessionWindowRecord[]
): void {
  store.set('windows', windows)
  // Clear legacy fields so an old-format store does not resurrect stale tabs.
  store.set('tabs', undefined)
  store.set('activeIndex', undefined)
}
