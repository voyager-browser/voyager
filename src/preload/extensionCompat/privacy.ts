import type {
  ExtensionFunction,
  ExtensionListener,
  ExtensionObject,
  ExtensionPrivacyDetails
} from './types'

/**
 * Self-contained main-world installer for `chrome.privacy.services.passwordSavingEnabled`.
 */
export const installPrivacy = function installPrivacy(): void {
  const self = installPrivacy as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome) {
    if (self.attempts < 500) setTimeout(installPrivacy, 10)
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

  const privacyGet = asFunction(globals.__voyagerExtensionPrivacyGet)
  const privacySet = asFunction(globals.__voyagerExtensionPrivacySet)
  if (privacyGet && privacySet) {
    try {
      const privacyListeners = new Set<ExtensionListener>()
      const emitPrivacy = (details: ExtensionPrivacyDetails): void => {
        for (const listener of [...privacyListeners]) {
          try {
            listener(details)
          } catch {
            // A broken extension listener must not break other listeners.
          }
        }
      }
      Object.defineProperty(globalThis, '__voyagerExtensionPrivacyChangeDispatch', {
        value: (payload: { key?: string; value?: unknown } | undefined): void => {
          if (payload?.key !== 'passwordSavingEnabled') return
          emitPrivacy({
            value: payload.value !== false,
            levelOfControl:
              payload.value === false
                ? 'controlled_by_this_extension'
                : 'controllable_by_this_extension'
          })
        },
        configurable: true
      })

      const setting = {
        get: (...args: unknown[]): Promise<ExtensionPrivacyDetails> => {
          const callback =
            typeof args[1] === 'function' ? (args[1] as ExtensionFunction) : undefined
          const result = Promise.resolve(privacyGet('passwordSavingEnabled')).then(
            (value: unknown) => ({
              value: value !== false,
              levelOfControl:
                value === false ? 'controlled_by_this_extension' : 'controllable_by_this_extension'
            })
          )
          if (callback) void result.then(callback)
          return result
        },
        set: (details?: { value?: unknown }, callback?: () => void): Promise<void> => {
          const value = details?.value === true
          const result = Promise.resolve(privacySet('passwordSavingEnabled', value)).then(
            (granted: unknown) => {
              const runtime = (chrome.runtime ?? {}) as ExtensionObject
              if (granted === true) {
                try {
                  delete runtime.lastError
                } catch {
                  // Some bindings do not allow deleting their error field.
                }
              } else {
                define(runtime, 'lastError', {
                  message: 'Voyager did not allow this privacy setting change.'
                })
              }
            }
          )
          if (typeof callback === 'function') void result.then(callback)
          return result
        },
        onChange: {
          addListener(listener: ExtensionListener): void {
            privacyListeners.add(listener)
          },
          removeListener(listener: ExtensionListener): void {
            privacyListeners.delete(listener)
          },
          hasListener(listener: ExtensionListener): boolean {
            return privacyListeners.has(listener)
          }
        }
      }
      const privacy = (chrome.privacy ?? {}) as ExtensionObject
      const services = (privacy.services ?? {}) as ExtensionObject
      if (define(services, 'passwordSavingEnabled', setting) && !privacy.services) {
        define(privacy, 'services', services)
      }
      if (!chrome.privacy) define(chrome, 'privacy', privacy)
    } catch (error) {
      console.warn('[voyager] Could not install chrome.privacy shim:', error)
    }
  }
}
