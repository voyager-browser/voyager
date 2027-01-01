import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isBlockedHostname } from '../../src/shared/content-blocking.ts'

const blocked = new Set(['example.com', 'analytics.example.net'])

test('matches the exact blocked domain', () => {
  assert.equal(isBlockedHostname(blocked, 'example.com'), true)
})

test('matches subdomains at any depth', () => {
  assert.equal(isBlockedHostname(blocked, 'ads.example.com'), true)
  assert.equal(isBlockedHostname(blocked, 'a.b.analytics.example.net'), true)
})

test('does not match a domain that only ends with the same text', () => {
  assert.equal(isBlockedHostname(blocked, 'notexample.com'), false)
  assert.equal(isBlockedHostname(blocked, 'example.com.evil.test'), false)
})

test('ignores case and a trailing root dot', () => {
  assert.equal(isBlockedHostname(blocked, 'ADS.Example.COM'), true)
  assert.equal(isBlockedHostname(blocked, 'example.com.'), true)
})

test('rejects empty and unblocked hosts', () => {
  assert.equal(isBlockedHostname(blocked, ''), false)
  assert.equal(isBlockedHostname(blocked, '.'), false)
  assert.equal(isBlockedHostname(blocked, 'localhost'), false)
  assert.equal(isBlockedHostname(new Set(), 'example.com'), false)
})
