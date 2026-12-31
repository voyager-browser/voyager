export const RULES_KEY_PREFIX = 'declarativeNetRequest:rules:'
export const MAX_MATCH_RECORDS = 500
export const DNR_PERMISSIONS = [
  'declarativeNetRequest',
  'declarativeNetRequestWithHostAccess'
] as const

export type ActionType = 'block' | 'allow' | 'redirect' | 'modifyHeaders'
export type HeaderOperationKind = 'set' | 'remove' | 'append'

export interface HeaderOperation {
  header: string
  operation: HeaderOperationKind
  value?: string
}

export interface RuleCondition {
  urlFilter?: string
  regexFilter?: string
  resourceTypes?: string[]
  excludedResourceTypes?: string[]
  requestDomains?: string[]
  excludedRequestDomains?: string[]
  initiatorDomains?: string[]
  excludedInitiatorDomains?: string[]
}

export interface DnrRule {
  id: number
  priority: number
  action: {
    type: ActionType
    redirectUrl?: string
    requestHeaders: HeaderOperation[]
    responseHeaders: HeaderOperation[]
  }
  condition: RuleCondition
}

export interface RuleStore {
  dynamic: DnrRule[]
  session: DnrRule[]
  disabledStaticRulesets: string[]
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

export interface MatchedRuleRef {
  extensionId: string
  rule: DnrRule
}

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

const regexCache = new Map<string, RegExp | null>()

export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

export function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

export function rulesKey(extensionId: string): string {
  return `${RULES_KEY_PREFIX}${extensionId}`
}

export function normalizeHeaderOperations(value: unknown): HeaderOperation[] {
  if (!Array.isArray(value)) return []
  const result: HeaderOperation[] = []
  for (const item of value) {
    const op = record(item)
    if (typeof op.header !== 'string' || op.header.length === 0) continue
    const operation = op.operation
    if (operation !== 'set' && operation !== 'remove' && operation !== 'append') continue
    result.push({
      header: op.header,
      operation,
      ...(typeof op.value === 'string' ? { value: op.value } : {})
    })
  }
  return result
}

export function normalizeRule(value: unknown): DnrRule | null {
  const input = record(value)
  if (typeof input.id !== 'number' || !Number.isFinite(input.id)) return null
  const actionInput = record(input.action)
  const type = actionInput.type
  if (type !== 'block' && type !== 'allow' && type !== 'redirect' && type !== 'modifyHeaders') {
    return null
  }
  const rawCondition = record(input.condition)
  const condition: RuleCondition = {}
  if (typeof rawCondition.urlFilter === 'string') condition.urlFilter = rawCondition.urlFilter
  if (typeof rawCondition.regexFilter === 'string') condition.regexFilter = rawCondition.regexFilter
  for (const key of [
    'resourceTypes',
    'excludedResourceTypes',
    'requestDomains',
    'excludedRequestDomains',
    'initiatorDomains',
    'excludedInitiatorDomains'
  ] as const) {
    const values = strings(rawCondition[key])
    if (values.length > 0) condition[key] = values
  }

  return {
    id: Math.trunc(input.id),
    priority:
      typeof input.priority === 'number' && Number.isFinite(input.priority) ? input.priority : 0,
    action: {
      type,
      ...(type === 'redirect' && typeof actionInput.redirectUrl === 'string'
        ? { redirectUrl: actionInput.redirectUrl }
        : {}),
      requestHeaders: normalizeHeaderOperations(actionInput.requestHeaders),
      responseHeaders: normalizeHeaderOperations(actionInput.responseHeaders)
    },
    condition
  }
}

export function cloneRule(rule: DnrRule): DnrRule {
  const normalized = normalizeRule(rule)
  return normalized ?? rule
}

export function electronResourceType(value: string): string {
  return CHROME_RESOURCE_TYPES[value] ?? value
}

export function hostname(value: string): string | null {
  try {
    return new URL(value).hostname.toLowerCase().replace(/\.$/, '') || null
  } catch {
    return null
  }
}

export function globMatch(pattern: string, value: string): boolean {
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

export function urlFilterMatches(filter: string, url: string): boolean {
  const trimmed = filter.trim()
  if (!trimmed) return true
  if (trimmed.startsWith('||')) {
    const rest = trimmed.slice(2)
    const separator = rest.search(/[\^*?]/)
    const domain = (separator === -1 ? rest : rest.slice(0, separator)).toLowerCase()
    const host = hostname(url)
    if (!host || !(host === domain || host.endsWith(`.${domain}`))) return false
    if (separator === -1) return true
    const tail = rest.slice(separator).replace(/\^/g, '*').replace(/\|$/, '')
    return globMatch(`*${tail}`, url)
  }
  const pattern = trimmed.replace(/^\|/, '').replace(/\|$/, '').replace(/\^/g, '*')
  return globMatch(pattern, url)
}

export function domainListMatches(domains: string[], host: string): boolean {
  return domains.some((entry) => {
    const domain = entry.toLowerCase().replace(/^\./, '')
    return host === domain || host.endsWith(`.${domain}`)
  })
}

function isSafeRegexPattern(pattern: string): boolean {
  return pattern.length <= 512 && !/\\[1-9]/.test(pattern) && !/\(\?<?[=!]/.test(pattern)
}

function compileRegex(pattern: string): RegExp | null {
  if (!isSafeRegexPattern(pattern)) return null
  try {
    // Pattern was validated above (length/feature allowlist) before compilation.
    return new RegExp(pattern, 'i')
  } catch {
    return null
  }
}

export function regexFor(pattern: string): RegExp | null {
  if (regexCache.has(pattern)) return regexCache.get(pattern) ?? null
  const compiled = compileRegex(pattern)
  regexCache.set(pattern, compiled)
  return compiled
}

export function regexSupport(pattern: string): { isSupported: boolean; reason?: string } {
  if (pattern.length > 512) return { isSupported: false, reason: 'regexTooLarge' }
  if (!isSafeRegexPattern(pattern)) {
    return { isSupported: false, reason: 'syntaxUnsupported' }
  }
  return regexFor(pattern)
    ? { isSupported: true }
    : { isSupported: false, reason: 'syntaxUnsupported' }
}

export function matchesRule(rule: DnrRule, info: RequestInfo): boolean {
  const condition = rule.condition
  if (condition.urlFilter && !urlFilterMatches(condition.urlFilter, info.url)) return false
  if (condition.regexFilter) {
    const regex = regexFor(condition.regexFilter)
    if (!regex?.test(info.url)) return false
  }

  if (condition.resourceTypes?.length) {
    const allowed = condition.resourceTypes.map(electronResourceType)
    if (!allowed.includes(info.resourceType)) return false
  }
  if (condition.excludedResourceTypes?.length) {
    const excluded = condition.excludedResourceTypes.map(electronResourceType)
    if (excluded.includes(info.resourceType)) return false
  }

  const requestHost = hostname(info.url)
  if (condition.requestDomains?.length) {
    if (!requestHost || !domainListMatches(condition.requestDomains, requestHost)) return false
  }
  if (condition.excludedRequestDomains?.length && requestHost) {
    if (domainListMatches(condition.excludedRequestDomains, requestHost)) return false
  }

  const initiatorHost = info.initiatorOrigin ? hostname(info.initiatorOrigin) : null
  if (condition.initiatorDomains?.length) {
    if (!initiatorHost || !domainListMatches(condition.initiatorDomains, initiatorHost)) {
      return false
    }
  }
  if (condition.excludedInitiatorDomains?.length && initiatorHost) {
    if (domainListMatches(condition.excludedInitiatorDomains, initiatorHost)) return false
  }

  return true
}

export function requestInfo(details: {
  id: number
  url: string
  method: string
  resourceType: string
  webContentsId?: number
  initiatorOrigin?: string
  timestamp: number
}): RequestInfo {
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

export function applyHeaderOperations(
  headers: Record<string, string | string[]>,
  operations: HeaderOperation[]
): Record<string, string | string[]> {
  let result = { ...headers }
  const names = new Map(Object.keys(result).map((key) => [key.toLowerCase(), key]))
  for (const operation of operations) {
    const lower = operation.header.toLowerCase()
    const key = names.get(lower) ?? operation.header
    const value = operation.value ?? ''
    if (operation.operation === 'remove') {
      if (names.has(lower)) {
        result = Object.fromEntries(Object.entries(result).filter(([name]) => name !== key))
        names.delete(lower)
      }
    } else if (operation.operation === 'set') {
      result[key] = value
      names.set(lower, key)
    } else {
      const existing = result[key]
      if (Array.isArray(existing)) result[key] = [...existing, value]
      else if (typeof existing === 'string') result[key] = [existing, value]
      else result[key] = [value]
      names.set(lower, key)
    }
  }
  return result
}

export function headerOperations(
  matches: MatchedRuleRef[],
  kind: 'requestHeaders' | 'responseHeaders'
): HeaderOperation[] {
  const operations: HeaderOperation[] = []
  for (const { rule } of matches) {
    if (rule.action.type !== 'modifyHeaders') continue
    operations.push(...rule.action[kind])
  }
  return operations
}

export function staticRulesets(
  manifest: Record<string, unknown>
): Array<{ id: string; enabled: boolean }> {
  const declarative = record(manifest.declarative_net_request)
  const resources = Array.isArray(declarative.rule_resources) ? declarative.rule_resources : []
  const result: Array<{ id: string; enabled: boolean }> = []
  for (const item of resources) {
    const resource = record(item)
    if (typeof resource.id !== 'string' || resource.id.length === 0) continue
    result.push({ id: resource.id, enabled: resource.enabled !== false })
  }
  return result
}
