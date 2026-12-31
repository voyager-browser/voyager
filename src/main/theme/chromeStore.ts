/**
 * Download a Chrome theme CRX from the Web Store update service. Kept separate
 * from the archive parser so URL handling can be tested without Electron.
 */

import { chromeWebStoreExtensionId } from '../../shared/theme'
import { verifyCrx3Signature } from '../extensions/crxSignature'

const DEFAULT_ENDPOINT = 'https://clients2.google.com/service/update2/crx'
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024

/** Fetch the CRX for a Chrome Web Store item URL or raw extension id. */
export async function downloadChromeWebStoreCrx(
  input: string,
  endpoint = process.env.VOYAGER_CHROME_WEB_STORE_ENDPOINT ?? DEFAULT_ENDPOINT
): Promise<Uint8Array> {
  const id = chromeWebStoreExtensionId(input)
  if (!id) throw new Error('Enter a Chrome Web Store theme URL or 32-character id.')

  // The endpoint can come from the environment or a caller; only plain
  // http(s) URLs without control characters may reach fetch.
  for (let i = 0; i < endpoint.length; i += 1) {
    const code = endpoint.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      throw new Error('Invalid Chrome Web Store endpoint.')
    }
  }
  let parsedEndpoint: URL
  try {
    parsedEndpoint = new URL(endpoint)
  } catch {
    throw new Error('Invalid Chrome Web Store endpoint.')
  }
  if (
    (parsedEndpoint.protocol !== 'https:' && parsedEndpoint.protocol !== 'http:') ||
    parsedEndpoint.username ||
    parsedEndpoint.password
  ) {
    throw new Error('Unsupported Chrome Web Store endpoint.')
  }
  parsedEndpoint.searchParams.set('response', 'redirect')
  parsedEndpoint.searchParams.set('prod', 'chromecrx')
  const defaultChromeVersion = ['141', '0', '0', '0'].join('.')
  parsedEndpoint.searchParams.set('prodversion', process.versions.chrome ?? defaultChromeVersion)
  parsedEndpoint.searchParams.set('acceptformat', 'crx2,crx3')
  parsedEndpoint.searchParams.set('x', `id=${id}&installsource=ondemand&uc`)

  const response = await fetch(parsedEndpoint.href, {
    redirect: 'follow',
    signal: AbortSignal.timeout(60_000)
  })
  if (!response.ok) throw new Error(`Chrome Web Store returned ${response.status}.`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error('Chrome Web Store returned an invalid theme archive.')
  }
  const magic = String.fromCharCode(...bytes.subarray(0, 4))
  if (magic !== 'Cr24') {
    throw new Error('Chrome Web Store did not return a Chrome extension package.')
  }
  // A store download must be a signed CRX3 for exactly this item id.
  verifyCrx3Signature(Buffer.from(bytes), id)
  return bytes
}
