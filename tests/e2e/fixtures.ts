import { test as base } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startTestServer, type TestServer } from './helpers/server'
import {
  createAppRegistry,
  launchVoyager,
  throwCleanupErrors,
  type VoyagerApp
} from './helpers/voyager'

interface LaunchOverrides {
  userDataDir?: string
  seed?: Record<string, unknown>
  args?: string[]
  env?: Record<string, string>
}

interface Fixtures {
  userDataDir: string
  downloadDir: string
  server: TestServer
  launchVoyager: (overrides?: LaunchOverrides) => Promise<VoyagerApp>
  voyager: VoyagerApp
}

export const test = base.extend<Fixtures>({
  userDataDir: async ({}, provide) => {
    const directory = mkdtempSync(join(tmpdir(), 'voyager-e2e-'))
    await provide(directory)
    // Electron can still be flushing profile files as the app exits. Node's
    // retries cover the brief ENOTEMPTY/EBUSY window without failing the test.
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  },

  downloadDir: async ({}, provide) => {
    const directory = mkdtempSync(join(tmpdir(), 'voyager-downloads-'))
    await provide(directory)
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  },

  server: async ({}, provide) => {
    const server = await startTestServer()
    await provide(server)
    await server.close()
  },

  launchVoyager: async ({ userDataDir, downloadDir }, provide) => {
    const launched: VoyagerApp[] = []
    const apps = createAppRegistry()
    const launch = async (overrides: LaunchOverrides = {}): Promise<VoyagerApp> => {
      const voyager = await launchVoyager({
        userDataDir: overrides.userDataDir ?? userDataDir,
        downloadDir,
        seed: overrides.seed,
        args: overrides.args,
        env: overrides.env,
        // Register the raw app before setup can fail so teardown still sees it.
        onApp: (app) => apps.register(app)
      })
      launched.push(voyager)
      return voyager
    }
    await provide(launch)
    const errors: unknown[] = []
    for (const voyager of launched) {
      try {
        await voyager.close()
      } catch (error) {
        errors.push(error)
      }
    }
    // Apps registered before a failed setup never became VoyagerApps.
    try {
      await apps.closeAll()
    } catch (error) {
      errors.push(error)
    }
    throwCleanupErrors(errors, 'Failed to close E2E browsers')
  },

  voyager: async ({ launchVoyager }, provide) => {
    const voyager = await launchVoyager()
    await provide(voyager)
    await voyager.close()
  }
})

export { expect } from '@playwright/test'
