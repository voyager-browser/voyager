import { randomUUID } from 'node:crypto'
import type {
  BeforeSendResponse,
  CallbackResponse,
  HeadersReceivedResponse,
  Session
} from 'electron'
import { broadcastExtensionApiEvent, isExtensionApiShuttingDown } from './events'
import { hasApiPermission } from './permissions'
import { getApiSetting, listApiSettingKeys, setApiSetting } from './storage'
import type { ExtensionApiContext } from './types'

export type WebRequestEventName =
  | 'onBeforeRequest'
  | 'onBeforeSendHeaders'
  | 'onSendHeaders'
  | 'onHeadersReceived'
  | 'onCompleted'
  | 'onErrorOccurred'

export type BlockingEventName = 'onBeforeRequest' | 'onBeforeSendHeaders' | 'onHeadersReceived'

interface FilterSpec {
  urls: string[]
  types: string[]
}

interface ListenerRecord {
  id: string
  extensionId: string
  event: WebRequestEventName
  filter: FilterSpec
  blocking: boolean
}

export interface RequestInfo {
  id: number
  url: string
  method: string
  resourceType: string
  webContentsId?: number
  initiatorOrigin?: string
  timestamp: number
}

interface PendingDecision {
  key: string
  profileId: string
  requestId: string
  event: BlockingEventName
  owners: Set<string>
  resolve: (_response: Record<string, unknown> | undefined) => void
  settled: boolean
  timer?: NodeJS.Timeout
}

export const EVENTS: WebRequestEventName[] = [
  'onBeforeRequest',
  'onBeforeSendHeaders',
  'onSendHeaders',
  'onHeadersReceived',
  'onCompleted',
  'onErrorOccurred'
]
const BLOCKING_EVENTS: BlockingEventName[] = [
  'onBeforeRequest',
  'onBeforeSendHeaders',
  'onHeadersReceived'
]
const LISTENER_KEY_PREFIX = 'webRequest:listeners:'
const ALL_URLS_PATTERN = '\u003call_urls\u003e'
// Scheme wildcard covers http and https for request interception.
export const REQUEST_FILTER = { urls: ['*://*/*'] }
const DECISION_TIMEOUT_MS = 40
const WEB_REQUEST_PERMISSIONS = ['webRequest'] as const
const BLOCKING_PERMISSIONS = ['webRequest', 'webRequestBlocking'] as const

const pending = new Map<string, PendingDecision[]>()

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

const listenerKey = (extensionId: string): string => `${LISTENER_KEY_PREFIX}${extensionId}`
const pendingKey = (profileId: string, requestId: string): string =>
  `${profileId}\u0000${requestId}`

const CHROME_RESOURCE_TYPES: Record<string, string> = {
  main_frame: 'mainFrame',
  sub_frame: 'subFrame',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xmlhttprequest: 'xhr',
  ping: 'ping',
  csp_report: 'cspReport',
  media: 'media',
  websocket: 'webSocket',
  other: 'other'
}

const ELECTRON_RESOURCE_TYPES: Record<string, string> = {
  mainFrame: 'main_frame',
  subFrame: 'sub_frame',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xhr: 'xmlhttprequest',
  ping: 'ping',
  cspReport: 'csp_report',
  media: 'media',
  webSocket: 'websocket',
  other: 'other'
}

function isBlockingEvent(event: WebRequestEventName): event is BlockingEventName {
  return BLOCKING_EVENTS.includes(event as BlockingEventName)
}

function hasWebRequestPermission(
  profileId: string,
  extensionId: string,
  manifest: Record<string, unknown>,
  blocking: boolean
): boolean {
  const permissions = blocking ? BLOCKING_PERMISSIONS : WEB_REQUEST_PERMISSIONS
  return permissions.some((permission) =>
    hasApiPermission(profileId, extensionId, manifest, permission)
  )
}

export function contextPermitted(context: ExtensionApiContext, blocking: boolean): boolean {
  return hasWebRequestPermission(context.profileId, context.extensionId, context.manifest, blocking)
}

function normalizeFilter(value: unknown): FilterSpec {
  const input = record(value)
  const urlPatterns = strings(input.urls)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
  return {
    urls: urlPatterns.length > 0 ? urlPatterns : [ALL_URLS_PATTERN],
    types: strings(input.types)
  }
}

function readListeners(profileId: string, extensionId: string): ListenerRecord[] {
  const stored = getApiSetting<unknown>(profileId, listenerKey(extensionId), [])
  if (!Array.isArray(stored)) return []
  return stored.filter(
    (entry): entry is ListenerRecord =>
      Boolean(entry) &&
      typeof entry === 'object' &&
      typeof (entry as ListenerRecord).id === 'string' &&
      typeof (entry as ListenerRecord).extensionId === 'string' &&
      EVENTS.includes((entry as ListenerRecord).event)
  )
}

function writeListeners(profileId: string, extensionId: string, listeners: ListenerRecord[]): void {
  setApiSetting(profileId, listenerKey(extensionId), listeners)
}

function allListeners(profileId: string): ListenerRecord[] {
  const listeners: ListenerRecord[] = []
  for (const key of listApiSettingKeys(profileId, LISTENER_KEY_PREFIX)) {
    listeners.push(...readListeners(profileId, key.slice(LISTENER_KEY_PREFIX.length)))
  }
  return listeners
}

function extraInfoSpec(args: unknown[], filterWasObject: boolean): string[] {
  const candidate = filterWasObject ? args[1] : args[2]
  return typeof candidate === 'string' ? [candidate] : strings(candidate)
}

export function requestedBlocking(event: WebRequestEventName, args: unknown[]): boolean {
  if (!isBlockingEvent(event)) return false
  const filterWasObject = typeof args[0] !== 'string'
  return extraInfoSpec(args, filterWasObject).includes('blocking')
}

function addListener(
  context: ExtensionApiContext,
  event: WebRequestEventName,
  args: unknown[]
): string {
  const hasId = typeof args[0] === 'string'
  const id = hasId ? (args[0] as string) : `${context.extensionId}:${event}:${randomUUID()}`
  const filter = normalizeFilter(hasId ? args[1] : args[0])
  const blocking = isBlockingEvent(event) && requestedBlocking(event, args)
  const listeners = readListeners(context.profileId, context.extensionId).filter(
    (listener) => listener.id !== id
  )
  listeners.push({
    id,
    extensionId: context.extensionId,
    event,
    filter,
    blocking
  })
  writeListeners(context.profileId, context.extensionId, listeners)
  return id
}

function removeListener(
  context: ExtensionApiContext,
  event: WebRequestEventName,
  args: unknown[]
): boolean {
  const id = typeof args[0] === 'string' ? args[0] : null
  const filter = id === null ? normalizeFilter(args[0]) : null
  const listeners = readListeners(context.profileId, context.extensionId)
  const kept = listeners.filter((listener) => {
    if (id !== null) return listener.id !== id
    return listener.event !== event || JSON.stringify(listener.filter) !== JSON.stringify(filter)
  })
  if (kept.length !== listeners.length) {
    writeListeners(context.profileId, context.extensionId, kept)
  }
  return kept.length !== listeners.length
}

function hasListener(
  context: ExtensionApiContext,
  event: WebRequestEventName,
  args: unknown[]
): boolean {
  const id = typeof args[0] === 'string' ? args[0] : null
  return readListeners(context.profileId, context.extensionId).some(
    (listener) => listener.event === event && (id === null ? true : listener.id === id)
  )
}

function hasListeners(context: ExtensionApiContext, event: WebRequestEventName): boolean {
  return readListeners(context.profileId, context.extensionId).some(
    (listener) => listener.event === event
  )
}

function globMatch(pattern: string, value: string): boolean {
  let p = 0
  let v = 0
  let star = -1
  let resume = 0
  while (v < value.length) {
    if (p < pattern.length && (pattern[p] === '?' || pattern[p] === value[v])) {
      p += 1
      v += 1
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p
      resume = v
      p += 1
    } else if (star >= 0) {
      p = star + 1
      resume += 1
      v = resume
    } else {
      return false
    }
  }
  while (p < pattern.length && pattern[p] === '*') p += 1
  return p === pattern.length
}

function matchesFilter(filter: FilterSpec, info: RequestInfo): boolean {
  if (filter.types.length > 0) {
    const types = filter.types.map((type) => CHROME_RESOURCE_TYPES[type] ?? type)
    if (!types.includes(info.resourceType)) return false
  }
  if (filter.urls.length === 0 || filter.urls.includes(ALL_URLS_PATTERN)) return true
  return filter.urls.some((url) => {
    const pattern = url.replace(/^\*\./, '*').replace(/\^/g, '*').replace(/\|$/g, '')
    return globMatch(pattern, info.url)
  })
}

function chromeResourceType(value: string): string {
  return ELECTRON_RESOURCE_TYPES[value] ?? 'other'
}

export function requestInfo(
  details: { id: number; url: string; method: string; resourceType: string } & {
    webContentsId?: number
    initiatorOrigin?: string
    timestamp: number
  }
): RequestInfo {
  return {
    id: details.id,
    url: details.url,
    method: details.method,
    resourceType: details.resourceType,
    ...(details.webContentsId === undefined ? {} : { webContentsId: details.webContentsId }),
    ...(details.initiatorOrigin === undefined ? {} : { initiatorOrigin: details.initiatorOrigin }),
    timestamp: details.timestamp
  }
}

export function commonDetails(info: RequestInfo): Record<string, unknown> {
  return {
    requestId: String(info.id),
    url: info.url,
    method: info.method,
    tabId: info.webContentsId ?? -1,
    type: chromeResourceType(info.resourceType),
    timeStamp: info.timestamp,
    frameId: 0,
    parentFrameId: -1,
    initiator: info.initiatorOrigin
  }
}

export function emit(
  profileId: string,
  event: WebRequestEventName,
  details: Record<string, unknown>
): void {
  broadcastExtensionApiEvent(
    profileId,
    { path: ['webRequest'], event, args: [details] },
    'webRequest'
  )
}

function settleDecision(
  entry: PendingDecision,
  response: Record<string, unknown> | undefined
): void {
  if (entry.settled) return
  entry.settled = true
  if (entry.timer) clearTimeout(entry.timer)
  const list = pending.get(entry.key)
  if (list) {
    const next = list.filter((item) => item !== entry)
    if (next.length > 0) pending.set(entry.key, next)
    else pending.delete(entry.key)
  }
  entry.resolve(response)
}

/** Wait briefly for a registered blocking listener to answer with handlerResult. */
export function requestDecision(
  profileId: string,
  requestId: string,
  event: BlockingEventName,
  owners: Set<string>
): Promise<Record<string, unknown> | undefined> {
  if (owners.size === 0) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const key = pendingKey(profileId, requestId)
    const entry: PendingDecision = {
      key,
      profileId,
      requestId,
      event,
      owners,
      resolve,
      settled: false
    }
    entry.timer = setTimeout(() => {
      settleDecision(entry, undefined)
    }, DECISION_TIMEOUT_MS)
    const list = pending.get(key) ?? []
    list.push(entry)
    pending.set(key, list)
  })
}

export function handleHandlerResult(context: ExtensionApiContext, args: unknown[]): void {
  const response = record(args[0])
  const requestId = typeof response.requestId === 'string' ? response.requestId : null
  const keys = requestId
    ? [pendingKey(context.profileId, requestId)]
    : [...pending.keys()].filter((key) => key.startsWith(`${context.profileId}\u0000`))
  for (const key of keys) {
    for (const entry of [...(pending.get(key) ?? [])]) {
      if (entry.owners.has(context.extensionId)) settleDecision(entry, response)
    }
  }
}

export function blockingOwners(
  ses: Session,
  profileId: string,
  event: BlockingEventName,
  info: RequestInfo
): Set<string> {
  const owners = new Set<string>()
  for (const listener of allListeners(profileId)) {
    if (listener.event !== event || !listener.blocking) continue
    if (!matchesFilter(listener.filter, info)) continue
    const extension = ses.extensions
      .getAllExtensions()
      .find((item) => item.id === listener.extensionId)
    if (!extension) continue
    const manifest = (extension.manifest ?? {}) as Record<string, unknown>
    if (!hasWebRequestPermission(profileId, listener.extensionId, manifest, true)) continue
    owners.add(listener.extensionId)
  }
  return owners
}

function safeRedirectUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function headerRecord(value: unknown): Record<string, string | string[]> {
  const headers: Record<string, string | string[]> = {}
  for (const [key, headerValue] of Object.entries(record(value))) {
    if (typeof headerValue === 'string') headers[key] = headerValue
    else if (Array.isArray(headerValue)) headers[key] = strings(headerValue)
  }
  return headers
}

export function beforeRequestDecision(
  response: Record<string, unknown> | undefined,
  callback: (_result: CallbackResponse) => void
): void {
  if (!response) {
    callback({ cancel: false })
    return
  }
  if (response.cancel === true) {
    callback({ cancel: true })
    return
  }
  const redirect = safeRedirectUrl(response.redirectUrl)
  callback(redirect ? { redirectURL: redirect } : { cancel: false })
}

export function beforeSendHeadersDecision(
  response: Record<string, unknown> | undefined,
  callback: (_response: BeforeSendResponse) => void
): void {
  if (!response) {
    callback({})
    return
  }
  callback({
    cancel: response.cancel === true,
    requestHeaders: headerRecord(response.requestHeaders)
  })
}

export function headersReceivedDecision(
  response: Record<string, unknown> | undefined,
  original: Record<string, string[]> | undefined,
  statusLine: string,
  callback: (_response: HeadersReceivedResponse) => void
): void {
  if (!response) {
    callback({ responseHeaders: { ...(original ?? {}) }, statusLine })
    return
  }
  callback({
    cancel: response.cancel === true,
    responseHeaders:
      response.responseHeaders === undefined
        ? { ...(original ?? {}) }
        : headerRecord(response.responseHeaders),
    statusLine: typeof response.statusLine === 'string' ? response.statusLine : statusLine
  })
}

export function invokeEvent(
  context: ExtensionApiContext,
  event: WebRequestEventName,
  method: string,
  args: unknown[]
): unknown {
  const blocking = requestedBlocking(event, args)
  if (!contextPermitted(context, blocking)) {
    throw new Error(
      `Missing extension permission: ${blocking ? 'webRequestBlocking' : 'webRequest'}`
    )
  }
  if (method === 'addListener') return addListener(context, event, args)
  if (method === 'removeListener') return removeListener(context, event, args)
  if (method === 'hasListener') return hasListener(context, event, args)
  if (method === 'hasListeners') return hasListeners(context, event)
  throw new Error(`chrome.webRequest.${event}.${method} is not supported.`)
}

export function isShuttingDown(): boolean {
  return isExtensionApiShuttingDown()
}
