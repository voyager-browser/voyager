import type { TabState } from '../../../shared/types'

/**
 * Reorder `tabs` so that `drag` lands next to `over`, keeping pinned and
 * regular tabs in their own contiguous blocks (pinned always left).
 */
export function reorderTabs(drag: TabState, over: TabState, tabs: TabState[]): string[] {
  const ids = tabs.map((tab) => tab.id)
  const rest = ids.filter((id) => id !== drag.id)
  const at = rest.indexOf(over.id)

  if (drag.pinned === over.pinned) {
    rest.splice(at, 0, drag.id)
    return rest
  }

  if (drag.pinned) {
    // A pinned tab may only move within the pinned block.
    const lastPinned = rest.reduce<number>(
      (last, id, index) => (tabs.find((tab) => tab.id === id)?.pinned ? index : last),
      -1
    )
    rest.splice(lastPinned + 1, 0, drag.id)
    return rest
  }

  // A regular tab dropped into the pinned block lands at its head.
  const firstRegular = rest.findIndex((id) => !tabs.find((tab) => tab.id === id)?.pinned)
  rest.splice(firstRegular === -1 ? rest.length : firstRegular, 0, drag.id)
  return rest
}
