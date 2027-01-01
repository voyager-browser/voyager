import { queuePendingUrls, takePendingUrls } from '../launch/pendingUrls'
import {
  isProfileDeletionPending,
  lastProfileId,
  profileIsAvailable,
  setLastProfileId
} from '../profiles/profiles'
import { DEFAULT_PROFILE_ID } from '../../shared/profiles'
import { WindowController } from './WindowController'
import { registerWindow } from './windowRegistry'

export interface CreateWindowOptions {
  url?: string
  incognito?: boolean
  /** Profile to open. Defaults to the profile used most recently. */
  profileId?: string
}

/** Open another full Voyager window, replaying any queued external URLs. */
export function createWindow(options: CreateWindowOptions | string = {}): WindowController {
  const normalized = typeof options === 'string' ? { url: options } : options
  // An explicit profile that is being deleted must be refused, not silently
  // reopened in Default: callers such as bookmark and window IPC pass the
  // profile of a window that is still closing.
  if (normalized.profileId !== undefined && !profileIsAvailable(normalized.profileId)) {
    throw new Error('Invalid profile')
  }
  const requestedProfileId = normalized.profileId ?? lastProfileId()
  const usingFallback =
    normalized.profileId === undefined && !profileIsAvailable(requestedProfileId)
  const profileId = usingFallback ? DEFAULT_PROFILE_ID : requestedProfileId
  // A fallback window, or any window opened while profile deletion is pending,
  // must not consume links queued for the profile that should own them.
  const pendingUrls = usingFallback || isProfileDeletionPending() ? [] : takePendingUrls()
  // An explicitly requested URL keeps its place; queued links follow it in
  // arrival order. Deduplicate so a repeated launch event opens one tab.
  const urls = [
    ...new Set([normalized.url, ...pendingUrls].filter((url): url is string => Boolean(url)))
  ]
  const [initialUrl, ...queuedUrls] = urls
  const controller = new WindowController({ incognito: normalized.incognito, profileId })
  if (!normalized.incognito && !usingFallback) setLastProfileId(profileId)
  registerWindow(controller)
  // Callers that only need the controller do not await readiness.
  void controller.whenReady().catch(() => undefined)
  void controller.show(initialUrl).then(
    () => {
      // show() already opened initialUrl as a tab; only dedupe against it so the
      // remaining queued links are still opened below.
      const seen = new Set(initialUrl ? [initialUrl] : [])
      // Include links that arrived while this window was starting.
      for (const url of [
        ...queuedUrls,
        ...(usingFallback || isProfileDeletionPending() ? [] : takePendingUrls())
      ]) {
        if (seen.has(url)) continue
        seen.add(url)
        controller.openUrl(url)
      }
    },
    () => {
      // Do not requeue an explicitly requested URL: callers may keep/move the
      // source tab on failure. Requeue only links drained from the global queue.
      queuePendingUrls(normalized.url ? queuedUrls : urls)
    }
  )
  return controller
}

export function createIncognitoWindow(url?: string, profileId?: string): WindowController {
  return createWindow({ url, incognito: true, profileId })
}
