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
const urlIndexes = new WeakMap<HistoryStore, Map<string, HistoryEntry>>()
const historyVersions = new Map<string, number>()

function bumpHistoryVersion(profileId: string): void {
  historyVersions.set(profileId, (historyVersions.get(profileId) ?? 0) + 1)
}

export function getHistoryVersion(profileId: string): number {
  return historyVersions.get(profileId) ?? 0
}

function rememberHistory(store: HistoryStore, entries: HistoryEntry[]): HistoryState {
  const state: HistoryState = { entries }
  snapshots.set(store, state)
  const index = new Map<string, HistoryEntry>()
  for (const entry of entries) {
    if (!index.has(entry.url)) index.set(entry.url, entry)
  }
  urlIndexes.set(store, index)
  return state
}

function urlIndexFor(profileId: string): Map<string, HistoryEntry> {
  const store = storesFor(profileId).history
  let index = urlIndexes.get(store)
  if (!index) {
    historySnapshot(profileId)
    index = urlIndexes.get(store) ?? new Map<string, HistoryEntry>()
  }
  return index
}

function insertNewestFirst(entries: HistoryEntry[], entry: HistoryEntry): void {
  if (entries.length === 0 || entry.visitedAt >= entries[0].visitedAt) {
    entries.unshift(entry)
    return
  }
  let low = 0
  let high = entries.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (entries[mid].visitedAt > entry.visitedAt) low = mid + 1
    else high = mid
  }
  entries.splice(low, 0, entry)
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
  const state = historySnapshot(profileId)
  return { entries: [...state.entries] }
}

export function recordVisit(
  profileId: string,
  input: { url: string; title: string }
): HistoryEntry {
  const store = storesFor(profileId).history
  const entries = historySnapshot(profileId).entries
  const url = input.url
  const title = input.title || url
  const indexMap = urlIndexFor(profileId)
  const existing = indexMap.get(url)

  if (existing) {
    const idx = entries.indexOf(existing)
    existing.visitCount += 1
    existing.visitedAt = Date.now()
    existing.title = title
    if (idx > 0) {
      entries.splice(idx, 1)
      insertNewestFirst(entries, existing)
    } else if (idx === 0 && entries.length > 1 && existing.visitedAt < entries[1].visitedAt) {
      // Clock moved backward or a future timestamp exists ahead; keep order valid.
      entries.splice(0, 1)
      insertNewestFirst(entries, existing)
    } else if (idx < 0) {
      insertNewestFirst(entries, existing)
    }
    store.set('entries', entries)
    bumpHistoryVersion(profileId)
    return existing
  }

  const entry: HistoryEntry = {
    id: randomUUID(),
    url,
    title,
    visitedAt: Date.now(),
    visitCount: 1
  }
  indexMap.set(entry.url, entry)
  // Insert by timestamp so out-of-order clocks do not corrupt the cached sort.
  if (entries.length === 0 || entry.visitedAt >= entries[0].visitedAt) {
    entries.unshift(entry)
    store.set('entries', entries)
  } else {
    insertNewestFirst(entries, entry)
    store.set('entries', entries)
  }
  bumpHistoryVersion(profileId)
  return entry
}

export function removeHistory(profileId: string, id: string): void {
  const store = storesFor(profileId).history
  const entries = historySnapshot(profileId).entries
  const next = entries.filter((item) => item.id !== id)
  if (next.length === entries.length) return
  store.set('entries', next)
  rememberHistory(store, next)
  bumpHistoryVersion(profileId)
}

export function clearHistory(profileId: string): void {
  const store = storesFor(profileId).history
  if (historySnapshot(profileId).entries.length === 0) {
    store.set('entries', [])
    return
  }
  store.set('entries', [])
  rememberHistory(store, [])
  bumpHistoryVersion(profileId)
}

export function clearHistoryProfileCache(profileId: string): void {
  historyVersions.delete(profileId)
}

export function updateHistoryTitle(profileId: string, url: string, title: string): boolean {
  const nextTitle = title.trim()
  if (!url || !nextTitle) return false
  const store = storesFor(profileId).history
  historySnapshot(profileId)
  const existing = urlIndexFor(profileId).get(url)
  if (!existing || existing.title === nextTitle) return false
  existing.title = nextTitle
  store.set('entries', historySnapshot(profileId).entries)
  bumpHistoryVersion(profileId)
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
