'use strict'

// Keep in sync with @commitlint/config-conventional (commitlint.config.mjs).
const TYPES = [
  'build',
  'chore',
  'ci',
  'docs',
  'feat',
  'fix',
  'perf',
  'refactor',
  'revert',
  'style',
  'test'
]

function extractPrNumbers(headRef) {
  const matches = String(headRef ?? '').match(/pr-(\d+)/g) || []
  return [...new Set(matches.map((value) => value.slice(3)))]
}

function isValidConventionalTitle(title, types = TYPES) {
  const pattern = new RegExp(`^(${types.join('|')})(\\([^)]+\\))?!?: \\S.*$`)
  return pattern.test(String(title ?? ''))
}

function validateTitle(title, prNumber, types = TYPES) {
  if (!isValidConventionalTitle(title, types)) {
    return { ok: false, message: `Invalid conventional commit title for PR #${prNumber}: ${title}` }
  }
  return { ok: true, message: `PR #${prNumber} title is valid: ${title}` }
}

function main(argv) {
  const [command, ...args] = argv
  if (command === 'extract') {
    const numbers = extractPrNumbers(args[0] ?? '')
    process.stdout.write(numbers.join('\n'))
    return 0
  }
  if (command === 'validate') {
    const [title, prNumber] = args
    const result = validateTitle(title, prNumber)
    if (!result.ok) {
      console.error(result.message)
      return 1
    }
    console.log(result.message)
    return 0
  }
  console.error('Usage: pr-title.js <extract|validate> ...')
  return 1
}

module.exports = { TYPES, extractPrNumbers, isValidConventionalTitle, validateTitle, main }

if (require.main === module) {
  process.exit(main(process.argv.slice(2)))
}
