import { randomUUID } from 'node:crypto'
import { IpcChannels } from '../../shared/ipc-channels'
import type { ExtensionStoreInstallProgress } from '../../shared/types'
import type { WindowController } from '../window/WindowController'

interface PendingStoreInstall {
  id: string
  tabId: string
  extensionId: string
  url: string
  window: WindowController
  onDestroyed: () => void
  onAccept: () => void
}

const pending = new Map<string, PendingStoreInstall>()

export interface StoreInstallPromptRequest {
  id: string
  tabId: string
  extensionId: string
  url: string
}

export function requestStoreInstallPrompt(
  window: WindowController,
  payload: Omit<StoreInstallPromptRequest, 'id'>,
  onAccept: () => void
): string {
  const id = randomUUID()
  const entry: PendingStoreInstall = {
    id,
    ...payload,
    window,
    onDestroyed: () => cancelStoreInstallPrompt(id),
    onAccept
  }
  pending.set(id, entry)
  window.onDestroyed(entry.onDestroyed)
  window.sendToChrome(IpcChannels.ExtensionStoreInstallPrompt, { ...payload, id })
  return id
}

export function respondToStoreInstallPrompt(id: string, accepted: boolean): boolean {
  const entry = pending.get(id)
  if (!entry) return false
  pending.delete(id)
  if (!entry.window.window.isDestroyed()) {
    entry.window.window.removeListener('closed', entry.onDestroyed)
  }
  if (accepted) entry.onAccept()
  return true
}

export function cancelStoreInstallPrompt(id: string): void {
  const entry = pending.get(id)
  if (!entry) return
  pending.delete(id)
  if (!entry.window.window.isDestroyed()) {
    entry.window.window.removeListener('closed', entry.onDestroyed)
  }
}

export function sendStoreInstallProgress(
  window: WindowController,
  progress: ExtensionStoreInstallProgress
): void {
  if (window.window.isDestroyed()) return
  window.sendToChrome(IpcChannels.ExtensionStoreInstallProgress, progress)
}
