import type {
  ExtensionFunction,
  ExtensionListener,
  ExtensionObject,
  ExtensionPortLike
} from './types'

/**
 * Self-contained main-world installer that keeps long-lived Bitwarden runtime
 * ports stable across MV3 worker restarts.
 */
export const installResilientPorts = function installResilientPorts(): void {
  const self = installResilientPorts as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome) {
    if (self.attempts < 500) setTimeout(installResilientPorts, 10)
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

  // Bitwarden keeps long-lived runtime ports to its background for memory
  // storage and task scheduling. A persistent extension page (for example
  // popup.html opened in a tab) can outlive an MV3 worker restart, leaving the
  // page with a disconnected port and no way to recover. Keep the Port object
  // the extension holds stable and reconnect the underlying native port.
  try {
    const runtime = chrome.runtime as ExtensionObject | undefined
    const nativeConnect = asFunction(runtime?.connect)
    if (runtime && nativeConnect) {
      const reconnectPortNames = new Set([
        'local',
        'sync',
        'session',
        'browser-task-scheduler-port'
      ])
      const shouldReconnect = (name: string): boolean =>
        reconnectPortNames.has(name) || name.startsWith('session_')
      const emit = (listeners: Set<ExtensionListener>, argument?: unknown): void => {
        for (const listener of [...listeners]) {
          try {
            listener(argument)
          } catch {
            // One bad extension listener must not break the port.
          }
        }
      }
      const makePortEvent = (listeners: Set<ExtensionListener>) => ({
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

      define(runtime, 'connect', (...args: unknown[]): unknown => {
        const extensionId = typeof args[0] === 'string' ? args[0] : undefined
        const info = extensionId === undefined ? args[0] : args[1]
        const name = info && typeof info === 'object' ? (info as ExtensionObject).name : undefined
        if (typeof name !== 'string' || !shouldReconnect(name)) {
          return extensionId === undefined
            ? nativeConnect.call(runtime, ...(info === undefined ? [] : [info]))
            : nativeConnect.call(runtime, extensionId, info)
        }

        const messageListeners = new Set<ExtensionListener>()
        const disconnectListeners = new Set<ExtensionListener>()
        const queued: unknown[] = []
        let current: ExtensionPortLike | null = null
        let closed = false
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null
        let attempts = 0

        const callNative = (): unknown =>
          extensionId === undefined
            ? nativeConnect.call(runtime, ...(info === undefined ? [] : [info]))
            : nativeConnect.call(runtime, extensionId, info)
        const scheduleReconnect = (): void => {
          if (closed || reconnectTimer !== null) return
          const delay = Math.min(50 * 2 ** attempts, 1000)
          attempts += 1
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null
            open()
          }, delay)
        }
        function open(): void {
          if (closed) return
          let port: ExtensionPortLike
          try {
            port = callNative() as ExtensionPortLike
          } catch {
            scheduleReconnect()
            return
          }
          current = port
          attempts = 0
          port.onMessage.addListener((message: unknown) => emit(messageListeners, message))
          port.onDisconnect.addListener(() => {
            // Reading lastError suppresses Chromium's spurious "disconnected
            // port" warning while the worker is restarting.
            void (runtime as ExtensionObject).lastError
            if (current !== port || closed) return
            current = null
            // Reconnect silently; emitting disconnect would make callers treat
            // the proxy as dead even though it will reconnect.
            scheduleReconnect()
          })
          while (queued.length > 0) {
            const message = queued.shift()
            try {
              port.postMessage(message)
            } catch {
              queued.unshift(message)
              current = null
              scheduleReconnect()
              return
            }
          }
        }

        const proxy = {
          name,
          get sender(): unknown {
            return current?.sender
          },
          onMessage: makePortEvent(messageListeners),
          onDisconnect: makePortEvent(disconnectListeners),
          postMessage(message: unknown): void {
            if (closed) throw new Error('Attempting to use a disconnected port object')
            if (!current) {
              queued.push(message)
              scheduleReconnect()
              return
            }
            try {
              current.postMessage(message)
            } catch {
              queued.push(message)
              current = null
              scheduleReconnect()
            }
          },
          disconnect(): void {
            if (closed) return
            closed = true
            if (reconnectTimer !== null) {
              clearTimeout(reconnectTimer)
              reconnectTimer = null
            }
            const port = current
            current = null
            try {
              port?.disconnect()
            } catch {
              // The native end may already be gone.
            }
            // Chrome only fires onDisconnect on the other end, so do not emit
            // it when the extension page closes its own port.
          }
        }
        open()
        return proxy
      })

      const browser = globals.browser as ExtensionObject | undefined
      const browserRuntime = browser?.runtime as ExtensionObject | undefined
      if (browserRuntime && browserRuntime !== runtime) {
        define(browserRuntime, 'connect', runtime.connect)
      }
    }
  } catch (error) {
    console.warn('[voyager] Could not install resilient runtime port shim:', error)
  }
}
