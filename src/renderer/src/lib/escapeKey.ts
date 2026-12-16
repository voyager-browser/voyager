export function isEscapeOwnedByModalDialog(menuEl: HTMLElement | null): boolean {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
  ).some((dialog) => !menuEl || !dialog.contains(menuEl))
}
