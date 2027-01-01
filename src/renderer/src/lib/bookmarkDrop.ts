export async function readDroppedBookmarkUrl(dataTransfer: DataTransfer): Promise<string | null> {
  const raw =
    (dataTransfer.getData('text/uri-list') ||
      dataTransfer.getData('text/plain') ||
      (await window.voyager.bookmarks.consumeDragUrl())) ??
    ''
  const url = raw.split('\n')[0]?.trim()
  return url || null
}
