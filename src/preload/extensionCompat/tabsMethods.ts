import type { ExtensionFunction, ExtensionObject } from './types'

/**
 * Self-contained main-world installer for the IPC-backed `chrome.tabs` methods.
 */
export const installTabsMethods = function installTabsMethods(): void {
  const self = installTabsMethods as unknown as { attempts?: number }
  self.attempts = (self.attempts ?? 0) + 1
  const globals = globalThis as unknown as Record<string, unknown>
  const chrome = globals.chrome as ExtensionObject | undefined
  if (!chrome) {
    if (self.attempts < 500) setTimeout(installTabsMethods, 10)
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

  const tabsCall = asFunction(globals.__voyagerExtensionTabsCall)
  if (!tabsCall) return

  try {
    const tabs = (chrome.tabs ?? {}) as ExtensionObject
    const call = (
      payload: unknown,
      fallback: unknown,
      callback?: ExtensionFunction
    ): Promise<unknown> => {
      const result = Promise.resolve(tabsCall(payload)).then((value) =>
        value === null || value === undefined ? fallback : value
      )
      if (callback) void result.then(callback, () => callback(fallback))
      return result
    }
    const selectedTabId = (value: unknown): number | undefined =>
      typeof value === 'number' ? value : undefined
    const optionalCallback = (...values: unknown[]): ExtensionFunction | undefined =>
      values.find((value): value is ExtensionFunction => typeof value === 'function')
    const idList = (value: unknown): number[] =>
      Array.isArray(value)
        ? value.filter((id): id is number => typeof id === 'number')
        : typeof value === 'number'
          ? [value]
          : []

    const query = (queryInfoOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> => {
      const queryInfo = typeof queryInfoOrCallback === 'function' ? {} : (queryInfoOrCallback ?? {})
      const callback = optionalCallback(queryInfoOrCallback, maybeCallback)
      return call({ operation: 'query', queryInfo }, [], callback)
    }
    const get = (tabId: number, callback?: ExtensionFunction): Promise<unknown> =>
      call({ operation: 'get', tabId }, null, callback)
    const getCurrent = (callback?: ExtensionFunction): Promise<unknown> =>
      call({ operation: 'getCurrent' }, null, callback)
    const getSelected = (windowIdOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> =>
      call(
        { operation: 'getSelected', windowId: selectedTabId(windowIdOrCallback) },
        null,
        optionalCallback(windowIdOrCallback, maybeCallback)
      )
    const getAllInWindow = (
      windowIdOrCallback?: unknown,
      maybeCallback?: unknown
    ): Promise<unknown> =>
      call(
        { operation: 'getAllInWindow', windowId: selectedTabId(windowIdOrCallback) },
        [],
        optionalCallback(windowIdOrCallback, maybeCallback)
      )
    const remove = (tabIdOrIdsOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> =>
      call(
        { operation: 'remove', tabIds: idList(tabIdOrIdsOrCallback) },
        false,
        optionalCallback(tabIdOrIdsOrCallback, maybeCallback)
      )
    const update = (
      tabId: number,
      properties?: Record<string, unknown>,
      callback?: ExtensionFunction
    ): Promise<unknown> =>
      call({ operation: 'update', tabId, updateProperties: properties ?? {} }, null, callback)
    const move = (
      tabIdOrIds: unknown,
      properties?: Record<string, unknown>,
      callback?: ExtensionFunction
    ): Promise<unknown> =>
      call(
        {
          operation: 'move',
          tabIds: idList(tabIdOrIds),
          moveProperties: properties ?? {}
        },
        null,
        callback
      )
    const duplicate = (tabId: number, callback?: ExtensionFunction): Promise<unknown> =>
      call({ operation: 'duplicate', tabId }, null, callback)
    const reload = (
      tabIdOrCallback?: unknown,
      propertiesOrCallback?: unknown,
      maybeCallback?: unknown
    ): Promise<unknown> => {
      const callback = optionalCallback(tabIdOrCallback, propertiesOrCallback, maybeCallback)
      const properties =
        propertiesOrCallback && typeof propertiesOrCallback === 'object'
          ? (propertiesOrCallback as Record<string, unknown>)
          : {}
      return call(
        {
          operation: 'reload',
          tabId: selectedTabId(tabIdOrCallback),
          bypassCache: properties.bypassCache === true
        },
        false,
        callback
      )
    }
    const navigation =
      (operation: 'goBack' | 'goForward') =>
      (tabIdOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> =>
        call(
          { operation, tabId: selectedTabId(tabIdOrCallback) },
          false,
          optionalCallback(tabIdOrCallback, maybeCallback)
        )
    const getZoom = (tabIdOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> =>
      call(
        { operation: 'getZoom', tabId: selectedTabId(tabIdOrCallback) },
        null,
        optionalCallback(tabIdOrCallback, maybeCallback)
      )
    const setZoom = (
      tabIdOrZoom?: unknown,
      zoomOrCallback?: unknown,
      maybeCallback?: unknown
    ): Promise<unknown> => {
      const hasTabId = typeof tabIdOrZoom === 'number' && typeof zoomOrCallback === 'number'
      const zoom = typeof zoomOrCallback === 'number' ? zoomOrCallback : tabIdOrZoom
      return call(
        {
          operation: 'setZoom',
          tabId: hasTabId ? (tabIdOrZoom as number) : undefined,
          zoom: typeof zoom === 'number' ? zoom : undefined
        },
        false,
        optionalCallback(tabIdOrZoom, zoomOrCallback, maybeCallback)
      )
    }
    const getZoomSettings = (
      tabIdOrCallback?: unknown,
      maybeCallback?: unknown
    ): Promise<unknown> =>
      call(
        { operation: 'getZoomSettings', tabId: selectedTabId(tabIdOrCallback) },
        { defaultZoomFactor: 1, mode: 'automatic', scope: 'per-origin' },
        optionalCallback(tabIdOrCallback, maybeCallback)
      )
    const setZoomSettings = (
      tabIdOrSettings?: unknown,
      settingsOrCallback?: unknown,
      maybeCallback?: unknown
    ): Promise<unknown> => {
      const hasTabId =
        typeof tabIdOrSettings === 'number' &&
        typeof settingsOrCallback === 'object' &&
        settingsOrCallback !== null
      const zoomSettings = hasTabId ? settingsOrCallback : tabIdOrSettings
      return call(
        {
          operation: 'setZoomSettings',
          tabId: hasTabId ? (tabIdOrSettings as number) : undefined,
          zoomSettings:
            typeof zoomSettings === 'object' && zoomSettings !== null ? zoomSettings : {}
        },
        false,
        optionalCallback(tabIdOrSettings, settingsOrCallback, maybeCallback)
      )
    }
    const discard = (tabIdOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> =>
      call(
        { operation: 'discard', tabId: selectedTabId(tabIdOrCallback) },
        null,
        optionalCallback(tabIdOrCallback, maybeCallback)
      )
    const detectLanguage = (tabIdOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> =>
      call(
        { operation: 'detectLanguage', tabId: selectedTabId(tabIdOrCallback) },
        'und',
        optionalCallback(tabIdOrCallback, maybeCallback)
      )
    const captureVisibleTab = (
      windowIdOrOptionsOrCallback?: unknown,
      optionsOrCallback?: unknown,
      maybeCallback?: unknown
    ): Promise<unknown> => {
      const callback = optionalCallback(
        windowIdOrOptionsOrCallback,
        optionsOrCallback,
        maybeCallback
      )
      const windowId = selectedTabId(windowIdOrOptionsOrCallback)
      const firstOptions =
        windowIdOrOptionsOrCallback && typeof windowIdOrOptionsOrCallback === 'object'
          ? windowIdOrOptionsOrCallback
          : undefined
      const secondOptions =
        optionsOrCallback && typeof optionsOrCallback === 'object' ? optionsOrCallback : undefined
      return call(
        {
          operation: 'captureVisibleTab',
          windowId,
          imageDetails: (secondOptions ?? firstOptions) as Record<string, unknown> | undefined
        },
        '',
        callback
      )
    }
    const group = (optionsOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> => {
      const options: ExtensionObject =
        optionsOrCallback && typeof optionsOrCallback === 'object'
          ? (optionsOrCallback as ExtensionObject)
          : {}
      const createProperties = options.createProperties as ExtensionObject | undefined
      return call(
        {
          operation: 'group',
          tabIds: idList(options.tabIds),
          groupId: typeof options.groupId === 'number' ? options.groupId : undefined,
          windowId:
            typeof createProperties?.windowId === 'number' ? createProperties.windowId : undefined
        },
        -1,
        optionalCallback(optionsOrCallback, maybeCallback)
      )
    }
    const ungroup = (tabIdsOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> =>
      call(
        { operation: 'ungroup', tabIds: idList(tabIdsOrCallback) },
        undefined,
        optionalCallback(tabIdsOrCallback, maybeCallback)
      )
    const createSplit = (tabIdsOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> =>
      call(
        { operation: 'createSplit', tabIds: idList(tabIdsOrCallback) },
        -1,
        optionalCallback(tabIdsOrCallback, maybeCallback)
      )
    const unsplit = (splitIdOrCallback?: unknown, maybeCallback?: unknown): Promise<unknown> =>
      call(
        { operation: 'unsplit', splitViewId: selectedTabId(splitIdOrCallback) },
        undefined,
        optionalCallback(splitIdOrCallback, maybeCallback)
      )
    const select = (tabId: number, callback?: ExtensionFunction): Promise<unknown> =>
      call({ operation: 'select', tabId }, null, callback)
    const highlight = (...args: unknown[]): Promise<unknown> => {
      const info = args[1] as { tabs?: number | number[] } | undefined
      const callback = typeof args[2] === 'function' ? (args[2] as ExtensionFunction) : undefined
      const ids = Array.isArray(info?.tabs)
        ? info.tabs
        : typeof info?.tabs === 'number'
          ? [info.tabs]
          : []
      return call({ operation: 'highlight', tabIds: ids }, null, callback)
    }

    const methods: Record<string, unknown> = {
      query,
      get,
      getCurrent,
      getSelected,
      getAllInWindow,
      remove,
      update,
      move,
      duplicate,
      reload,
      goBack: navigation('goBack'),
      goForward: navigation('goForward'),
      getZoom,
      setZoom,
      getZoomSettings,
      setZoomSettings,
      discard,
      detectLanguage,
      captureVisibleTab,
      group,
      ungroup,
      createSplit,
      unsplit,
      select,
      highlight
    }
    for (const [key, value] of Object.entries(methods)) define(tabs, key, value)
    if (!chrome.tabs) define(chrome, 'tabs', tabs)
  } catch (error) {
    console.warn('[voyager] Could not install chrome.tabs shim:', error)
  }
}
