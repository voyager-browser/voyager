import { randomUUID } from 'node:crypto'
import type { HistoryEntry, HistoryState } from '../../shared/types'
import { storesFor } from '../store'

type HistoryStore = ReturnType<typeof storesFor>['history']

/**
 * Newest-first history snapshots, keyed by store instance.
 *
 * Navigation events ask for the history state far more often than the history
 * itself changes. Keeping the sorted array around avoids re-sorting and
 * re-copying the whole history on every visit or title update. A WeakMap keeps
 * a dropped and recreated profile from inheriting the deleted profile's cache.
 */
const snapshots = new WeakMap<HistoryStore, HistoryState>()

function rememberHistory(store: HistoryStore, entries: HistoryEntry[]): HistoryState {
  const state: HistoryState = { entries }
  snapshots.set(store, state)
  return state
}

function historySnapshot(profileId: string): HistoryState {
  const store = storesFor(profileId).history
  const cached = snapshots.get(store)
  if (cached) return cached

  // Older files may not be in newest-first order; normalize once per store.
  const entries = [...store.get('entries')].sort((a, b) => b.visitedAt - a.visitedAt)
  return rememberHistory(store, entries)
}

export function currentHistoryState(profileId: string): HistoryState {
  return historySnapshot(profileId)
}

export function recordVisit(
  profileId: string,
  input: { url: string; title: string }
): HistoryEntry {
  const store = storesFor(profileId).history
  const entries = historySnapshot(profileId).entries
  const url = input.url
  const title = input.title || url
  const index = entries.findIndex((item) => item.url === url)

  if (index !== -1) {
    const existing = entries[index]
    existing.visitCount += 1
    existing.visitedAt = Date.now()
    existing.title = title
    if (index > 0) {
      // Keep the cached array in newest-first order without a full sort.
      entries.splice(index, 1)
      entries.unshift(existing)
    }
    store.set('entries', entries)
    return existing
  }

  const entry: HistoryEntry = {
    id: randomUUID(),
    url,
    title,
    visitedAt: Date.now(),
    visitCount: 1
  }
  const next = [entry, ...entries]
  store.set('entries', next)
  rememberHistory(store, next)
  return entry
}

export function removeHistory(profileId: string, id: string): void {
  const store = storesFor(profileId).history
  const entries = historySnapshot(profileId).entries
  const next = entries.filter((item) => item.id !== id)
  store.set('entries', next)
  rememberHistory(store, next)
}

export function clearHistory(profileId: string): void {
  const store = storesFor(profileId).history
  store.set('entries', [])
  rememberHistory(store, [])
}

export function updateHistoryTitle(profileId: string, url: string, title: string): boolean {
  const nextTitle = title.trim()
  if (!url || !nextTitle) return false
  const store = storesFor(profileId).history
  const entries = historySnapshot(profileId).entries
  const existing = entries.find((entry) => entry.url === url)
  if (!existing || existing.title === nextTitle) return false
  existing.title = nextTitle
  store.set('entries', entries)
  return true
}

export function publishHistory(
  profileId: string,
  broadcast: (state: HistoryState) => void
): HistoryState {
  const state = currentHistoryState(profileId)
  broadcast(state)
  return state
}
