import { dirname, join } from 'node:path'
import { app, protocol } from 'electron'
import { autoUpdater } from 'electron-updater'
import { registerIpcHandlers } from './ipc/register'
import { flushAllStores, getSettings, storesFor } from './store'
import { readSessionWindows } from './store/session'

import { WindowController } from './window/WindowController'
import {
  activeWindow,
  allWindows,
  markAppQuitting,
  registerWindow,
  windowForAnyWebContents
} from './window/windowRegistry'
import { createWindow, createIncognitoWindow } from './window/createWindow'
import { findLaunchUrl } from './launch/urlArgument'
import { queuePendingUrls, takePendingUrls } from './launch/pendingUrls'
import { DEFAULT_PROFILE_ID } from '../shared/profiles'
import { lastProfileId, listProfiles } from './profiles/profiles'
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
  openWindow: (url, profileId) => {
    createWindow({ url, profileId })
  },
  openIncognitoWindow: (url, profileId) => {
    createIncognitoWindow(url, profileId)
  }
})

app.on('before-quit', () => {
  markAppQuitting()
})

// Persist any debounced store writes before the process goes away.
app.on('will-quit', () => {
  flushAllStores()
})

/**
 * NSIS installs place an uninstaller beside the executable; MSI installs do
 * not. electron-updater delivers NSIS updates, so an MSI-managed install must
 * not apply them (that would leave a second, unmanaged installation).
 * Only a missing uninstaller identifies an MSI install; other errors are
 * propagated so a transient filesystem failure does not disable updates.
 */
async function isMsiManagedInstall(): Promise<boolean> {
  if (process.platform !== 'win32' || !app.isPackaged) return false
  const uninstallerPath = join(dirname(app.getPath('exe')), 'Uninstall Voyager.exe')
  const { statSync } = await import('node:fs')
  try {
    statSync(uninstallerPath)
    return false
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
    throw error
  }
}

function startAutoUpdate(): void {
  // NSIS updater metadata is published on the `nsis` channel so previously
  // released MSI builds (which still read `latest.yml`) cannot consume it and
  // create a duplicate installation.
  if (process.platform === 'win32') {
    autoUpdater.channel = 'nsis'
    // Setting a channel enables downgrades by default; keep upgrades only.
    autoUpdater.allowDowngrade = false
  }
  autoUpdater.checkForUpdatesAndNotify().then(
    (result) => {
      console.log(
        result?.updateInfo.version
          ? `Auto-update check found version ${result.updateInfo.version}`
          : 'Auto-update check completed'
      )
    },
    (error: unknown) => {
      console.error('Auto-update check failed:', error)
    }
  )
}

import { createAppMenu } from './menu/menu'

app.whenReady().then(async (): Promise<void> => {
  if (!hasSingleInstanceLock) return

  // The default profile's session also backs the settings window, so it is
  // always prepared even when the app starts in a named profile.
  ensureProfileSession(DEFAULT_PROFILE_ID)
  const startupProfileId = lastProfileId()

  const startupUrls = takePendingUrls()
  const initialUrl = startupUrls[0]

  const profiles = listProfiles()
  const profileIds = [
    startupProfileId,
    ...profiles.map((profile) => profile.id).filter((id) => id !== startupProfileId)
  ]

  const windowsToRestore: Array<{
    profileId: string
    snapshot: ReturnType<typeof readSessionWindows>[number] | null
  }> = []

  for (const profileId of profileIds) {
    ensureProfileSession(profileId)
    const restoreSession = getSettings(profileId, 'restoreSession', false) === true
    const incognito = getSettings(profileId, 'incognito', false) === true
    const savedWindows =
      !incognito && restoreSession ? readSessionWindows(storesFor(profileId).session.snapshot) : []
    for (const snapshot of savedWindows) {
      windowsToRestore.push({ profileId, snapshot })
    }
  }

  const hasStartupProfileWindow = windowsToRestore.some(
    (entry) => entry.profileId === startupProfileId
  )
  if (!hasStartupProfileWindow) {
    windowsToRestore.unshift({ profileId: startupProfileId, snapshot: null })
  }

  const restoredControllers: WindowController[] = []
  const primaryWindow = (): WindowController | null =>
    restoredControllers.find((candidate) => !candidate.window.isDestroyed()) ?? activeWindow()

  for (const [index, entry] of windowsToRestore.entries()) {
    const window = new WindowController({
      profileId: entry.profileId,
      incognito: getSettings(entry.profileId, 'incognito', false) === true,
      windowSessionId: entry.snapshot?.id ?? undefined,
      restoreSnapshot: entry.snapshot ?? undefined
    })
    if (index === 0) controller = window
    registerWindow(window)
    window.onDestroyed(() => {
      if (controller === window && controller.window.isDestroyed()) {
        controller =
          restoredControllers.find((candidate) => !candidate.window.isDestroyed()) ?? null
      }
    })
    restoredControllers.push(window)
  }

  createAppMenu()
  let msiManaged = false
  try {
    msiManaged = await isMsiManagedInstall()
  } catch (error) {
    console.error('Unable to detect MSI-managed install:', error)
  }
  if (msiManaged) {
    console.log(
      'Auto-update skipped for MSI-managed install; uninstall it and install the NSIS build to migrate.'
    )
  } else {
    startAutoUpdate()
  }

  // Show the first window first so command-line URLs attach to it.
  const firstWindow = primaryWindow() ?? restoredControllers[0]
  await firstWindow.show(initialUrl)
  for (const window of restoredControllers.slice(1)) {
    if (!window.window.isDestroyed()) await window.show()
  }
  // Showing later windows focuses them; return focus to the window that
  // received the startup URL so command-line links stay in view.
  if (!firstWindow.window.isDestroyed()) firstWindow.window.focus()
  // Extra command-line URLs open as tabs in the primary window.
  for (const url of startupUrls.slice(1)) {
    const target = primaryWindow()
    if (target) target.openUrl(url)
    else queuePendingUrls([url])
  }
  starting = false
  // Links delivered during startup were queued rather than opened against a
  // half-initialized window; open them now, in arrival order.
  for (const url of takePendingUrls()) {
    const target = primaryWindow()
    if (target) target.openUrl(url)
    else queuePendingUrls([url])
  }
})

app.on('activate', () => {
  if (allWindows().length === 0) {
    // createWindow drains any links queued while no window was open.
    createWindow()
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    markAppQuitting()
    app.quit()
  }
})
