import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { register } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const loaderPath = resolve(dirname(fileURLToPath(import.meta.url)), './downloads-test-loader.mjs')
register(pathToFileURL(loaderPath))

const downloads = await import('../../src/main/downloads/downloads.ts')

function createFakeSession() {
  const listeners = new Map()
  return {
    listeners,
    on(event, handler) {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
    },
  }
}

function createFakeItem(overrides = {}) {
  const handlers = new Map()
  let cancelled = false
  const item = {
    cancelled,
    getURL: () => overrides.url ?? 'https://example.com/file.zip',
    getFilename: () => overrides.filename ?? 'file.zip',
    getReceivedBytes: () => overrides.receivedBytes ?? 10,
    getTotalBytes: () => overrides.totalBytes ?? 100,
    getSavePath: () => overrides.savePath ?? '/tmp/file.zip',
    isPaused: () => overrides.paused ?? false,
    canResume: () => true,
    pause() {},
    resume() {},
    cancel() {
      cancelled = true
      item.cancelled = true
      item.cancelCalls = (item.cancelCalls ?? 0) + 1
    },
    cancelCalls: 0,
    on(event, handler) {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
    },
    emit(event, ...args) {
      for (const handler of handlers.get(event) ?? []) handler(...args)
    },
  }
  return item
}

function startDownload(session, profileId, overrides = {}) {
  const broadcastStates = []
  downloads.attachDownloadsTracking(session, profileId, (state) => {
    broadcastStates.push(JSON.parse(JSON.stringify(state)))
  })
  const item = createFakeItem(overrides)
  const willDownload = session.listeners.get('will-download') ?? []
  assert.equal(willDownload.length > 0, true)
  willDownload.at(-1)({}, item)
  const state = downloads.currentDownloadsState(profileId)
  const id = state.items[0].id
  return { item, id, broadcastStates }
}

beforeEach(() => {
  downloads.__resetDownloadsForTest()
  globalThis.__downloadTestStores?.clear()
})

test('clear cancels an active download and ignores late updated/done events', () => {
  const session = createFakeSession()
  const { item, id } = startDownload(session, 'p1')

  downloads.clearDownloads('p1')

  assert.equal(item.cancelCalls, 1)
  assert.deepEqual(downloads.currentDownloadsState('p1').items, [])

  item.emit('updated')
  item.emit('done', {}, 'completed')

  assert.deepEqual(downloads.currentDownloadsState('p1').items, [])
  const internal = downloads.__getDownloadsTestState()
  assert.equal(internal.activeItems.has(id), false)
  assert.equal(internal.suppressedDownloadIds.has(id), false)
})

test('remove cancels an active download and ignores late updated/done events', () => {
  const session = createFakeSession()
  const { item, id } = startDownload(session, 'p1')

  const removed = downloads.removeDownload('p1', id)

  assert.equal(removed, true)
  assert.equal(item.cancelCalls, 1)
  assert.deepEqual(downloads.currentDownloadsState('p1').items, [])

  item.emit('updated')
  item.emit('done', {}, 'interrupted')

  assert.deepEqual(downloads.currentDownloadsState('p1').items, [])
  const internal = downloads.__getDownloadsTestState()
  assert.equal(internal.activeItems.has(id), false)
})

test('clearing one profile does not cancel another profile active download', () => {
  const sessionA = createFakeSession()
  const sessionB = createFakeSession()
  const a = startDownload(sessionA, 'p1', { filename: 'a.zip' })
  const b = startDownload(sessionB, 'p2', { filename: 'b.zip' })

  downloads.clearDownloads('p1')

  assert.equal(a.item.cancelCalls, 1)
  assert.equal(b.item.cancelCalls, 0)
  assert.deepEqual(downloads.currentDownloadsState('p1').items, [])
  assert.equal(downloads.currentDownloadsState('p2').items.length, 1)

  b.item.emit('updated')
  b.item.emit('done', {}, 'completed')

  const p2 = downloads.currentDownloadsState('p2').items
  assert.equal(p2.length, 1)
  assert.equal(p2[0].id, b.id)
  assert.equal(p2[0].state, 'completed')
  assert.equal(downloads.currentDownloadsState('p1').items.length, 0)
})
