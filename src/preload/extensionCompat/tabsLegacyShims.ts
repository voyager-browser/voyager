import type { ExtensionFunction, ExtensionObject } from './types'

/**
 * Self-contained main-world installer for legacy `chrome.tabs` methods that
 * Electron does not provide natively.
 */
export const installTabsLegacyShims = function installTabsLegacyShims(): void {
  const self = installTabsLegacyShims as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome) {
    if (self.attempts < 500) setTimeout(installTabsLegacyShims, 10)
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

  try {
    const tabs = (chrome.tabs ?? {}) as ExtensionObject
    const nativeTabs = tabs
    const scripting = chrome.scripting as ExtensionObject | undefined
    const setLastError = (message: string): void => {
      const runtime = (chrome.runtime ?? {}) as ExtensionObject
      define(runtime, 'lastError', { message })
      if (!chrome.runtime) define(chrome, 'runtime', runtime)
    }
    const scriptingTarget = (tabId: number): { tabId: number } => ({ tabId })
    const normalizeScriptingInjection = (
      details: Record<string, unknown>,
      kind: 'script' | 'css'
    ): Record<string, unknown> => {
      const normalized = { ...details }
      if (typeof normalized.file === 'string') {
        normalized.files = [normalized.file]
        delete normalized.file
      }
      if (typeof normalized.code === 'string') {
        if (kind === 'script') {
          // String-code injection is intentionally unsupported in the MV3 compat path.
          delete normalized.code
        } else {
          normalized.css = normalized.code
          delete normalized.code
        }
      }
      return normalized
    }
    const optionalCallback = (...values: unknown[]): ExtensionFunction | undefined =>
      values.find((value): value is ExtensionFunction => typeof value === 'function')
    const resolveDetails = (
      tabIdOrDetails: unknown,
      detailsOrCallback?: unknown
    ): { tabId: number | undefined; details: Record<string, unknown> } => {
      const tabId = typeof tabIdOrDetails === 'number' ? tabIdOrDetails : undefined
      const details =
        typeof tabIdOrDetails === 'object' && tabIdOrDetails !== null
          ? (tabIdOrDetails as Record<string, unknown>)
          : typeof detailsOrCallback === 'object' && detailsOrCallback !== null
            ? (detailsOrCallback as Record<string, unknown>)
            : {}
      return { tabId, details }
    }

    if (typeof nativeTabs.sendMessage !== 'function') {
      define(tabs, 'sendMessage', (...args: unknown[]): Promise<undefined> => {
        const callback = optionalCallback(args[2], args[3])
        setLastError('chrome.tabs.sendMessage is not available in this build.')
        const result = Promise.resolve(undefined)
        if (callback) void result.then(callback)
        return result
      })
    }
    if (typeof nativeTabs.connect !== 'function') {
      define(tabs, 'connect', (): never => {
        throw new Error('chrome.tabs.connect is not supported by Electron.')
      })
    }
    if (typeof nativeTabs.executeScript !== 'function') {
      define(
        tabs,
        'executeScript',
        (
          tabIdOrDetails: unknown,
          detailsOrCallback?: unknown,
          maybeCallback?: unknown
        ): Promise<unknown> => {
          const callback = optionalCallback(detailsOrCallback, maybeCallback)
          const { tabId, details } = resolveDetails(tabIdOrDetails, detailsOrCallback)
          const executeScript = asFunction(scripting?.executeScript)
          if (tabId === undefined || !executeScript) {
            setLastError('chrome.tabs.executeScript requires chrome.scripting in this build.')
            const result = Promise.resolve(undefined)
            if (callback) void result.then(callback)
            return result
          }
          const result = Promise.resolve(
            executeScript({
              target: scriptingTarget(tabId),
              ...normalizeScriptingInjection(details, 'script')
            })
          ).then((injections: unknown) => {
            const first = (injections as ExtensionObject[] | undefined)?.[0]
            return first?.result
          })
          if (callback) void result.then(callback)
          return result
        }
      )
    }
    const insertCSS = asFunction(scripting?.insertCSS)
    if (typeof nativeTabs.insertCSS !== 'function') {
      define(
        tabs,
        'insertCSS',
        (
          tabIdOrDetails: unknown,
          detailsOrCallback?: unknown,
          maybeCallback?: unknown
        ): Promise<void> => {
          const callback = optionalCallback(detailsOrCallback, maybeCallback)
          const { tabId, details } = resolveDetails(tabIdOrDetails, detailsOrCallback)
          if (tabId === undefined || !insertCSS) {
            setLastError('chrome.tabs.insertCSS requires chrome.scripting in this build.')
            const result = Promise.resolve()
            if (callback) void result.then(callback)
            return result
          }
          const result = Promise.resolve(
            insertCSS({
              target: scriptingTarget(tabId),
              ...normalizeScriptingInjection(details, 'css')
            })
          ).then(() => undefined)
          if (callback) void result.then(callback)
          return result
        }
      )
    }
    const removeCSS = asFunction(scripting?.removeCSS)
    if (typeof nativeTabs.removeCSS !== 'function') {
      define(
        tabs,
        'removeCSS',
        (
          tabIdOrDetails: unknown,
          detailsOrCallback?: unknown,
          maybeCallback?: unknown
        ): Promise<void> => {
          const callback = optionalCallback(detailsOrCallback, maybeCallback)
          const { tabId, details } = resolveDetails(tabIdOrDetails, detailsOrCallback)
          if (tabId === undefined || !removeCSS) {
            setLastError('chrome.tabs.removeCSS requires chrome.scripting in this build.')
            const result = Promise.resolve()
            if (callback) void result.then(callback)
            return result
          }
          const result = Promise.resolve(
            removeCSS({
              target: scriptingTarget(tabId),
              ...normalizeScriptingInjection(details, 'css')
            })
          ).then(() => undefined)
          if (callback) void result.then(callback)
          return result
        }
      )
    }
    if (!chrome.tabs) define(chrome, 'tabs', tabs)
  } catch (error) {
    console.warn('[voyager] Could not install chrome.tabs shim:', error)
  }
}
