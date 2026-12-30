import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readSessionWindows, writeSessionWindows } from '../../src/main/store/session.ts'

const tab = (url, title = url, pinned = false) => ({ url, title, pinned })

test('reads and normalizes saved windows independently', () => {
  const windows = readSessionWindows({
    windows: [
      { id: 'a', tabs: [tab('https://a.test', 'A', true), tab('https://b.test')], activeIndex: 7 },
      { id: 'b', tabs: [tab('https://c.test')], activeIndex: -3 }
    ]
  })

  assert.deepEqual(windows, [
    { id: 'a', tabs: [tab('https://a.test', 'A', true), tab('https://b.test')], activeIndex: 7 },
    { id: 'b', tabs: [tab('https://c.test')], activeIndex: 0 }
  ])
})

test('migrates legacy single-window session data and drops malformed tabs', () => {
  const windows = readSessionWindows({
    windows: [],
    tabs: [tab('https://ok.test'), { url: 42, title: 'bad', pinned: false }],
    activeIndex: 1.9
  })

  assert.deepEqual(windows, [
    { id: 'legacy-window', tabs: [tab('https://ok.test')], activeIndex: 1 }
  ])
})

test('writing normalized windows clears legacy fields', () => {
  const written = []
  const store = {
    set(key, value) {
      written.push([key, value])
    }
  }
  const windows = [{ id: 'a', tabs: [tab('https://a.test')], activeIndex: 0 }]

  writeSessionWindows(store, windows)

  assert.deepEqual(written, [
    ['windows', windows],
    ['tabs', undefined],
    ['activeIndex', undefined]
  ])
})
