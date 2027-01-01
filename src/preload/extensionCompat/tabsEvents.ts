import type { ExtensionTabsEventDetails } from '../../shared/extensionTabEvents'
import type { ExtensionListener, ExtensionObject } from './types'

/**
 * Self-contained main-world installer for `chrome.tabs` events and constants.
 */
export const installTabsEvents = function installTabsEvents(): void {
  const self = installTabsEvents as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome) {
    if (self.attempts < 500) setTimeout(installTabsEvents, 10)
    return
  }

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
    const tabsListeners = new Map<string, Set<ExtensionListener>>()
    const canonicalTabsEvent = (name: string): string =>
      name === 'onZoomChanged' ? 'onZoomChange' : name
    const makeTabsEvent = (name: string) => {
      const key = canonicalTabsEvent(name)
      return {
        addListener(listener: ExtensionListener): void {
          let set = tabsListeners.get(key)
          if (!set) {
            set = new Set()
            tabsListeners.set(key, set)
          }
          set.add(listener)
        },
        removeListener(listener: ExtensionListener): void {
          tabsListeners.get(key)?.delete(listener)
        },
        hasListener(listener: ExtensionListener): boolean {
          return tabsListeners.get(key)?.has(listener) ?? false
        }
      }
    }
    const eventNames = [
      'onActivated',
      'onAttached',
      'onCreated',
      'onDetached',
      'onHighlighted',
      'onMoved',
      'onRemoved',
      'onReplaced',
      'onUpdated',
      'onZoomChange',
      'onZoomChanged'
    ]
    for (const name of eventNames) define(tabs, name, makeTabsEvent(name))
    define(tabs, 'MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND', 2)
    define(tabs, 'SPLIT_VIEW_ID_NONE', -1)
    define(tabs, 'TAB_ID_NONE', -1)
    define(tabs, 'TAB_INDEX_NONE', -1)
    Object.defineProperty(globalThis, '__voyagerTabsEventDispatch', {
      value: (details: ExtensionTabsEventDetails): void => {
        const listeners = tabsListeners.get(canonicalTabsEvent(details.event))
        if (!listeners) return
        for (const listener of [...listeners]) {
          try {
            listener(...details.args)
          } catch {
            // A broken extension listener must not break Voyager or other extensions.
          }
        }
      },
      configurable: true
    })
    if (!chrome.tabs) define(chrome, 'tabs', tabs)
  } catch (error) {
    console.warn('[voyager] Could not install chrome.tabs events:', error)
  }
}
