import { app, type BeforeSendResponse, type HeadersReceivedResponse, type Session } from 'electron'
import { listProfiles } from '../../profiles/profiles'
import { sessionForProfile } from '../../profiles/session'
import { registerWebRequestHandler } from '../../webRequest/multiplexer'
import { broadcastExtensionApiEvent, isExtensionApiShuttingDown } from './events'
import { hasApiPermission } from './permissions'
import { registerExtensionApiHandler } from './registry'
import { getApiSetting, listApiSettingKeys, setApiSetting } from './storage'
import {
  DNR_PERMISSIONS,
  MAX_MATCH_RECORDS,
  RULES_KEY_PREFIX,
  applyHeaderOperations,
  cloneRule,
  headerOperations,
  matchesRule,
  normalizeRule,
  record,
  regexSupport,
  requestInfo,
  rulesKey,
  staticRulesets,
  strings,
  type DnrRule,
  type MatchedRuleRef,
  type RequestInfo,
  type RuleStore
} from './declarativeNetRequestUtils'

const sessionRuleStores = new Map<string, DnrRule[]>()
const sessionRuleStoreKey = (profileId: string, extensionId: string): string =>
  `${profileId}\u0000${extensionId}`

function readStore(profileId: string, extensionId: string): RuleStore {
  const stored = record(getApiSetting<unknown>(profileId, rulesKey(extensionId), {}))
  const rules = (value: unknown): DnrRule[] =>
    Array.isArray(value)
      ? value.map(normalizeRule).filter((rule): rule is DnrRule => rule !== null)
      : []
  return {
    dynamic: rules(stored.dynamic),
    session: [...(sessionRuleStores.get(sessionRuleStoreKey(profileId, extensionId)) ?? [])],
    disabledStaticRulesets: strings(stored.disabledStaticRulesets)
  }
}

function writeStore(profileId: string, extensionId: string, store: RuleStore): void {
  sessionRuleStores.set(sessionRuleStoreKey(profileId, extensionId), [...store.session])
  setApiSetting(profileId, rulesKey(extensionId), {
    dynamic: store.dynamic,
    disabledStaticRulesets: store.disabledStaticRulesets
  })
}

function hasDnrPermission(
  profileId: string,
  extensionId: string,
  manifest: Record<string, unknown>
): boolean {
  return DNR_PERMISSIONS.some((permission) =>
    hasApiPermission(profileId, extensionId, manifest, permission)
  )
}

function extensionAllowed(ses: Session, profileId: string, extensionId: string): boolean {
  const extension = ses.extensions.getAllExtensions().find((item) => item.id === extensionId)
  if (!extension) return false
  const manifest = (extension.manifest ?? {}) as Record<string, unknown>
  return hasDnrPermission(profileId, extensionId, manifest)
}

const matchesByProfile = new Map<
  string,
  Array<{ ruleId: number; extensionId: string; tabId: number; url: string; timeStamp: number }>
>()
const attached = new WeakSet<Session>()
let appListenerAttached = false

function matchedRules(ses: Session, profileId: string, info: RequestInfo): MatchedRuleRef[] {
  const matches: MatchedRuleRef[] = []
  for (const key of listApiSettingKeys(profileId, RULES_KEY_PREFIX)) {
    const extensionId = key.slice(RULES_KEY_PREFIX.length)
    if (!extensionAllowed(ses, profileId, extensionId)) continue
    const store = readStore(profileId, extensionId)
    for (const rule of [...store.dynamic, ...store.session]) {
      if (matchesRule(rule, info)) matches.push({ extensionId, rule })
    }
  }
  return matches
}

function selectRule(matches: MatchedRuleRef[]): MatchedRuleRef | null {
  const sorted = [...matches].sort(
    (a, b) => b.rule.priority - a.rule.priority || b.rule.id - a.rule.id
  )
  return sorted[0] ?? null
}

function safeRedirectUrl(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function recordMatches(profileId: string, matches: MatchedRuleRef[], info: RequestInfo): void {
  if (matches.length === 0) return
  const records = matchesByProfile.get(profileId) ?? []
  const timeStamp = Date.now()
  for (const { extensionId, rule } of matches) {
    records.unshift({
      ruleId: rule.id,
      extensionId,
      tabId: info.webContentsId ?? -1,
      url: info.url,
      timeStamp
    })
    broadcastExtensionApiEvent(
      profileId,
      {
        path: ['declarativeNetRequest'],
        event: 'onRuleMatchedDebug',
        args: [{ ruleId: rule.id, tabId: info.webContentsId ?? -1, timeStamp }],
        extensionId
      },
      'declarativeNetRequest'
    )
  }
  matchesByProfile.set(profileId, records.slice(0, MAX_MATCH_RECORDS))
}

function watchNewContents(): void {
  if (appListenerAttached) return
  appListenerAttached = true
  app.on('web-contents-created', (_event, contents) => {
    for (const profile of listProfiles()) {
      const ses = sessionForProfile(profile.id)
      if (contents.session !== ses) continue
      attachDeclarativeNetRequest(ses, profile.id)
      return
    }
  })
}

/**
 * Apply persisted DNR rules through the same session.webRequest hook used by
 * content blocking. Rules are evaluated per request from the profile settings
 * bucket, so updates take effect without restarting the session.
 */
export function attachDeclarativeNetRequest(ses: Session, profileId: string): void {
  if (attached.has(ses)) return
  attached.add(ses)

  registerWebRequestHandler(ses, 'onBeforeRequest', (details, callback) => {
    if (isExtensionApiShuttingDown()) {
      callback({ cancel: false })
      return
    }
    try {
      const info = requestInfo(details)
      const matches = matchedRules(ses, profileId, info)
      recordMatches(profileId, matches, info)
      const selected = selectRule(matches)
      const action = selected?.rule.action
      if (action?.type === 'block') {
        callback({ cancel: true })
        return
      }
      const redirect = action?.type === 'redirect' ? safeRedirectUrl(action.redirectUrl) : null
      callback(redirect ? { redirectURL: redirect } : { cancel: false })
    } catch {
      callback({ cancel: false })
    }
  })

  registerWebRequestHandler(
    ses,
    'onBeforeSendHeaders',
    (details, callback: (_response: BeforeSendResponse) => void) => {
      if (isExtensionApiShuttingDown()) {
        callback({})
        return
      }
      try {
        const info = requestInfo(details)
        const headers = applyHeaderOperations(
          { ...(details.requestHeaders ?? {}) },
          headerOperations(matchedRules(ses, profileId, info), 'requestHeaders')
        )
        callback(Object.keys(headers).length > 0 ? { requestHeaders: headers } : {})
      } catch {
        callback({})
      }
    }
  )

  registerWebRequestHandler(
    ses,
    'onHeadersReceived',
    (details, callback: (_response: HeadersReceivedResponse) => void) => {
      const passthrough = (): void => {
        callback({
          responseHeaders: { ...(details.responseHeaders ?? {}) },
          statusLine: details.statusLine
        })
      }
      if (isExtensionApiShuttingDown()) {
        passthrough()
        return
      }
      try {
        const info = requestInfo(details)
        const headers = applyHeaderOperations(
          { ...(details.responseHeaders ?? {}) },
          headerOperations(matchedRules(ses, profileId, info), 'responseHeaders')
        )
        callback({ responseHeaders: headers, statusLine: details.statusLine })
      } catch {
        passthrough()
      }
    }
  )

  watchNewContents()
}

export function registerDeclarativeNetRequest(): void {
  registerExtensionApiHandler('declarativeNetRequest', {
    // Both DNR permissions are alternative grants; the registry requires every
    // listed permission, so the either/or check happens inside the handler.
    invoke(context, method, args): unknown {
      if (!hasDnrPermission(context.profileId, context.extensionId, context.manifest)) {
        throw new Error('Missing extension permission: declarativeNetRequest')
      }
      const ses = sessionForProfile(context.profileId)
      attachDeclarativeNetRequest(ses, context.profileId)
      const options = record(args[0])
      const store = readStore(context.profileId, context.extensionId)

      if (method === 'updateDynamicRules' || method === 'updateSessionRules') {
        const field = method === 'updateDynamicRules' ? 'dynamic' : 'session'
        const removeIds = new Set(
          Array.isArray(options.removeRuleIds)
            ? options.removeRuleIds.filter(
                (id): id is number => typeof id === 'number' && Number.isFinite(id)
              )
            : []
        )
        const additions = Array.isArray(options.addRules)
          ? options.addRules.map(normalizeRule).filter((rule): rule is DnrRule => rule !== null)
          : []
        const current = store[field].filter((rule) => !removeIds.has(rule.id))
        const ids = new Set(current.map((rule) => rule.id))
        for (const rule of additions) {
          if (ids.has(rule.id)) {
            throw new Error(`Duplicate declarativeNetRequest rule id ${rule.id}`)
          }
          ids.add(rule.id)
        }
        store[field] = [...current, ...additions]
        writeStore(context.profileId, context.extensionId, store)
        return undefined
      }

      if (method === 'getDynamicRules' || method === 'getSessionRules') {
        const rules = method === 'getDynamicRules' ? store.dynamic : store.session
        return rules.map(cloneRule)
      }

      if (method === 'getEnabledRulesets') {
        const disabled = new Set(store.disabledStaticRulesets)
        return staticRulesets(context.manifest)
          .filter((ruleset) => ruleset.enabled && !disabled.has(ruleset.id))
          .map((ruleset) => ruleset.id)
      }

      if (method === 'getAvailableStaticRulesets') {
        return staticRulesets(context.manifest).map((ruleset) => ruleset.id)
      }

      if (method === 'updateStaticRules') {
        const disabled = new Set(store.disabledStaticRulesets)
        for (const id of strings(options.disableRulesetIds)) disabled.add(id)
        for (const id of strings(options.enableRulesetIds)) disabled.delete(id)
        store.disabledStaticRulesets = [...disabled]
        writeStore(context.profileId, context.extensionId, store)
        return undefined
      }

      if (method === 'getMatchedRules') {
        const minTimeStamp = typeof options.minTimeStamp === 'number' ? options.minTimeStamp : 0
        const tabId = typeof options.tabId === 'number' ? options.tabId : null
        const matches = (matchesByProfile.get(context.profileId) ?? []).filter(
          (entry) =>
            entry.extensionId === context.extensionId &&
            entry.timeStamp >= minTimeStamp &&
            (tabId === null || entry.tabId === tabId)
        )
        return {
          rulesMatchedInfo: matches.map((entry) => ({
            ruleId: entry.ruleId,
            tabId: entry.tabId,
            timeStamp: entry.timeStamp,
            url: entry.url
          }))
        }
      }

      if (method === 'isRegexSupported') {
        const pattern = typeof options.regex === 'string' ? options.regex : ''
        return regexSupport(pattern)
      }

      if (method === 'getRuleConfiguration') {
        const requested = new Set(
          Array.isArray(options.ids)
            ? options.ids.filter(
                (id): id is number => typeof id === 'number' && Number.isFinite(id)
              )
            : []
        )
        return [...store.dynamic, ...store.session]
          .filter((rule) => requested.size === 0 || requested.has(rule.id))
          .map((rule) => ({
            id: rule.id,
            priority: rule.priority,
            condition: { ...rule.condition },
            action: cloneRule(rule).action
          }))
      }

      throw new Error(`chrome.declarativeNetRequest.${method} is not supported.`)
    }
  })
}

registerDeclarativeNetRequest()
