import { useEffect, useState } from 'react'
import { Puzzle } from 'lucide-react'
import { useBrowserStore } from '../state/browserStore'
import { useOverlaySignal } from '../lib/overlay'

interface PromptState {
  id: string
  tabId: string
  extensionId: string
  url: string
}

export function ExtensionStoreInstallPrompt(): React.JSX.Element | null {
  const [prompt, setPrompt] = useState<PromptState | null>(null)
  const activeTabId = useBrowserStore((state) => state.activeTabId)
  const tabs = useBrowserStore((state) => state.tabs)

  const visible = !!prompt && prompt.tabId === activeTabId
  useOverlaySignal(visible)

  useEffect(() => {
    return window.voyager.extensions.onStoreInstallPrompt((incoming) => {
      setPrompt(incoming)
    })
  }, [])

  useEffect(() => {
    if (!prompt) return
    // Auto-dismiss if the tab it belongs to is gone.
    const exists = tabs.some((tab) => tab.id === prompt.tabId)
    if (!exists) setPrompt(null)
  }, [prompt, tabs])

  if (!visible || !prompt) return null

  const respond = (accepted: boolean): void => {
    void window.voyager.extensions.respondStoreInstall(prompt.id, accepted)
    setPrompt(null)
  }

  return (
    <div className="pointer-events-none absolute left-0 right-0 top-2 z-40 flex justify-center px-4">
      <div
        role="dialog"
        aria-label="Install extension from Chrome Web Store"
        className="pointer-events-auto flex w-full max-w-[720px] items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2 shadow-xl shadow-black/20"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <Puzzle className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-fg">Voyager can install this extension</p>
          <p className="truncate text-[12px] text-muted">
            Voyager can install this extension. Would you like to install this?
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="rounded-md border border-border bg-bg px-3 py-1.5 text-[12px] font-medium text-fg hover:bg-hover"
            onClick={() => respond(false)}
          >
            No
          </button>
          <button
            type="button"
            className="rounded-md bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-foreground hover:opacity-90"
            onClick={() => respond(true)}
          >
            Yes
          </button>
        </div>
      </div>
    </div>
  )
}
