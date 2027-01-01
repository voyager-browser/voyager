import type { ExtensionFunction, ExtensionObject, ExtensionTabsCreateDetails } from './types'

/**
 * Self-contained main-world installer for `chrome.tabs.create`.
 */
export const installTabsCreate = function installTabsCreate(): void {
  const self = installTabsCreate as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome) {
    if (self.attempts < 500) setTimeout(installTabsCreate, 10)
    return
  }

  const asFunction = (value: unknown): ExtensionFunction | undefined =>
    typeof value === 'function' ? (value as ExtensionFunction) : undefined
  const define = (target: unknown, key: string, value: unknown): boolean => {
    if (!target || (typeof target !== 'object' && typeof target !== 'function')) return false
    const obj = target as Record<string, unknown>
    try {
      Object.defineProperty(obj, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true
      })
      return true
    } catch {
      try {
        obj[key] = value
        return true
      } catch {
        return false
      }
    }
  }

  const createTab = asFunction(globals.__voyagerExtensionTabsCreate)
  if (createTab) {
    try {
      const tabs = (chrome.tabs ?? {}) as ExtensionObject
      const create = (
        details?: ExtensionTabsCreateDetails,
        callback?: ExtensionFunction
      ): Promise<unknown> => {
        const input = details && typeof details === 'object' ? details : {}
        const lookup = asFunction(globals.__voyagerExtensionTabsCall)
        const result = Promise.resolve(createTab(input)).then((id: unknown) => {
          const tabId = typeof id === 'number' ? id : 0
          const fallback = {
            id: tabId,
            url: typeof input.url === 'string' ? input.url : undefined
          }
          if (!lookup) return fallback
          return Promise.resolve(lookup({ operation: 'get', tabId })).then(
            (tab: unknown) => tab ?? fallback
          )
        })
        if (callback) void result.then(callback)
        return result
      }
      if (define(tabs, 'create', create) && !chrome.tabs) {
        define(chrome, 'tabs', tabs)
      }
    } catch (error) {
      console.warn('[voyager] Could not install chrome.tabs.create shim:', error)
    }
  }
}
