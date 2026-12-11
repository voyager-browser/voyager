export const CHROME_WEB_STORE_HOSTS = new Set(['chromewebstore.google.com', 'chrome.google.com'])

export function chromeWebStoreExtensionId(rawUrl: string): string | null {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  const host = url.hostname.toLowerCase()
  if (!CHROME_WEB_STORE_HOSTS.has(host)) return null

  const parts = url.pathname.split('/').filter(Boolean)
  // Supported forms:
  // /detail/<name>/<id>
  // /detail/<id>
  // /webstore/detail/<name>/<id> (legacy)
  const detailIndex = parts.lastIndexOf('detail')
  if (detailIndex >= 0) {
    const tail = parts.slice(detailIndex + 1)
    const candidate = tail[tail.length - 1]
    if (candidate && /^[a-p]{32}$/i.test(candidate)) return candidate.toLowerCase()
  }

  const id = url.searchParams.get('id')
  if (id && /^[a-p]{32}$/i.test(id)) return id.toLowerCase()
  return null
}

export function isChromeWebStoreExtensionUrl(rawUrl: string): boolean {
  return chromeWebStoreExtensionId(rawUrl) !== null
}
