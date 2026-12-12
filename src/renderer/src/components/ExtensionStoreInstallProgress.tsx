import { useEffect, useState } from 'react'
import { Puzzle } from 'lucide-react'
import type { ExtensionStoreInstallProgress as Progress } from '../../../shared/types'
import { useBrowserStore } from '../state/browserStore'
import { useOverlaySignal } from '../lib/overlay'

export function ExtensionStoreInstallProgressOverlay(): React.JSX.Element | null {
  const activeTabId = useBrowserStore((state) => state.activeTabId)
  const [progressByTab, setProgressByTab] = useState<Record<string, Progress>>({})

  useEffect(() => {
    return window.voyager.extensions.onStoreInstallProgress((progress) => {
      setProgressByTab((current) => ({ ...current, [progress.tabId]: progress }))
      if (progress.phase === 'done') {
        window.setTimeout(() => {
          setProgressByTab((current) => {
            if (current[progress.tabId]?.phase !== 'done') return current
            const next = { ...current }
            delete next[progress.tabId]
            return next
          })
        }, 1500)
      }
    })
  }, [])

  const progress = activeTabId ? progressByTab[activeTabId] : undefined
  useOverlaySignal(!!progress)
  if (!progress) return null

  const label =
    progress.phase === 'downloading'
      ? 'Downloading extension...'
      : progress.phase === 'extracting'
        ? 'Extracting extension...'
        : progress.phase === 'installing'
          ? 'Installing extension...'
          : progress.phase === 'done'
            ? 'Extension installed'
            : (progress.message ?? 'Extension install failed')

  const value = progress.progress ?? (progress.phase === 'error' ? 100 : 0)

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
      <div className="pointer-events-auto w-[360px] max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface px-4 py-3 shadow-2xl shadow-black/25">
        <div className="flex items-center gap-2">
          <Puzzle className="h-4 w-4 text-accent" />
          <p className="text-[13px] font-medium text-fg">{label}</p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-hover">
          <div
            className={`h-full rounded-full transition-all ${progress.phase === 'error' ? 'bg-danger' : 'bg-accent'}`}
            style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
          />
        </div>
        {progress.phase === 'error' && progress.message && (
          <p className="mt-2 text-[12px] text-danger">{progress.message}</p>
        )}
      </div>
    </div>
  )
}
