'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { extractPrNumbers, isValidConventionalTitle, validateTitle } = require('./pr-title')

test('extracts a PR number from a real merge_group ref', () => {
  assert.deepEqual(extractPrNumbers('gh-readonly-queue/master/pr-337-6b0699f3e6af5d6f0f0e1d4e0b4e6f8a1c2d3e4f'), ['337'])
})

test('extracts multiple PR numbers from grouped refs', () => {
  assert.deepEqual(extractPrNumbers('gh-readonly-queue/master/pr-12-pr-34-abcdef'), ['12', '34'])
})

test('dedupes repeated PR numbers', () => {
  assert.deepEqual(extractPrNumbers('pr-99-pr-99-abcdef'), ['99'])
})

test('returns no PR numbers when ref has none', () => {
  assert.deepEqual(extractPrNumbers('gh-readonly-queue/master/something-else'), [])
  assert.deepEqual(extractPrNumbers(''), [])
  assert.deepEqual(extractPrNumbers(undefined), [])
})

test('accepts conventional commit titles used by the PR title action', () => {
  const valid = [
    'feat: add thing',
    'fix(scope): patch bug',
    'docs(readme): update docs',
    'perf: speed up thing',
    'ci: adjust workflow',
    'refactor!: change api',
    'feat(scope)!: breaking change',
    'chore(deps): bump deps'
  ]
  for (const title of valid) {
    assert.equal(isValidConventionalTitle(title), true, title)
  }
})

test('rejects titles that are not conventional commits', () => {
  const invalid = [
    'Update stuff',
    'feat add thing',
    'feat:',
    'feat:   ',
    'unknown: add thing',
    'fix(scope) add thing',
    'feat(scope):',
    'Fix: capitalize wrong type'
  ]
  for (const title of invalid) {
    assert.equal(isValidConventionalTitle(title), false, title)
  }
})

test('validateTitle reports success and failure', () => {
  assert.deepEqual(validateTitle('fix: ok', '337'), { ok: true, message: 'PR #337 title is valid: fix: ok' })
  assert.deepEqual(validateTitle('bad title', '337'), {
    ok: false,
    message: 'Invalid conventional commit title for PR #337: bad title'
  })
})
