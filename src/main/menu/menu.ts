import { app, Menu, nativeImage, type MenuItemConstructorOptions } from 'electron'
import { IpcChannels } from '../../shared/ipc-channels'
import type { WindowController } from '../window/WindowController'
import { DEFAULT_PROFILE_ID } from '../../shared/profiles'
import { USER_AGENT_PRESETS, userAgentPresetId } from '../../shared/user-agent'
import { getSettings, setSettings } from '../store'
import { applyUserAgentForProfile } from '../userAgent/userAgent'
import { sessionForProfile } from '../profiles/session'
import { openSettingsWindow } from '../window/settingsWindow'
import { createWindow, createIncognitoWindow } from '../window/createWindow'
import { activeWindow, onActiveWindowChange } from '../window/windowRegistry'
import {
  DEFAULT_LANGUAGE_SETTING,
  isLanguageSetting,
  resolveLocaleFromSystem,
  setLocale,
  t
} from '../../shared/i18n'
import type { Locale } from '../../shared/i18n'

export function refreshAppMenu(): void {
  createAppMenu()
}

// The application menu is shared by every window. Its labels and checked
// state are snapshots, so rebuild it whenever focus moves to another window
// instead of leaving the last window that rebuilt it on display. Startup
// installs the menu explicitly after the first window is registered.
onActiveWindowChange(() => {
  if (app.isReady()) refreshAppMenu()
})

function resolveLanguageSetting(value: unknown): 'system' | Locale {
  return isLanguageSetting(value) ? value : DEFAULT_LANGUAGE_SETTING
}

function activeLocale(): void {
  const profileId = activeWindow()?.profile ?? DEFAULT_PROFILE_ID
  const setting = resolveLanguageSetting(
    getSettings(profileId, 'language', DEFAULT_LANGUAGE_SETTING)
  )
  const locale =
    setting === 'system'
      ? resolveLocaleFromSystem(app.getPreferredSystemLanguages?.() ?? [app.getLocale()])
      : setting
  setLocale(locale)
}

export function createAppMenu(): void {
  activeLocale()
  const isMac = process.platform === 'darwin'
  // Always resolve commands against the focused window: a single refresh must
  // never pin the shared application menu to the window that triggered it.
  const controller = (): WindowController | null => activeWindow()

  const recentClosed: MenuItemConstructorOptions[] =
    controller()
      ?.tabs.getClosedTabs()
      .map((entry, index) => ({
        label: entry.title || entry.url,
        click: () => {
          controller()?.tabs.reopenClosedTab(index)
        }
      })) ?? []
  if (recentClosed.length === 0) {
    recentClosed.push({ label: t('menu.noRecentTabs'), enabled: false })
  }

  const openHistory = (promptClear: boolean): void => {
    const window = controller()
    const webContents = window?.chrome.webContents
    if (!webContents) return
    void webContents.executeJavaScript(`window.dispatchEvent(new Event("voyager:open-history"))`)
    if (promptClear) {
      void webContents.executeJavaScript(
        `window.dispatchEvent(new CustomEvent("voyager:open-history-clear"))`
      )
    }
  }

  const template: MenuItemConstructorOptions[] = []

  if (isMac) {
    template.push({
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: t('menu.settings'),
          accelerator: 'CmdOrCtrl+Comma',
          icon: nativeImage.createMenuSymbol('gearshape'),
          click: () => {
            openSettingsWindow(undefined, controller()?.profile)
          }
        },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    })
  }

  template.push({
    label: t('menu.file'),
    submenu: [
      {
        label: t('menu.newWindow'),
        accelerator: 'CmdOrCtrl+N',
        click: () => {
          createWindow({ profileId: controller()?.profile })
        }
      },
      {
        label: t('menu.newIncognitoWindow'),
        accelerator: 'CmdOrCtrl+Shift+N',
        click: () => {
          createIncognitoWindow(undefined, controller()?.profile)
        }
      },
      { type: 'separator' },
      { role: 'close' },
      ...(isMac ? [] : ([{ role: 'quit' }] as const))
    ]
  })

  template.push({
    label: t('menu.edit'),
    submenu: [{ role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }]
  })

  const profileId = controller()?.profile ?? DEFAULT_PROFILE_ID
  const developerMode = getSettings(profileId, 'developerMode', false) === true
  const currentUserAgent =
    typeof getSettings(profileId, 'userAgent', '') === 'string'
      ? (getSettings(profileId, 'userAgent', '') as string)
      : ''
  const uaPreset = userAgentPresetId(currentUserAgent)

  const viewSubmenu: MenuItemConstructorOptions[] = [
    {
      label: t('menu.reload'),
      accelerator: 'CmdOrCtrl+R',
      click: () => {
        controller()?.tabs.reload()
      }
    },
    {
      label: t('menu.toggleDeveloperTools'),
      accelerator: 'Alt+CmdOrCtrl+I',
      click: () => {
        controller()?.tabs.toggleDevTools()
      }
    },
    { type: 'separator' },
    {
      label: t('menu.actualSize'),
      accelerator: 'CmdOrCtrl+0',
      click: () => {
        controller()?.tabs.zoomReset()
      }
    },
    {
      label: t('menu.zoomIn'),
      accelerator: 'CmdOrCtrl+Plus',
      click: () => {
        controller()?.tabs.zoomIn()
      }
    },
    {
      label: t('menu.zoomOut'),
      accelerator: 'CmdOrCtrl+-',
      click: () => {
        controller()?.tabs.zoomOut()
      }
    },
    { type: 'separator' },
    {
      label: t('menu.showBookmarksBar'),
      type: 'checkbox',
      checked: getSettings(profileId, 'bookmarksBarVisible') === true,
      accelerator: 'CmdOrCtrl+Shift+B',
      click: () => {
        controller()?.toggleBookmarksBar()
      }
    },
    {
      label: t('menu.developerMode'),
      type: 'checkbox',
      checked: developerMode,
      click: () => {
        const pid = controller()?.profile ?? DEFAULT_PROFILE_ID
        const next = !(getSettings(pid, 'developerMode', false) === true)
        setSettings(pid, 'developerMode', next)
        refreshAppMenu()
      }
    }
  ]

  if (developerMode) {
    viewSubmenu.push(
      { type: 'separator' },
      {
        label: t('menu.forDevelopers'),
        submenu: [
          {
            label: t('menu.userAgent'),
            submenu: USER_AGENT_PRESETS.map((preset) => ({
              label: preset.label,
              type: 'radio' as const,
              checked: uaPreset === preset.id,
              click: (): void => {
                const pid = controller()?.profile ?? DEFAULT_PROFILE_ID
                setSettings(pid, 'userAgent', preset.userAgent)
                applyUserAgentForProfile(sessionForProfile(pid), pid)
                refreshAppMenu()
              }
            }))
          }
        ]
      }
    )
  }

  template.push({ label: t('menu.view'), submenu: viewSubmenu })

  template.push({
    label: t('menu.bookmarks'),
    submenu: [
      {
        label: t('menu.bookmarkThisPage'),
        accelerator: 'CmdOrCtrl+D',
        click: () => {
          controller()?.bookmarkActivePage()
        }
      },
      { type: 'separator' },
      {
        label: t('menu.bookmarksManager'),
        accelerator: 'CmdOrCtrl+Shift+O',
        click: () => {
          controller()?.sendToChrome(IpcChannels.UiOpenBookmarksManager)
        }
      }
    ]
  })

  template.push({
    label: t('menu.history'),
    submenu: [
      {
        label: t('menu.showHistory'),
        accelerator: 'CmdOrCtrl+Y',
        click: () => {
          openHistory(false)
        }
      },
      { type: 'separator' },
      {
        label: t('menu.back'),
        accelerator: 'CmdOrCtrl+[',
        click: () => {
          controller()?.tabs.goBack()
        }
      },
      {
        label: t('menu.forward'),
        accelerator: 'CmdOrCtrl+]',
        click: () => {
          controller()?.tabs.goForward()
        }
      },
      { type: 'separator' },
      {
        label: t('menu.reopenClosedTab'),
        accelerator: 'CmdOrCtrl+Shift+T',
        click: () => {
          controller()?.tabs.reopenLastClosed()
        }
      },
      { label: t('menu.recentlyClosed'), submenu: recentClosed },
      { type: 'separator' },
      {
        label: t('menu.clearHistory'),
        click: () => {
          openHistory(true)
        }
      }
    ]
  })

  template.push({
    label: t('menu.window'),
    submenu: [{ role: 'minimize' }, { role: 'close' }]
  })

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
