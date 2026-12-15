import { app, protocol } from 'electron'
import { autoUpdater } from 'electron-updater'
import { registerIpcHandlers } from './ipc/register'
import { flushAllStores, getSettings } from './store'

import { WindowController } from './window/WindowController'
import {
  activeWindow,
  allWindows,
  registerWindow,
  windowForAnyWebContents
} from './window/windowRegistry'
import { createWindow, createIncognitoWindow } from './window/createWindow'
import { findLaunchUrl } from './launch/urlArgument'
import { hasPendingUrls, queuePendingUrls, takePendingUrls } from './launch/pendingUrls'
import { DEFAULT_PROFILE_ID } from '../shared/profiles'
import {
  isProfileDeletionPending,
  lastProfileId,
  onProfileDeletionEnded,
  profileIsAvailable
} from './profiles/profiles'
import { ensureProfileSession } from './profiles/session'

app.setName('Voyager')

// Must run before the app is ready. Registering the settings scheme as
// standard + secure lets relative asset URLs resolve and CORS-enabled module
// scripts load from voyager:// .
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'voyager',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

let controller: WindowController | null = null
// No window exists yet at launch, so its URL joins any links delivered before
// the app is ready. Set until show() finishes so early events are also queued.
let starting = true
queuePendingUrls(webLinks(process.argv))

/** Keep only the web URLs a browser window knows how to open. */
function webLinks(values: readonly string[]): string[] {
  return values.map((value) => findLaunchUrl([value])).filter((url): url is string => url !== null)
}

/** Open links in the current window, or hold them until a window appears. */
function handleExternalUrls(urls: readonly string[]): void {
  const window = starting ? null : activeWindow()
  if (urls.length === 0) {
    window?.window.focus()
    return
  }
  if (window) {
    for (const url of urls) window.openUrl(url)
  } else {
    queuePendingUrls(urls)
  }
}

const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.quit()
} else {
  // Windows and Linux hand links to the already running process as new
  // command-line arguments; focus the window and open the links as new tabs.
  app.on('second-instance', (_event, argv) => {
    handleExternalUrls(webLinks(argv))
  })
}

// macOS delivers links (including default-browser clicks) through open-url.
app.on('open-url', (event, url) => {
  event.preventDefault()
  handleExternalUrls(webLinks([url]))
})

registerIpcHandlers({
  send: (channel, payload) => {
    for (const window of allWindows()) window.sendToChrome(channel, payload)
  },
  getWindow: (event) => windowForAnyWebContents(event?.sender) ?? activeWindow(),
  openWindow: async (...args: unknown[]) => {
    const [url, profileId] = args
    const controller = createWindow({
      url: typeof url === 'string' ? url : undefined,
      profileId: typeof profileId === 'string' ? profileId : undefined
    })
    await controller.whenReady()
  },
  openIncognitoWindow: async (...args: unknown[]) => {
    const [url, profileId] = args
    const controller = createIncognitoWindow(
      typeof url === 'string' ? url : undefined,
      typeof profileId === 'string' ? profileId : undefined
    )
    await controller.whenReady()
  }
})

// Persist any debounced store writes before the process goes away.
app.on('will-quit', () => {
  flushAllStores()
})

import { createAppMenu } from './menu/menu'

app.whenReady().then(async (): Promise<void> => {
  if (!hasSingleInstanceLock) return

  // The default profile's session also backs the settings window, so it is
  // always prepared even when the app starts in a named profile.
  ensureProfileSession(DEFAULT_PROFILE_ID)
  const startupProfileId = lastProfileId()
  ensureProfileSession(startupProfileId)

  controller = new WindowController({
    profileId: startupProfileId,
    incognito: getSettings(startupProfileId, 'incognito', false) === true
  })
  registerWindow(controller)
  createAppMenu()
  autoUpdater.checkForUpdatesAndNotify()
  controller.onDestroyed(() => {
    if (controller?.window.isDestroyed()) controller = null
  })
  const startupUrls = takePendingUrls()
  await controller.show(startupUrls[0])
  for (const url of startupUrls.slice(1)) controller.openUrl(url)
  starting = false
  // Links delivered during startup were queued rather than opened against a
  // half-initialized window; open them now, in arrival order.
  for (const url of takePendingUrls()) controller.openUrl(url)
})

let pendingActivation = false

app.on('activate', () => {
  if (allWindows().length !== 0) return
  if (isProfileDeletionPending() || !profileIsAvailable(lastProfileId())) {
    // Defer plain activations and queued-link replays until no profile
    // deletion is pending, so a fallback window cannot strand the queue.
    pendingActivation = true
    return
  }
  createWindow()
})

// Once deletion settles, replay links or a deferred activation.
onProfileDeletionEnded(() => {
  if (isProfileDeletionPending()) return
  if (allWindows().length !== 0) {
    pendingActivation = false
    if (hasPendingUrls() && profileIsAvailable(lastProfileId())) {
      const targetId = lastProfileId()
      const window = allWindows().find((entry) => !entry.isIncognito && entry.profile === targetId)
      if (window) for (const url of takePendingUrls()) window.openUrl(url)
    }
    return
  }
  if (!profileIsAvailable(lastProfileId())) return
  if (pendingActivation || hasPendingUrls()) {
    pendingActivation = false
    createWindow()
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
