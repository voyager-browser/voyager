import { contextBridge, ipcRenderer } from 'electron'
import {
  EXTENSION_API_SCHEMA,
  type ExtensionApiCallRequest,
  type ExtensionApiEventPayload
} from '../../shared/extensionApi'
import type { ExtensionTabsEventDetails } from '../../shared/extensionTabEvents'
import { IpcChannels } from '../../shared/ipc-channels'
import { installExtensionApi } from './extensionApi'
import { installNativeMessaging } from './nativeMessaging'
import { installPrivacy } from './privacy'
import { installResilientPorts } from './resilientPorts'
import { installRuntimeActions } from './runtimeActions'
import { installTabsCreate } from './tabsCreate'
import { installTabsEvents } from './tabsEvents'
import { installTabsLegacyShims } from './tabsLegacyShims'
import { installTabsMethods } from './tabsMethods'
import type {
  ExtensionFunction,
  ExtensionPermissionsDetails,
  ExtensionTabsCreateDetails
} from './types'
import { installWebNavigation } from './webNavigation'

const TABS_CREATE_BRIDGE = '__voyagerExtensionTabsCreate'
const TABS_CALL_BRIDGE = '__voyagerExtensionTabsCall'
const OPEN_OPTIONS_BRIDGE = '__voyagerExtensionOpenOptionsPage'
const ACTION_OPEN_POPUP_BRIDGE = '__voyagerExtensionOpenPopup'
const PERMISSIONS_BRIDGE = '__voyagerExtensionPermissions'
const NATIVE_CONNECT_BRIDGE = '__voyagerExtensionNativeConnect'
const NATIVE_POST_BRIDGE = '__voyagerExtensionNativePost'
const NATIVE_DISCONNECT_BRIDGE = '__voyagerExtensionNativeDisconnect'
const NATIVE_SEND_BRIDGE = '__voyagerExtensionNativeSend'
const PRIVACY_GET_BRIDGE = '__voyagerExtensionPrivacyGet'
const PRIVACY_SET_BRIDGE = '__voyagerExtensionPrivacySet'
const API_CALL_BRIDGE = '__voyagerExtensionApiCall'

/**
 * Extension service workers can start before a main-process IPC handler is
 * ready during profile setup. Return a safe fallback instead of rejecting the
 * extension's promise, which would surface as a runtime error in its console.
 */
const safeInvoke = (channel: string, fallback: unknown, ...args: unknown[]): Promise<unknown> =>
  ipcRenderer.invoke(channel, ...args).catch((error: unknown) => {
    console.warn(`[voyager] Extension bridge ${channel} is unavailable:`, error)
    return fallback
  })

/**
 * Forward a main-process extension event to the dispatcher installed in the
 * main world. The `func` passed to `executeInMainWorld` is serialized, so it
 * must resolve its own dispatcher from `globalThis`.
 */
const dispatchMainWorld = (key: string, payload: unknown): void => {
  if (process.contextIsolated) {
    void contextBridge.executeInMainWorld({
      func: (dispatchKey: string, value: unknown) => {
        const handler = (globalThis as unknown as Record<string, unknown>)[dispatchKey]
        if (typeof handler === 'function') (handler as ExtensionFunction)(value)
      },
      args: [key, payload]
    })
  } else {
    const handler = (globalThis as unknown as Record<string, unknown>)[key]
    if (typeof handler === 'function') (handler as ExtensionFunction)(payload)
  }
}

const mainWorldInstallers: Array<() => void> = [
  installWebNavigation,
  installTabsCreate,
  installTabsMethods,
  installTabsLegacyShims,
  installTabsEvents,
  installRuntimeActions,
  installPrivacy,
  installNativeMessaging,
  installResilientPorts
]

/**
 * Install the Chrome extension APIs Electron omits: `webNavigation`,
 * `tabs.create`, action popups, `permissions`, and native messaging.
 *
 * Each installer is a self-contained named function expression serialized by
 * `executeInMainWorld`, in the same order as the original combined shim.
 */
export function initializeExtensionCompat(): void {
  const inExtension =
    typeof globalThis.location === 'undefined' ||
    globalThis.location.protocol === 'chrome-extension:'

  if (!inExtension) return

  ipcRenderer.on(IpcChannels.ExtensionWebNavigationEvent, (_event: unknown, payload: unknown) => {
    dispatchMainWorld('__voyagerWebNavDispatch', payload)
  })
  ipcRenderer.on(IpcChannels.ExtensionTabsEvent, (_event: unknown, payload: unknown) => {
    dispatchMainWorld('__voyagerTabsEventDispatch', payload as ExtensionTabsEventDetails)
  })
  ipcRenderer.on(IpcChannels.ExtensionNativeMessageEvent, (_event: unknown, payload: unknown) => {
    dispatchMainWorld('__voyagerExtensionNativeMessage', payload)
  })
  ipcRenderer.on(IpcChannels.ExtensionNativeDisconnectEvent, (_event: unknown, payload: unknown) => {
    dispatchMainWorld('__voyagerExtensionNativeDisconnectDispatch', payload)
  })
  ipcRenderer.on(IpcChannels.ExtensionPrivacyChangedEvent, (_event: unknown, payload: unknown) => {
    dispatchMainWorld('__voyagerExtensionPrivacyChangeDispatch', payload)
  })
  ipcRenderer.on(IpcChannels.ExtensionApiEvent, (_event: unknown, payload: unknown) => {
    dispatchMainWorld('__voyagerExtensionApiEventDispatch', payload as ExtensionApiEventPayload)
  })

  const createTabBridge = (details: ExtensionTabsCreateDetails): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionTabsCreate, null, details)
  const tabsCallBridge = (call: unknown): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionTabsCall, null, call)
  const openOptionsBridge = (): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionOpenOptionsPage, false)
  const openPopupBridge = (): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionActionOpenPopup, false)
  const permissionsBridge = (
    details: ExtensionPermissionsDetails & { mode?: string; checkOnly?: boolean }
  ): Promise<unknown> => {
    const fallback = details?.mode === 'getAll' ? { permissions: [], origins: [] } : false
    return safeInvoke(IpcChannels.ExtensionPermissionRequest, fallback, details)
  }
  const nativeConnectBridge = (hostName: string, portId: string): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionNativeConnect, null, hostName, portId)
  const nativePostBridge = (portId: string, message: unknown): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionNativePostMessage, false, portId, message)
  const nativeDisconnectBridge = (portId: string): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionNativeDisconnect, false, portId)
  const nativeSendBridge = (hostName: string, message: unknown): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionNativeSendMessage, null, hostName, message)
  const privacyGetBridge = (key: string): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionPrivacyGet, null, key)
  const privacySetBridge = (key: string, value: unknown): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionPrivacySet, false, key, value)
  const extensionApiBridge = (request: ExtensionApiCallRequest): Promise<unknown> =>
    safeInvoke(IpcChannels.ExtensionApiCall, undefined, request)

  const bridges: Record<string, unknown> = {
    [TABS_CREATE_BRIDGE]: createTabBridge,
    [TABS_CALL_BRIDGE]: tabsCallBridge,
    [OPEN_OPTIONS_BRIDGE]: openOptionsBridge,
    [ACTION_OPEN_POPUP_BRIDGE]: openPopupBridge,
    [PERMISSIONS_BRIDGE]: permissionsBridge,
    [NATIVE_CONNECT_BRIDGE]: nativeConnectBridge,
    [NATIVE_POST_BRIDGE]: nativePostBridge,
    [NATIVE_DISCONNECT_BRIDGE]: nativeDisconnectBridge,
    [NATIVE_SEND_BRIDGE]: nativeSendBridge,
    [PRIVACY_GET_BRIDGE]: privacyGetBridge,
    [PRIVACY_SET_BRIDGE]: privacySetBridge,
    [API_CALL_BRIDGE]: extensionApiBridge
  }
  if (process.contextIsolated) {
    for (const [key, value] of Object.entries(bridges)) {
      contextBridge.exposeInMainWorld(key, value)
    }
    for (const installer of mainWorldInstallers) {
      void contextBridge.executeInMainWorld({ func: installer })
    }
    void contextBridge.executeInMainWorld({
      func: installExtensionApi,
      args: [EXTENSION_API_SCHEMA]
    })
  } else {
    // Service worker preload realms share the main world.
    for (const [key, value] of Object.entries(bridges)) {
      Object.defineProperty(globalThis, key, { value, configurable: true })
    }
    for (const installer of mainWorldInstallers) installer()
    installExtensionApi(EXTENSION_API_SCHEMA)
  }
}
