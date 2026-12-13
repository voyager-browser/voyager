import { app } from 'electron'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'

/** URL schemes Voyager can own, including normal web browsing. */
export const SUPPORTED_PROTOCOLS = ['http', 'https'] as const

const LINUX_DESKTOP_FILE = 'voyager.desktop'

// xdg tooling must come from fixed system locations. Searching every directory
// in PATH would let a user-writable entry substitute the executable we launch.
const TRUSTED_XDG_DIRS = new Set([
  '/usr/bin',
  '/bin',
  '/usr/local/bin',
  '/run/current-system/sw/bin'
])

function resolveXdgTool(tool: 'xdg-settings' | 'xdg-mime'): string | null {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!TRUSTED_XDG_DIRS.has(dir)) continue
    const candidate = join(dir, tool)
    if (existsSync(candidate)) return candidate
  }
  return null
}

function linuxDefaultBrowser(): string | null {
  const command = resolveXdgTool('xdg-settings')
  if (!command) return null
  try {
    const result = execFileSync(command, ['get', 'default-web-browser'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
    return result.trim() || null
  } catch {
    return null
  }
}

function setLinuxDefaultBrowser(): void {
  const settings = resolveXdgTool('xdg-settings')
  if (settings) {
    try {
      execFileSync(settings, ['set', 'default-web-browser', LINUX_DESKTOP_FILE], {
        stdio: 'ignore'
      })
      return
    } catch {
      // Fall through to xdg-mime below for minimal desktop environments.
    }
  }
  const mime = resolveXdgTool('xdg-mime')
  if (!mime) return
  try {
    for (const scheme of ['http', 'https']) {
      execFileSync(mime, ['default', LINUX_DESKTOP_FILE, `x-scheme-handler/${scheme}`], {
        stdio: 'ignore'
      })
    }
  } catch {
    // The desktop environment may not expose xdg tooling.
  }
}

/** Whether Voyager owns every scheme registered by {@link setDefaultBrowser}. */
function ownsSupportedProtocols(): boolean {
  return SUPPORTED_PROTOCOLS.every((scheme) => app.isDefaultProtocolClient(scheme))
}

/** Whether Voyager currently owns web links on this platform. */
export function isDefaultBrowser(): boolean {
  if (process.platform === 'linux') {
    const current = linuxDefaultBrowser()
    if (current === LINUX_DESKTOP_FILE) return true
  }
  return ownsSupportedProtocols()
}

/**
 * Ask the OS to make Voyager the default handler for web links. Some platforms
 * (notably Windows 10+) only surface a confirmation prompt, so always report
 * the state the OS actually ended up in.
 */
export async function setDefaultBrowser(): Promise<boolean> {
  if (process.platform === 'linux') {
    setLinuxDefaultBrowser()
    return isDefaultBrowser()
  }
  for (const scheme of SUPPORTED_PROTOCOLS) {
    try {
      app.setAsDefaultProtocolClient(scheme)
    } catch {
      // Keep trying the remaining schemes; some platforms reject http/https.
    }
  }
  return isDefaultBrowser()
}
