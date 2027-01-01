import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Globe, Search } from 'lucide-react'
import { cn } from '../lib/cn'
import { useOverlaySignal } from '../lib/overlay'
import { SEARCH_ENGINES, buildSearchUrl, parseSuggestions } from '../../../shared/search'
import { displayUrl, isNewTab } from '../../../shared/url'
import { useActiveTab, useBrowserStore, useScopedSearchEngine } from '../state/browserStore'
import type { SearchEngineId } from '../../../shared/search'
import { PageInfoPopover } from './PageInfoPopover'
import { SecurityBadge } from './SecurityBadge'

function useSuggestions(query: string, active: boolean, engine: SearchEngineId): string[] {
  const [suggestions, setSuggestions] = useState<string[]>([])

  useEffect(() => {
    // Invalidate rows from the previous query before starting another fetch so
    // they cannot stay clickable while the replacement request is pending.
    setSuggestions([])
    if (!active || query.trim().length < 2) return

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetch(SEARCH_ENGINES[engine].suggest(query.trim()), {
        signal: controller.signal
      })
        .then((response) => response.text())
        .then(parseSuggestions)
        .then((nextSuggestions) => {
          if (!controller.signal.aborted) setSuggestions(nextSuggestions)
        })
        .catch(() => {
          // Suggestions are best-effort, but a failed request must not leave
          // rows from an earlier query actionable for the current one.
          if (!controller.signal.aborted) setSuggestions([])
        })
    }, 140)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, active, engine])

  return suggestions
}

export function Omnibox(): React.JSX.Element {
  const activeTab = useActiveTab()
  const navigate = useBrowserStore((state) => state.navigate)
  const searchEngine = useScopedSearchEngine()
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  const [value, setValue] = useState(displayUrl(activeTab?.url ?? ''))
  const [focused, setFocused] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const [pageInfoOpen, setPageInfoOpen] = useState(false)

  const activeUrl = activeTab?.url ?? ''
  const activeTitle = activeTab?.title ?? ''
  const activeTabId = activeTab?.id

  const prevUrlRef = useRef(activeUrl)
  useEffect(() => {
    if (prevUrlRef.current !== activeUrl) {
      setHighlight(0)
      if (!isNewTab(activeUrl)) {
        setFocused(false)
        inputRef.current?.blur()
        setValue(displayUrl(activeUrl))
      }
      prevUrlRef.current = activeUrl
    }
  }, [activeUrl])

  useEffect(() => {
    if (!focused) {
      setValue(displayUrl(activeUrl))
      setHighlight(0)
    }
  }, [activeUrl, focused])

  // A blank tab opened from chrome gets focus immediately. Its activation and
  // the main process focus event can arrive in either order after typing starts.
  const pendingActivation = useRef(false)
  const pendingFocus = useRef(false)
  useEffect(() => {
    const handleFocus = (event: Event): void => {
      const opening = event.type === 'voyager:focus-new-tab'
      if (!opening && pendingFocus.current) {
        pendingFocus.current = false
        if (document.activeElement === inputRef.current) return
      }
      pendingActivation.current = opening
      pendingFocus.current = opening
      inputRef.current?.focus()
      setValue(opening || isNewTab(activeUrl) ? '' : activeUrl)
      setFocused(true)
      setHighlight(0)
      setPageInfoOpen(false)
      inputRef.current?.select()
    }
    window.addEventListener('voyager:focus-omnibox', handleFocus)
    window.addEventListener('voyager:focus-new-tab', handleFocus)
    return () => {
      window.removeEventListener('voyager:focus-omnibox', handleFocus)
      window.removeEventListener('voyager:focus-new-tab', handleFocus)
    }
  }, [activeUrl])

  const prevTabIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (prevTabIdRef.current !== null && prevTabIdRef.current !== activeTabId) {
      setHighlight(0)
      if (focused && !(pendingActivation.current && isNewTab(activeUrl))) {
        setValue(isNewTab(activeUrl) ? '' : activeUrl)
        inputRef.current?.select()
      }
      pendingActivation.current = false
    }
    prevTabIdRef.current = activeTabId ?? null
  }, [activeTabId, activeUrl, focused])

  // Select the full URL after the focused state swaps in the editable value.
  // Keep this tied to focus only: re-selecting on every keystroke would make
  // the next character replace everything typed so far.
  useLayoutEffect(() => {
    if (focused && !pendingActivation.current) inputRef.current?.select()
  }, [focused])

  const suggestions = useSuggestions(value, focused && value.trim().length > 0, searchEngine)
  const showDropdown = focused && value.trim() !== '' && !pageInfoOpen
  const rowCount = suggestions.length + 1 // index 0 is "search for ..."

  // A refresh can remove rows out from under the current highlight.
  useEffect(() => {
    setHighlight((index) => (index < rowCount ? index : 0))
  }, [rowCount])

  // Let the dropdown / page-info popover escape the chrome strip.
  useOverlaySignal(showDropdown || pageInfoOpen)

  const searchFor = (query: string): void => {
    navigate(buildSearchUrl(searchEngine, query))
    setFocused(false)
    setHighlight(0)
    inputRef.current?.blur()
  }
  const submit = (): void => {
    if (value.trim() === '') return
    navigate(value)
    setFocused(false)
    setHighlight(0)
    inputRef.current?.blur()
  }
  const runRow = (index: number): void => {
    if (index === 0) {
      submit()
      return
    }
    const suggestion = suggestions[index - 1]
    if (suggestion === undefined) return
    searchFor(suggestion)
  }

  return (
    <div ref={rootRef} className="no-drag relative min-w-0 flex-1">
      <div className="flex h-8 items-center gap-2 rounded-lg border border-border bg-surface px-3 transition-shadow focus-within:border-accent focus-within:ring-2 focus-within:ring-ring">
        <SecurityBadge
          url={activeUrl}
          editing={focused}
          onClick={() => {
            setPageInfoOpen((open) => !open)
          }}
        />
        <input
          ref={inputRef}
          id="omnibox-input"
          type="text"
          spellCheck={false}
          value={value}
          placeholder="Search or enter address"
          onFocus={() => {
            setValue(isNewTab(activeUrl) ? '' : activeUrl)
            setFocused(true)
            setHighlight(0)
            setPageInfoOpen(false)
          }}
          onBlur={(event) => {
            if (rootRef.current?.contains(event.relatedTarget as Node)) return
            setFocused(false)
            setHighlight(0)
            setValue(displayUrl(activeUrl))
          }}
          onChange={(event) => {
            setValue(event.target.value)
            setHighlight(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setHighlight((index) => Math.min(index + 1, rowCount - 1))
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              setHighlight((index) => Math.max(index - 1, 0))
            } else if (event.key === 'Enter') {
              event.preventDefault()
              runRow(highlight)
            } else if (event.key === 'Escape') {
              setFocused(false)
              setHighlight(0)
              setValue(displayUrl(activeUrl))
              inputRef.current?.blur()
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-muted"
        />
      </div>

      {showDropdown && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-xl shadow-black/15">
          <SuggestionRow
            active={highlight === 0}
            onActivate={() => {
              setHighlight(0)
            }}
            onSelect={() => {
              runRow(0)
            }}
            icon={<Search className="h-3.5 w-3.5" />}
            title={value.trim()}
            detail={`Search ${SEARCH_ENGINES[searchEngine].name}`}
          />
          {suggestions.map((suggestion, index) => (
            <SuggestionRow
              key={suggestion}
              active={highlight === index + 1}
              onActivate={() => {
                setHighlight(index + 1)
              }}
              onSelect={() => {
                runRow(index + 1)
              }}
              icon={<Globe className="h-3.5 w-3.5" />}
              title={suggestion}
            />
          ))}
        </div>
      )}

      {pageInfoOpen && <PageInfoPopover url={activeUrl} title={activeTitle} />}
    </div>
  )
}

interface SuggestionRowProps {
  active: boolean
  onActivate: () => void
  onSelect: () => void
  icon: React.ReactNode
  title: string
  detail?: string
}

function SuggestionRow({
  active,
  onActivate,
  onSelect,
  icon,
  title,
  detail
}: SuggestionRowProps): React.JSX.Element {
  return (
    <button
      type="button"
      onMouseEnter={onActivate}
      onMouseDown={(event) => {
        event.preventDefault()
        onSelect()
      }}
      className={cn(
        'flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors',
        active ? 'bg-hover' : 'bg-transparent'
      )}
    >
      <span className="flex h-4 w-4 shrink-0 items-center justify-center text-muted">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{title}</span>
      {detail && <span className="shrink-0 text-[11.5px] text-muted">{detail}</span>}
    </button>
  )
}
