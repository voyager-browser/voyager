import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { EXTENSIONS_URL } from '../../shared/constants'

let extensionsWindow: BrowserWindow | null = null

function extensionsBaseUrl(): string {
  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  const base = devServerUrl ? `${devServerUrl.replace(/\/$/, '')}/extensions.html` : EXTENSIONS_URL
  return base
}

/** Open the extensions window, or focus it when it is already open. */
export function openExtensionsWindow(): void {
  const existing = extensionsWindow
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.focus()
    return
  }

  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    show: !existsSync(join(app.getPath('userData'), '.e2e-hide-windows')),
    title: app.isPackaged ? 'Extensions - Voyager' : 'Extensions - Voyager (Dev)',
    backgroundColor: '#1a1b22',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.on('closed', () => {
    if (extensionsWindow === win) extensionsWindow = null
  })

  extensionsWindow = win
  void win.loadURL(extensionsBaseUrl())
}
