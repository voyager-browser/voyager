import { app } from 'electron'
import { execFileSync } from 'node:child_process'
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

function normalizeTrustedDir(dir: string): string {
  let normalized = dir
  while (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1)
  }
  return normalized || '/'
}

function trustedXdgCommands(tool: 'xdg-settings' | 'xdg-mime'): string[] {
  const rawPath = process.env.PATH
  const pathDirs =
    rawPath === undefined
      ? [...TRUSTED_XDG_DIRS]
      : rawPath.split(delimiter).map((dir) => normalizeTrustedDir(dir))
  const commands: string[] = []
  for (const dir of pathDirs) {
    if (!TRUSTED_XDG_DIRS.has(dir)) continue
    const command = join(dir, tool)
    if (!commands.includes(command)) commands.push(command)
  }
  return commands
}

function trustedEnv(): NodeJS.ProcessEnv {
  return { ...process.env, PATH: [...TRUSTED_XDG_DIRS].join(delimiter) }
}

function linuxDefaultBrowser(): string | null {
  for (const command of trustedXdgCommands('xdg-settings')) {
    try {
      const result = execFileSync(command, ['get', 'default-web-browser'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        env: trustedEnv()
      })
      return result.trim() || null
    } catch {
      // Try the next trusted location; missing tooling falls through to null.
    }
  }
  return null
}

function setLinuxDefaultBrowser(): void {
  for (const command of trustedXdgCommands('xdg-settings')) {
    try {
      execFileSync(command, ['set', 'default-web-browser', LINUX_DESKTOP_FILE], {
        stdio: 'ignore',
        env: trustedEnv()
      })
      return
    } catch {
      // Try the next trusted location, then fall back to xdg-mime.
    }
  }
  for (const command of trustedXdgCommands('xdg-mime')) {
    try {
      for (const scheme of ['http', 'https']) {
        execFileSync(command, ['default', LINUX_DESKTOP_FILE, `x-scheme-handler/${scheme}`], {
          stdio: 'ignore',
          env: trustedEnv()
        })
      }
      return
    } catch {
      // Try the next trusted location.
    }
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
