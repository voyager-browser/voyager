import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeElectronApp, createAppRegistry, launchVoyager, pollUntil } from './helpers/voyager'

test('closes and registers a raw app when setup fails after launch', async () => {
  const root = mkdtempSync(join(tmpdir(), 'voyager-launch-cleanup-'))
  const originalLaunch = electron.launch
  const stubLaunch = electron as unknown as { launch: typeof electron.launch }
  let closeCalls = 0
  let registered: ElectronApplication | undefined
  const app = {
    evaluate: async () => {
      throw new Error('clipboard setup failed')
    },
    close: async () => {
      closeCalls += 1
    },
    process: () => ({
      exitCode: 0,
      signalCode: null,
      once: () => app.process(),
      off: () => app.process(),
      kill: () => true
    })
  } as unknown as ElectronApplication
  const registry = createAppRegistry()

  // Fake the spawn so this regression never starts a real Electron process.
  stubLaunch.launch = (async () => app) as typeof electron.launch
  try {
    await expect(
      launchVoyager({
        userDataDir: join(root, 'profile'),
        downloadDir: join(root, 'downloads'),
        onApp: (candidate) => {
          registered = candidate
          registry.register(candidate)
        }
      })
    ).rejects.toThrow('clipboard setup failed')

    expect(registered).toBe(app)
    expect(closeCalls).toBe(1)

    // Teardown can still see the app registered before setup completed; the
    // second close attempt must not spawn or kill another process.
    await registry.closeAll()
    expect(closeCalls).toBe(1)
  } finally {
    stubLaunch.launch = originalLaunch
    rmSync(root, { recursive: true, force: true })
  }
})

test('does not return early when close rejects and process is already exited', async () => {
  let closeCalls = 0
  const app = {
    close: async () => {
      closeCalls += 1
      throw new Error('close failed')
    },
    process: () => ({
      exitCode: 0,
      signalCode: null,
      once: () => app.process(),
      off: () => app.process(),
      kill: () => true
    })
  } as unknown as ElectronApplication

  await closeElectronApp(app)
  expect(closeCalls).toBe(1)
})

function liveProcessStub(): {
  app: ElectronApplication
  emitExit: (code?: number, signal?: string | null) => void
  killSignals: Array<string | undefined>
  closeCalls: () => number
} {
  let exitCode: number | null = null
  let signalCode: string | null = null
  const listeners = new Set<() => void>()
  const killSignals: Array<string | undefined> = []
  let closeCalls = 0
  const proc = {
    get exitCode() {
      return exitCode
    },
    get signalCode() {
      return signalCode
    },
    once: (_event: string, listener: () => void) => {
      listeners.add(listener)
      return proc
    },
    off: (_event: string, listener: () => void) => {
      listeners.delete(listener)
      return proc
    },
    kill: (signal?: string) => {
      killSignals.push(signal)
      return true
    }
  }
  const app = {
    close: async () => {
      closeCalls += 1
      throw new Error('close failed')
    },
    evaluate: async () => undefined,
    process: () => proc
  } as unknown as ElectronApplication

  return {
    app,
    emitExit: (code = 0, signal = null) => {
      exitCode = code
      signalCode = signal
      for (const listener of [...listeners]) listener()
    },
    killSignals,
    closeCalls: () => closeCalls
  }
}

test('waits for a live process after close rejects', async () => {
  const stub = liveProcessStub()
  let settled = false
  const closing = closeElectronApp(stub.app, { forceDelayMs: 1_000, exitGraceMs: 100 }).then(
    (outcome) => {
      settled = true
      return outcome
    }
  )

  await pollUntil(() => (stub.closeCalls() === 1 ? true : undefined), 500, 5)
  expect(settled).toBe(false)
  expect(stub.killSignals).toEqual([])

  stub.emitExit()
  await expect(closing).resolves.toBe('graceful')
  expect(settled).toBe(true)
  expect(stub.killSignals).toEqual([])
})

test('forces a live process at the deadline and completes after exit', async () => {
  const stub = liveProcessStub()
  let settled = false
  const closing = closeElectronApp(stub.app, { forceDelayMs: 20, exitGraceMs: 200 }).then(
    (outcome) => {
      settled = true
      return outcome
    }
  )

  await pollUntil(() => (stub.closeCalls() === 1 ? true : undefined), 500, 5)
  expect(settled).toBe(false)
  await pollUntil(() => (stub.killSignals.length > 0 ? true : undefined), 500, 5)
  expect(stub.killSignals).toEqual(['SIGKILL'])
  expect(settled).toBe(false)

  stub.emitExit(0, 'SIGKILL')
  await expect(closing).resolves.toBe('forced')
  expect(settled).toBe(true)
})

test('attempts every app and keeps failed registry entries for retry', async () => {
  const failing = liveProcessStub()
  let successfulCloses = 0
  const succeeding = {
    close: async () => {
      successfulCloses += 1
    },
    process: () => ({
      exitCode: 0,
      signalCode: null,
      once: () => succeeding.process(),
      off: () => succeeding.process(),
      kill: () => true
    })
  } as unknown as ElectronApplication
  const registry = createAppRegistry({ forceDelayMs: 20, exitGraceMs: 20 })
  registry.register(failing.app)
  registry.register(succeeding)

  await expect(registry.closeAll()).rejects.toThrow('Electron process did not exit')
  expect(successfulCloses).toBe(1)

  await expect(registry.closeAll()).rejects.toThrow('Electron process did not exit')
  expect(failing.closeCalls()).toBe(2)
  expect(successfulCloses).toBe(1)
})
