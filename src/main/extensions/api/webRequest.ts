import {
  app,
  type BeforeSendResponse,
  type CallbackResponse,
  type HeadersReceivedResponse,
  type Session
} from 'electron'
import { listProfiles } from '../../profiles/profiles'
import { sessionForProfile } from '../../profiles/session'
import { registerExtensionApiHandler } from './registry'
import { registerWebRequestHandler } from '../../webRequest/multiplexer'
import type { ExtensionApiHandlerSpec } from './types'
import {
  beforeRequestDecision,
  beforeSendHeadersDecision,
  blockingOwners,
  commonDetails,
  contextPermitted,
  emit,
  EVENTS,
  handleHandlerResult,
  headersReceivedDecision,
  invokeEvent,
  isShuttingDown,
  requestDecision,
  requestInfo,
  REQUEST_FILTER,
  type WebRequestEventName
} from './webRequestCore'

const attached = new WeakSet<Session>()
let appListenerAttached = false

function watchNewContents(): void {
  if (appListenerAttached) return
  appListenerAttached = true
  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'backgroundPage') return
    for (const profile of listProfiles()) {
      const ses = sessionForProfile(profile.id)
      attachWebRequest(ses, profile.id)
    }
  })
}

/** Bridge Electron's webRequest hooks to chrome.webRequest-style events. */
export function attachWebRequest(ses: Session, profileId: string): void {
  if (attached.has(ses)) return
  attached.add(ses)

  registerWebRequestHandler(
    ses,
    'onBeforeRequest',
    (details, callback: (_response: CallbackResponse) => void) => {
      if (isShuttingDown()) {
        callback({ cancel: false })
        return
      }
      try {
        const info = requestInfo(details)
        emit(profileId, 'onBeforeRequest', {
          ...commonDetails(info),
          uploadData: details.uploadData
        })
        const owners = blockingOwners(ses, profileId, 'onBeforeRequest', info)
        if (owners.size === 0) {
          callback({ cancel: false })
          return
        }
        void requestDecision(profileId, String(details.id), 'onBeforeRequest', owners).then(
          (response) => {
            beforeRequestDecision(response, callback)
          },
          () => {
            callback({ cancel: false })
          }
        )
      } catch {
        callback({ cancel: false })
      }
    }
  )

  registerWebRequestHandler(
    ses,
    'onBeforeSendHeaders',
    (details, callback: (_response: BeforeSendResponse) => void) => {
      if (isShuttingDown()) {
        callback({})
        return
      }
      try {
        const info = requestInfo(details)
        emit(profileId, 'onBeforeSendHeaders', {
          ...commonDetails(info),
          requestHeaders: { ...details.requestHeaders }
        })
        const owners = blockingOwners(ses, profileId, 'onBeforeSendHeaders', info)
        if (owners.size === 0) {
          callback({})
          return
        }
        void requestDecision(profileId, String(details.id), 'onBeforeSendHeaders', owners).then(
          (response) => {
            beforeSendHeadersDecision(response, callback)
          },
          () => {
            callback({})
          }
        )
      } catch {
        callback({})
      }
    }
  )

  ses.webRequest.onSendHeaders(REQUEST_FILTER, (details) => {
    const info = requestInfo(details)
    emit(profileId, 'onSendHeaders', {
      ...commonDetails(info),
      requestHeaders: { ...details.requestHeaders }
    })
  })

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
      if (isShuttingDown()) {
        passthrough()
        return
      }
      try {
        const info = requestInfo(details)
        emit(profileId, 'onHeadersReceived', {
          ...commonDetails(info),
          statusCode: details.statusCode,
          statusLine: details.statusLine,
          responseHeaders: { ...(details.responseHeaders ?? {}) }
        })
        const owners = blockingOwners(ses, profileId, 'onHeadersReceived', info)
        if (owners.size === 0) {
          passthrough()
          return
        }
        void requestDecision(profileId, String(details.id), 'onHeadersReceived', owners).then(
          (response) => {
            headersReceivedDecision(response, details.responseHeaders, details.statusLine, callback)
          },
          () => {
            passthrough()
          }
        )
      } catch {
        passthrough()
      }
    }
  )

  ses.webRequest.onCompleted(REQUEST_FILTER, (details) => {
    const info = requestInfo(details)
    emit(profileId, 'onCompleted', {
      ...commonDetails(info),
      fromCache: details.fromCache,
      statusCode: details.statusCode,
      statusLine: details.statusLine,
      responseHeaders: { ...(details.responseHeaders ?? {}) },
      error: details.error
    })
  })

  ses.webRequest.onErrorOccurred(REQUEST_FILTER, (details) => {
    const info = requestInfo(details)
    emit(profileId, 'onErrorOccurred', {
      ...commonDetails(info),
      fromCache: details.fromCache,
      error: details.error
    })
  })

  watchNewContents()
}

function handlerSpec(event?: WebRequestEventName): ExtensionApiHandlerSpec {
  return {
    invoke(context, method, args): unknown {
      attachWebRequest(sessionForProfile(context.profileId), context.profileId)
      if (method === 'handlerBehaviorChanged') {
        // Listener changes are applied immediately; nothing needs flushing.
        return undefined
      }
      if (method === 'handlerResult') {
        if (!contextPermitted(context, true)) {
          throw new Error('Missing extension permission: webRequestBlocking')
        }
        // With no pending blocking request this is intentionally a no-op.
        handleHandlerResult(context, args)
        return undefined
      }
      if (event) return invokeEvent(context, event, method, args)

      const separator = method.indexOf('.')
      if (separator > 0) {
        const candidate = method.slice(0, separator)
        if (EVENTS.includes(candidate as WebRequestEventName)) {
          return invokeEvent(
            context,
            candidate as WebRequestEventName,
            method.slice(separator + 1),
            args
          )
        }
      }
      throw new Error(`chrome.webRequest.${method} is not supported.`)
    }
  }
}

export function registerWebRequest(): void {
  registerExtensionApiHandler('webRequest', handlerSpec())
  for (const event of EVENTS) {
    registerExtensionApiHandler(`webRequest.${event}`, handlerSpec(event))
  }
}
