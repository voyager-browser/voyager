import type { ExtensionFunction, ExtensionObject, ExtensionPermissionsDetails } from './types'

/**
 * Self-contained main-world installer for options pages, action popups, and
 * `chrome.permissions`.
 */
export const installRuntimeActions = function installRuntimeActions(): void {
  const self = installRuntimeActions as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome) {
    if (self.attempts < 500) setTimeout(installRuntimeActions, 10)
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

  const openOptionsPage = asFunction(globals.__voyagerExtensionOpenOptionsPage)
  if (openOptionsPage) {
    try {
      const runtime = (chrome.runtime ?? {}) as ExtensionObject
      const open = (callback?: ExtensionFunction): Promise<boolean> => {
        const result = Promise.resolve(openOptionsPage()).then((opened) => opened === true)
        if (callback) void result.then(callback)
        return result
      }
      if (define(runtime, 'openOptionsPage', open) && !chrome.runtime) {
        define(chrome, 'runtime', runtime)
      }
    } catch (error) {
      console.warn('[voyager] Could not install chrome.runtime.openOptionsPage shim:', error)
    }
  }

  const openPopup = asFunction(globals.__voyagerExtensionOpenPopup)
  if (openPopup) {
    try {
      const open = (detailsOrCallback?: unknown, maybeCallback?: unknown): Promise<boolean> => {
        const callback =
          typeof detailsOrCallback === 'function'
            ? (detailsOrCallback as ExtensionFunction)
            : typeof maybeCallback === 'function'
              ? (maybeCallback as ExtensionFunction)
              : undefined
        const result = Promise.resolve(openPopup()).then((opened: unknown) => opened === true)
        if (callback) void result.then(callback)
        return result
      }
      const action = (chrome.action ?? {}) as ExtensionObject
      if (define(action, 'openPopup', open) && !chrome.action) define(chrome, 'action', action)
      const browserAction = (chrome.browserAction ?? {}) as ExtensionObject
      if (define(browserAction, 'openPopup', open) && !chrome.browserAction) {
        define(chrome, 'browserAction', browserAction)
      }
    } catch (error) {
      console.warn('[voyager] Could not install chrome.action.openPopup shim:', error)
    }
  }

  const permissionBridge = asFunction(globals.__voyagerExtensionPermissions)
  if (permissionBridge) {
    try {
      const permissions = (chrome.permissions ?? {}) as ExtensionObject
      const call =
        (mode: 'request' | 'contains' | 'getAll' | 'remove') =>
        (details?: ExtensionPermissionsDetails, callback?: ExtensionFunction): Promise<unknown> => {
          const input = details && typeof details === 'object' ? details : {}
          const result = Promise.resolve(permissionBridge({ ...input, mode }))
          if (typeof callback === 'function') void result.then(callback)
          return result
        }
      define(permissions, 'request', call('request'))
      define(permissions, 'contains', call('contains'))
      define(permissions, 'getAll', call('getAll'))
      define(permissions, 'remove', call('remove'))
      if (!chrome.permissions) define(chrome, 'permissions', permissions)
    } catch (error) {
      console.warn('[voyager] Could not install chrome.permissions shim:', error)
    }
  }
}
