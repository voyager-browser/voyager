import type {
  ExtensionFunction,
  ExtensionListener,
  ExtensionObject,
  ExtensionPortLike
} from './types'

/**
 * Self-contained main-world installer for `chrome.runtime.connectNative` and
 * `chrome.runtime.sendNativeMessage`.
 */
export const installNativeMessaging = function installNativeMessaging(): void {
  const self = installNativeMessaging as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome) {
    if (self.attempts < 500) setTimeout(installNativeMessaging, 10)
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

  const nativeConnect = asFunction(globals.__voyagerExtensionNativeConnect)
  const nativePost = asFunction(globals.__voyagerExtensionNativePost)
  const nativeDisconnect = asFunction(globals.__voyagerExtensionNativeDisconnect)
  const nativeSend = asFunction(globals.__voyagerExtensionNativeSend)
  if (nativeConnect && nativePost && nativeDisconnect && nativeSend) {
    try {
      const portRecords = new Map<
        string,
        { message: Set<ExtensionListener>; disconnect: Set<() => void> }
      >()
      const emit = (listeners: Set<ExtensionListener>, argument?: unknown): void => {
        for (const listener of [...listeners]) {
          try {
            listener(argument)
          } catch {
            // One bad extension listener must not break the native port.
          }
        }
      }

      Object.defineProperty(globalThis, '__voyagerExtensionNativeMessage', {
        value: (payload: { portId?: string; message?: unknown } | undefined): void => {
          const record = payload?.portId ? portRecords.get(payload.portId) : undefined
          if (record) emit(record.message, payload?.message)
        },
        configurable: true
      })
      Object.defineProperty(globalThis, '__voyagerExtensionNativeDisconnectDispatch', {
        value: (payload: { portId?: string } | undefined): void => {
          const portId = payload?.portId
          if (!portId) return
          const record = portRecords.get(portId)
          if (!record) return
          portRecords.delete(portId)
          emit(record.disconnect)
        },
        configurable: true
      })

      const makeEvent = (listeners: Set<ExtensionListener>) => ({
        addListener(listener: ExtensionListener): void {
          listeners.add(listener)
        },
        removeListener(listener: ExtensionListener): void {
          listeners.delete(listener)
        },
        hasListener(listener: ExtensionListener): boolean {
          return listeners.has(listener)
        }
      })
      const makePortId = (): string => {
        if (typeof globalThis.crypto?.randomUUID === 'function') {
          return globalThis.crypto.randomUUID()
        }
        const bytes = new Uint8Array(16)
        globalThis.crypto.getRandomValues(bytes)
        return `port-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
      }

      const runtime = (chrome.runtime ?? {}) as ExtensionObject
      define(runtime, 'connectNative', (hostName: string): ExtensionPortLike => {
        const portId = makePortId()
        const record: {
          message: Set<ExtensionListener>
          disconnect: Set<() => void>
        } = { message: new Set(), disconnect: new Set() }
        portRecords.set(portId, record)
        void Promise.resolve(nativeConnect(hostName, portId)).then((result: unknown) => {
          if (typeof result !== 'string') {
            portRecords.delete(portId)
            emit(record.disconnect)
          }
        })
        return {
          name: hostName,
          onMessage: makeEvent(record.message),
          onDisconnect: makeEvent(record.disconnect),
          postMessage(message: unknown): void {
            void nativePost(portId, message)
          },
          disconnect(): void {
            portRecords.delete(portId)
            void nativeDisconnect(portId)
          }
        }
      })
      define(
        runtime,
        'sendNativeMessage',
        (hostName: string, message: unknown, callback?: ExtensionFunction): Promise<unknown> => {
          const result = Promise.resolve(nativeSend(hostName, message))
          if (callback) void result.then(callback)
          return result
        }
      )
      if (!chrome.runtime) define(chrome, 'runtime', runtime)
    } catch (error) {
      console.warn('[voyager] Could not install native messaging shim:', error)
    }
  }
}
