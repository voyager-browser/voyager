import { useEffect, useMemo, useState } from 'react'
import { Puzzle, X } from 'lucide-react'
import type { ExtensionHostAccess, ExtensionInfo } from '../../../shared/types'

const SECTIONS: ExtensionHostAccess[] = ['full', 'request', 'none']

function PinToggle({
  extension,
  onChanged
}: {
  extension: ExtensionInfo
  onChanged: (state: ExtensionInfo[]) => void
}): React.JSX.Element | null {
  if (!extension.id) return null
  const label = extension.pinned ? 'Unpin extension' : 'Pin extension'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`relative grid h-7 w-7 place-items-center rounded-md hover:bg-hover ${
        extension.pinned ? 'text-accent' : 'text-muted'
      }`}
      onClick={(event) => {
        event.stopPropagation()
        void window.voyager.extensions
          .setPinned(extension.id as string, !extension.pinned)
          .then(onChanged)
          .catch(() => undefined)
      }}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 17v5" />
        <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
      </svg>
      {extension.pinned && (
        <span className="pointer-events-none absolute left-1 top-1/2 h-[2px] w-5 -translate-y-1/2 -rotate-45 rounded bg-accent" />
      )}
    </button>
  )
}

function ExtensionRow({
  extension,
  onChanged
}: {
  extension: ExtensionInfo
  onChanged: (state: ExtensionInfo[]) => void
}): React.JSX.Element {
  const open = (): void => {
    if (!extension.id || !extension.action?.popup) return
    // The main process remembers the puzzle button's anchor when it opened
    // this menu and uses it for the popup, so no coordinates are needed here.
    void window.voyager.extensions.openPopup(
      extension.id as string,
      extension.action?.popup as string,
      0,
      0
    )
  }
  return (
    <div
      data-extension-row={extension.id ?? undefined}
      className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-hover"
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
        onClick={open}
        disabled={!extension.action?.popup}
      >
        {extension.action?.iconUrl ? (
          <img
            src={extension.action.iconUrl}
            alt=""
            className="h-5 w-5 shrink-0 rounded object-contain"
          />
        ) : (
          <Puzzle className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
        )}
        <span className="truncate text-sm text-fg">{extension.name}</span>
      </button>
      <PinToggle extension={extension} onChanged={onChanged} />
      <button
        type="button"
        aria-label={`More options for ${extension.name}`}
        className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover"
        onClick={(event) => {
          event.stopPropagation()
          const rect = event.currentTarget.getBoundingClientRect()
          void window.voyager.extensions.showContextMenu(
            extension.id ?? '',
            rect.right,
            rect.bottom
          )
        }}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </button>
    </div>
  )
}

export function ExtensionMenuPanel(): React.JSX.Element {
  const [extensions, setExtensions] = useState<ExtensionInfo[]>([])
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const disposers = [
      window.voyager.extensions.onMenuOpen(() => {
        void window.voyager.extensions
          .getState()
          .then(setExtensions)
          .catch(() => undefined)
        setReady(true)
      }),
      window.voyager.extensions.onStateChanged(setExtensions)
    ]
    void window.voyager.extensions
      .getState()
      .then(setExtensions)
      .catch(() => undefined)
    setReady(true)
    return () => disposers.forEach((dispose) => dispose())
  }, [])

  const grouped = useMemo(() => {
    const result: Record<ExtensionHostAccess, ExtensionInfo[]> = {
      full: [],
      request: [],
      none: []
    }
    for (const extension of extensions) result[extension.hostAccess].push(extension)
    return result
  }, [extensions])

  return (
    <div className="extension-menu flex max-h-screen flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <h1 className="text-sm font-semibold tracking-wide text-fg">Extensions</h1>
        <button
          type="button"
          aria-label="Close extensions menu"
          className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover"
          onClick={() => void window.voyager.extensions.closePanel()}
        >
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="overflow-y-auto px-2 py-2">
        {ready && extensions.length === 0 && (
          <p className="px-2 py-4 text-sm text-muted">No extensions installed.</p>
        )}
        {SECTIONS.filter((access) => grouped[access].length > 0).map((access) => (
          <section key={access} className="mb-3 last:mb-0">
            {grouped[access].map((extension) => (
              <ExtensionRow key={extension.path} extension={extension} onChanged={setExtensions} />
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}
