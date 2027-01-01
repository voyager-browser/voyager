import type { ExtensionWebNavigationDetails } from '../../shared/extensionNavigation'
import type { ExtensionFunction, ExtensionListener, ExtensionObject } from './types'

/**
 * Install the `chrome.webNavigation` shim in the main world. This named function
 * expression is serialized by `contextBridge.executeInMainWorld`, so it must not
 * close over anything outside its own body.
 */
export const installWebNavigation = function installWebNavigation(): void {
  const self = installWebNavigation as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome) {
    // Extension bindings can be injected after the preload runs.
    if (self.attempts < 500) setTimeout(installWebNavigation, 10)
    return
  }

  if (!chrome.webNavigation) {
    const listeners = new Map<string, Set<ExtensionListener>>()

    const makeEvent = (name: string) => ({
      addListener(listener: ExtensionListener): void {
        let set = listeners.get(name)
        if (!set) {
          set = new Set()
          listeners.set(name, set)
        }
        set.add(listener)
      },
      removeListener(listener: ExtensionListener): void {
        listeners.get(name)?.delete(listener)
      },
      hasListener(listener: ExtensionListener): boolean {
        return listeners.get(name)?.has(listener) ?? false
      }
    })

    const frameLookup =
      (value: null | never[]) =>
      (...args: unknown[]): Promise<null | never[]> => {
        const callback = typeof args[1] === 'function' ? (args[1] as ExtensionFunction) : undefined
        const result = Promise.resolve(value)
        if (callback) void result.then(callback)
        return result
      }

    try {
      Object.defineProperty(globalThis, '__voyagerWebNavDispatch', {
        value: (eventDetails: ExtensionWebNavigationDetails): void => {
          const set = listeners.get(eventDetails.event)
          if (!set) return
          for (const listener of [...set]) {
            try {
              listener(eventDetails)
            } catch {
              // A broken extension listener must not break Voyager or other extensions.
            }
          }
        },
        configurable: true
      })

      Object.defineProperty(chrome, 'webNavigation', {
        value: {
          onBeforeNavigate: makeEvent('onBeforeNavigate'),
          onCommitted: makeEvent('onCommitted'),
          onDOMContentLoaded: makeEvent('onDOMContentLoaded'),
          onCompleted: makeEvent('onCompleted'),
          onCreatedNavigationTarget: makeEvent('onCreatedNavigationTarget'),
          onErrorOccurred: makeEvent('onErrorOccurred'),
          onHistoryStateUpdated: makeEvent('onHistoryStateUpdated'),
          onReferenceFragmentUpdated: makeEvent('onReferenceFragmentUpdated'),
          onTabReplaced: makeEvent('onTabReplaced'),
          getFrame: frameLookup(null),
          getAllFrames: frameLookup([])
        },
        enumerable: true,
        configurable: true
      })
    } catch (error) {
      console.warn('[voyager] Could not install chrome.webNavigation shim:', error)
    }
  }
}
