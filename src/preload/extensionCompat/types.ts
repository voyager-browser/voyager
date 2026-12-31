export interface ExtensionObject {
  [key: string]: unknown
}

export interface ExtensionFunction {
  (...args: unknown[]): unknown
}

export interface ExtensionListener {
  (...args: unknown[]): void
}

export interface ExtensionEventLike {
  addListener(listener: ExtensionListener, ...args: unknown[]): void
  removeListener(listener: ExtensionListener): void
  hasListener(listener: ExtensionListener): boolean
  hasListeners?(): boolean
  addRules?(...args: unknown[]): unknown
  removeRules?(...args: unknown[]): unknown
  getRules?(...args: unknown[]): unknown
}

export interface ExtensionPortLike {
  name?: string
  sender?: unknown
  onMessage: ExtensionEventLike
  onDisconnect: ExtensionEventLike
  postMessage(message: unknown): void
  disconnect(): void
}

export interface ExtensionTabsCreateDetails {
  url?: string
  active?: boolean
  index?: number
  pinned?: boolean
  selected?: boolean
  openerTabId?: number
  splitWithTabId?: number
  windowId?: number
}

export interface ExtensionPermissionsDetails {
  permissions?: string[]
  origins?: string[]
}

export interface ExtensionPrivacyDetails {
  value?: unknown
  levelOfControl?: string
}
