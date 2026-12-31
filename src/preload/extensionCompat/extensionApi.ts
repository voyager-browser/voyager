import type {
  ExtensionApiEventPayload,
  ExtensionApiMethodDefinition,
  ExtensionApiNode,
  ExtensionApiCallRequest
} from '../../shared/extensionApi'
import type {
  ExtensionEventLike,
  ExtensionFunction,
  ExtensionListener,
  ExtensionObject
} from './types'

/**
 * Generic bridge for emulated Chrome APIs that Electron does not implement.
 * This named function expression is serialized by `contextBridge.executeInMainWorld`,
 * so it must not close over anything outside its own body.
 */
export const installExtensionApi = function installExtensionApi(
  schema: Record<string, ExtensionApiNode>
): void {
  const self = installExtensionApi as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome || typeof chrome !== 'object') {
    if (self.attempts < 500) setTimeout(() => installExtensionApi(schema), 10)
    return
  }

  const asFunction = (value: unknown): ExtensionFunction | undefined =>
    typeof value === 'function' ? (value as ExtensionFunction) : undefined
  const define = (target: unknown, key: string, value: unknown): void => {
    const obj = target as Record<string, unknown>
    try {
      Object.defineProperty(obj, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true
      })
    } catch {
      try {
        obj[key] = value
      } catch {
        // A frozen binding cannot accept an emulated member.
      }
    }
  }

  const browser =
    globals.browser && typeof globals.browser === 'object'
      ? (globals.browser as ExtensionObject)
      : {}
  if (!globals.browser) define(globalThis, 'browser', browser)

  const listeners = new Map<string, Set<ExtensionListener>>()
  const events = new Map<string, ExtensionEventLike>()
  const bridgedListenerIds = new WeakMap<ExtensionListener, string>()
  let nextListenerId = 0
  const eventKey = (path: string[], event: string): string => `${path.join('.')}.${event}`
  const makeEvent = (key: string, bridged = false, rules = false): ExtensionEventLike => {
    let event = events.get(key)
    if (event) return event
    const registered = new Set<ExtensionListener>()
    listeners.set(key, registered)
    const notify = (method: string, args: unknown[]): void => {
      if (!bridged) return
      void makeMethod(key.split('.'), method, undefined)(...args)
    }
    const listenerId = (listener: ExtensionListener): string | undefined => {
      if (typeof listener !== 'function') return undefined
      let id = bridgedListenerIds.get(listener)
      if (!id) {
        id = `${key}:${++nextListenerId}`
        bridgedListenerIds.set(listener, id)
      }
      return id
    }
    event = {
      addListener(listener: ExtensionListener, ...options: unknown[]): void {
        if (typeof listener !== 'function') return
        registered.add(listener)
        if (bridged) {
          const id = listenerId(listener)
          if (id) notify('addListener', [id, ...options])
        }
      },
      removeListener(listener: ExtensionListener): void {
        registered.delete(listener)
        if (bridged) {
          const id = listenerId(listener)
          if (id) notify('removeListener', [id])
        }
      },
      hasListener(listener: ExtensionListener): boolean {
        const local = typeof listener === 'function' && registered.has(listener)
        if (bridged) {
          const id = listenerId(listener)
          if (id) notify('hasListener', [id])
        }
        return local
      },
      hasListeners(): boolean {
        if (bridged) notify('hasListeners', [])
        return registered.size > 0
      }
    }
    if (rules) {
      const path = key.split('.')
      define(event, 'addRules', makeMethod(path, 'addRules', undefined))
      define(event, 'removeRules', makeMethod(path, 'removeRules', undefined))
      define(event, 'getRules', makeMethod(path, 'getRules', { fallback: [] }))
    }
    events.set(key, event)
    return event
  }

  Object.defineProperty(globalThis, '__voyagerExtensionApiEventDispatch', {
    value: (payload: ExtensionApiEventPayload | undefined): void => {
      if (!payload || !Array.isArray(payload.path)) return
      const registered = listeners.get(eventKey(payload.path, payload.event))
      if (!registered) return
      const args = Array.isArray(payload.args) ? payload.args : []
      for (const listener of [...registered]) {
        try {
          listener(...args)
        } catch {
          // A broken extension listener must not break Voyager or other extensions.
        }
      }
    },
    configurable: true
  })

  const setLastError = (message: string): void => {
    const runtime = (chrome.runtime ?? {}) as ExtensionObject
    define(runtime, 'lastError', { message })
    if (!chrome.runtime) define(chrome, 'runtime', runtime)
    const extension = chrome.extension
    if (extension && typeof extension === 'object') {
      define(extension, 'lastError', { message })
    }
  }
  const clearLastError = (): void => {
    const runtime = chrome.runtime as ExtensionObject | undefined
    if (!runtime) return
    try {
      delete runtime.lastError
    } catch {
      // Some native bindings do not expose a deletable lastError field.
    }
  }

  const callBridge = asFunction(globals.__voyagerExtensionApiCall)
  const makeMethod =
    (path: string[], method: string, definition?: ExtensionApiMethodDefinition) =>
    (...args: unknown[]): unknown => {
      clearLastError()
      const callback = args.find((value): value is ExtensionFunction => typeof value === 'function')
      const fallback = definition?.fallback
      if (definition?.synchronous) {
        if (callback) callback(fallback)
        return fallback
      }
      const payload: ExtensionApiCallRequest = {
        path,
        method,
        args: args.filter((value) => typeof value !== 'function')
      }
      const invoke = callBridge ? callBridge(payload) : undefined
      const result = Promise.resolve(invoke)
        .then((value) => {
          if (value === null || value === undefined) return fallback
          return value
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error)
          setLastError(message)
          return fallback
        })
      if (callback) void result.then(callback, () => callback(fallback))
      return result
    }

  const installNode = (root: ExtensionObject, path: string[], node: ExtensionApiNode): void => {
    let current = root
    for (const segment of path) {
      if (!current[segment] || typeof current[segment] !== 'object') {
        define(current, segment, {})
      }
      current = current[segment] as ExtensionObject
    }
    const fullPath = [...path]
    const preserve = node.preserveNative === true
    const fill = (key: string): boolean => !preserve || typeof current[key] === 'undefined'
    for (const [method, definition] of Object.entries(node.methods ?? {})) {
      if (definition.force || fill(method)) {
        define(current, method, makeMethod(fullPath, method, definition))
      }
    }
    for (const event of node.events ?? []) {
      if (fill(event)) define(current, event, makeEvent(eventKey(fullPath, event)))
    }
    for (const event of node.bridgedEvents ?? []) {
      if (fill(event)) define(current, event, makeEvent(eventKey(fullPath, event), true))
    }
    for (const event of node.ruleEvents ?? []) {
      if (fill(event)) define(current, event, makeEvent(eventKey(fullPath, event), false, true))
    }
    for (const name of node.constructors ?? []) {
      if (!fill(name)) continue
      define(current, name, function (value?: unknown) {
        return value && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : {}
      })
    }
    for (const [key, value] of Object.entries(node.constants ?? {})) {
      if (fill(key)) define(current, key, value)
    }
    for (const [key, child] of Object.entries(node.properties ?? {})) {
      installNode(root, [...fullPath, key], {
        ...child,
        preserveNative: child.preserveNative ?? preserve
      })
    }
  }

  for (const [name, node] of Object.entries(schema)) {
    installNode(chrome, [name], node)
    installNode(browser, [name], node)
  }

  // Native Electron APIs still need to be reachable through `browser`.
  // Chromium bindings are not always enumerable, so copy the known native
  // namespaces explicitly before falling back to structural mirroring.
  const nativeNamespaces = [
    'action',
    'browserAction',
    'pageAction',
    'permissions',
    'privacy',
    'runtime',
    'scripting',
    'tabs',
    'webNavigation'
  ]
  for (const name of nativeNamespaces) {
    try {
      const value = chrome[name]
      if (value && typeof value === 'object' && browser[name] === undefined) {
        define(browser, name, value)
      }
    } catch {
      // A native binding may not be readable in every extension context.
    }
  }
  const seen = new WeakSet<object>()
  const mirror = (target: ExtensionObject, source: ExtensionObject): void => {
    if (!source || typeof source !== 'object' || seen.has(source)) return
    seen.add(source)
    for (const key of Object.keys(source)) {
      const value = source[key]
      if (target[key] === undefined) {
        define(target, key, value)
        continue
      }
      if (value && typeof value === 'object' && target[key] && typeof target[key] === 'object') {
        mirror(target[key] as ExtensionObject, value as ExtensionObject)
      }
    }
  }
  try {
    mirror(browser, chrome)
  } catch {
    // Native bindings can be opaque; schema APIs are already installed above.
  }
}
