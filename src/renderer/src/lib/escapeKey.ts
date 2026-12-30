export function isEscapeOwnedByModalDialog(menuEl: HTMLElement | null): boolean {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
  ).some((dialog) => !menuEl || !dialog.contains(menuEl))
}

export function closeMenuOnEscape(
  event: KeyboardEvent,
  owner: HTMLElement | null,
  onClose: () => void
): void {
  if (event.key !== 'Escape') return
  if (isEscapeOwnedByModalDialog(owner)) return
  event.preventDefault()
  event.stopPropagation()
  onClose()
}
