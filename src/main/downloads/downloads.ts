import { randomUUID } from 'node:crypto'
import { shell, type DownloadItem as ElectronDownloadItem, type Session } from 'electron'
import type { DownloadItem, DownloadsState } from '../../shared/types'
import { getSettings, storesFor } from '../store'

const trackedSessions = new WeakSet<Session>()
const activeItems = new Map<string, ElectronDownloadItem>()
const activeDownloadScopes = new Map<string, { profileId: string; ephemeralKey?: string }>()
const ephemeralItems = new Map<string, DownloadItem[]>()
const retiredEphemeralKeys = new Set<string>()

type DownloadScope = {
  profileId: string
  /** In-memory key for incognito downloads. When set, nothing is persisted. */
  ephemeralKey?: string
}

function sameScope(a: DownloadScope | undefined, b: DownloadScope): boolean {
  return !!a && a.profileId === b.profileId && a.ephemeralKey === b.ephemeralKey
}

function isRetiredScope(scope: DownloadScope): boolean {
  return scope.ephemeralKey ? retiredEphemeralKeys.has(scope.ephemeralKey) : false
}

function readItems(scope: DownloadScope): DownloadItem[] {
  if (scope.ephemeralKey) return ephemeralItems.get(scope.ephemeralKey) ?? []
  return storesFor(scope.profileId).downloads.get('items')
}

function writeItems(scope: DownloadScope, items: DownloadItem[]): void {
  if (scope.ephemeralKey) {
    ephemeralItems.set(scope.ephemeralKey, items)
    return
  }
  storesFor(scope.profileId).downloads.set('items', items)
}

export function clearEphemeralDownloads(ephemeralKey: string): void {
  retiredEphemeralKeys.add(ephemeralKey)
  ephemeralItems.delete(ephemeralKey)
  for (const [id, scope] of activeDownloadScopes.entries()) {
    if (scope.ephemeralKey === ephemeralKey) {
      const item = activeItems.get(id)
      if (item) {
        try {
          item.cancel()
        } catch {
          // Ignore cancellation errors during ephemeral-session cleanup.
        }
      }
      activeItems.delete(id)
      activeDownloadScopes.delete(id)
    }
  }
}

export function currentDownloadsState(profileId: string, ephemeralKey?: string): DownloadsState {
  const items = readItems({ profileId, ephemeralKey })
  return {
    items: [...items].sort((a, b) => (b.startTime || 0) - (a.startTime || 0))
  }
}

export function upsertDownload(scope: DownloadScope, item: DownloadItem): void {
  const items = readItems(scope)
  const idx = items.findIndex((it) => it.id === item.id)
  if (idx === -1) {
    writeItems(scope, [item, ...items])
    return
  }
  const next = [...items]
  next[idx] = { ...next[idx], ...item }
  writeItems(scope, next)
}

export function clearDownloads(profileId: string, ephemeralKey?: string): void {
  writeItems({ profileId, ephemeralKey }, [])
}

export function publishDownloads(
  profileId: string,
  broadcast: (_state: DownloadsState) => void,
  ephemeralKey?: string
): DownloadsState {
  const state = currentDownloadsState(profileId, ephemeralKey)
  broadcast(state)
  return state
}

function scopeForActiveItem(id: string): DownloadScope | undefined {
  return activeDownloadScopes.get(id)
}

function updatePaused(id: string, paused: boolean): void {
  const scope = scopeForActiveItem(id)
  if (!scope) return
  const items = readItems(scope)
  const idx = items.findIndex((item) => item.id === id)
  if (idx === -1) return
  const next = [...items]
  next[idx] = { ...next[idx], paused }
  writeItems(scope, next)
}

export function pauseDownload(id: string): boolean {
  const item = activeItems.get(id)
  if (!item || item.isPaused() || item.getState() !== 'progressing') return false
  item.pause()
  updatePaused(id, true)
  return true
}

export function resumeDownload(id: string): boolean {
  const item = activeItems.get(id)
  if (!item || !item.isPaused() || !item.canResume()) return false
  item.resume()
  updatePaused(id, false)
  return true
}

export function cancelDownload(id: string): boolean {
  const item = activeItems.get(id)
  if (!item) return false
  item.cancel()
  return true
}

export function removeDownload(profileId: string, id: string, ephemeralKey?: string): boolean {
  const scope = { profileId, ephemeralKey }
  const activeScope = activeDownloadScopes.get(id)
  const item = activeItems.get(id)
  if (item && sameScope(activeScope, scope)) {
    item.cancel()
    activeItems.delete(id)
    activeDownloadScopes.delete(id)
  }
  const items = readItems(scope)
  writeItems(
    scope,
    items.filter((entry) => entry.id !== id)
  )
  return true
}

export function downloadUrl(
  profileId: string,
  id: string,
  ephemeralKey?: string
): string | undefined {
  return readItems({ profileId, ephemeralKey }).find((entry) => entry.id === id)?.url
}

export function downloadPath(
  profileId: string,
  id: string,
  ephemeralKey?: string
): string | undefined {
  return readItems({ profileId, ephemeralKey }).find((entry) => entry.id === id)?.path
}

export function openDownloadFolder(profileId: string, id: string, ephemeralKey?: string): boolean {
  const path = downloadPath(profileId, id, ephemeralKey)
  if (!path) return false
  shell.showItemInFolder(path)
  return true
}

function openWhenDone(profileId: string, item: ElectronDownloadItem): void {
  if (getSettings(profileId, 'openDownloadsWhenDone', false) !== true) return
  const path = item.getSavePath()
  if (path) void shell.openPath(path)
}

function snapshotDownload(
  id: string,
  item: ElectronDownloadItem,
  startTime: number,
  state: DownloadItem['state'],
  options: { paused: boolean; endTime?: number }
): DownloadItem {
  return {
    id,
    url: item.getURL(),
    filename: item.getFilename(),
    receivedBytes: item.getReceivedBytes(),
    totalBytes: item.getTotalBytes(),
    state,
    paused: options.paused,
    startTime,
    endTime: options.endTime,
    path: item.getSavePath() || undefined
  }
}

export function attachDownloadsTracking(
  session: Session,
  profileId: string,
  broadcast: (state: DownloadsState) => void,
  options: { persist?: boolean; ephemeralKey?: string } = {}
): void {
  if (trackedSessions.has(session)) return
  trackedSessions.add(session)
  if (options.persist === false && !options.ephemeralKey) {
    // Incognito downloads need an ephemeral scope key; without one, avoid
    // persisting to the owner profile.
    return
  }
  const ephemeralKey = options.persist === false ? options.ephemeralKey : undefined
  const scope: DownloadScope = { profileId, ephemeralKey }

  session.on('will-download', (_event, item) => {
    if (isRetiredScope(scope)) return
    const id = randomUUID()
    const startTime = Date.now()
    const download = snapshotDownload(id, item, startTime, 'progressing', { paused: false })
    activeItems.set(id, item)
    activeDownloadScopes.set(id, scope)
    upsertDownload(scope, download)
    broadcast(currentDownloadsState(profileId, ephemeralKey))

    item.on('updated', () => {
      if (isRetiredScope(scope)) return
      upsertDownload(
        scope,
        snapshotDownload(id, item, startTime, 'progressing', { paused: item.isPaused() })
      )
      broadcast(currentDownloadsState(profileId, ephemeralKey))
    })

    item.on('done', (_doneEvent, state) => {
      if (isRetiredScope(scope)) {
        activeItems.delete(id)
        activeDownloadScopes.delete(id)
        return
      }
      activeItems.delete(id)
      activeDownloadScopes.delete(id)
      upsertDownload(
        scope,
        snapshotDownload(
          id,
          item,
          startTime,
          state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted',
          { paused: false, endTime: Date.now() }
        )
      )
      broadcast(currentDownloadsState(profileId, ephemeralKey))
      if (state === 'completed') openWhenDone(profileId, item)
    })
  })
}
