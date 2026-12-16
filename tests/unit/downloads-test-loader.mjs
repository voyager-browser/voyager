const electronStub = `
export const shell = { showItemInFolder() {}, openPath: async () => '' }
export const session = {}
export class BrowserWindow {}
`
const storeStub = `
const g = globalThis
if (!g.__downloadTestStores) g.__downloadTestStores = new Map()
const stores = g.__downloadTestStores
function makeStore() {
  const data = { items: [] }
  return {
    get(key) { return data[key] },
    set(key, value) { data[key] = value },
    update(key, fn) { data[key] = fn(data[key]) },
  }
}
export function storesFor(profileId) {
  if (!stores.has(profileId)) {
    stores.set(profileId, { downloads: makeStore(), history: makeStore(), permissions: makeStore(), settings: makeStore(), session: makeStore(), bookmarks: makeStore(), autofill: makeStore() })
  }
  return stores.get(profileId)
}
export function getSettings(_profileId, _key, fallback) { return fallback }
export function __resetStores() { stores.clear() }
`

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'electron') {
    return { url: 'data:text/javascript,' + encodeURIComponent(electronStub), shortCircuit: true }
  }
  if (
    specifier === '../store' ||
    specifier === '../../store' ||
    specifier.endsWith('/store/index.ts') ||
    specifier.endsWith('/main/store')
  ) {
    return { url: 'data:text/javascript,' + encodeURIComponent(storeStub), shortCircuit: true }
  }
  return nextResolve(specifier, context)
}
