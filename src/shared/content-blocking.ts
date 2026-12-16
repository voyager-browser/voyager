export const BUILTIN_BLOCKED_DOMAINS = [
  // Ad servers and exchanges
  'doubleclick.net',
  '2mdn.net',
  'adnxs.com',
  'adsrvr.org',
  'adhigh.net',
  'adition.com',
  'adform.net',
  'adsafeprotected.com',
  'adsymptotic.com',
  'adsymptotic.net',
  'adzerk.net',
  'adzerk.com',
  'amazon-adsystem.com',
  'casalemedia.com',
  'collective-media.com',
  'criteo.com',
  'criteo.net',
  'exelator.com',
  'exponential.com',
  'flashtalking.com',
  'googleadservices.com',
  'googlesyndication.com',
  'googletagservices.com',
  'inmobi.com',
  'mathtag.com',
  'mediamath.com',
  'millennialmedia.com',
  'mgid.com',
  'openx.net',
  'outbrain.com',
  'pubmatic.com',
  'rubiconproject.com',
  'serving-sys.com',
  'sharethrough.com',
  'sizmek.com',
  'smartadserver.com',
  'taboola.com',
  'tribalfusion.com',
  'turn.com',
  'undertone.com',
  'xaxis.com',
  'yieldmanager.com',

  // Analytics and measurement
  'analytics.amplitude.com',
  'analytics.tiktok.com',
  'analytics.twitter.com',
  'bat.bing.com',
  'chartbeat.com',
  'chartbeat.net',
  'clarity.ms',
  'crazyegg.com',
  'fullstory.com',
  'google-analytics.com',
  'googletagmanager.com',
  'heapanalytics.com',
  'hs-analytics.net',
  'hscollectedforms.net',
  'hotjar.com',
  'inspectlet.com',
  'kissmetrics.com',
  'kissmetrics.io',
  'luckyorange.com',
  'mixpanel.com',
  'mouseflow.com',
  'nr-data.net',
  'omniture.com',
  'omtrdc.net',
  'parsely.com',
  'quantcount.com',
  'quantserve.com',
  'scorecardresearch.com',
  'segment.io',
  'cdn.segment.com',
  'cdn.amplitude.com',

  // Data brokers and audience graphs
  'agkn.com',
  'bluekai.com',
  'crwdcntrl.net',
  'demdex.net',
  'id5.io',
  'krxd.net',
  'rlcdn.com',
  'tapad.com',

  // Social pixels and ad SDKs
  'ads.linkedin.com',
  'ads.twitter.com',
  'connect.facebook.net',
  'ads.yahoo.com',

  // Consent-adjacent telemetry used by ad tech
  'atwola.com'
] as const

/**
 * True when `hostname` is a blocked domain or a subdomain of one.
 *
 * This runs for every outgoing request while content blocking is enabled, so
 * it avoids splitting the hostname into an array of labels and rejoining the
 * suffixes. It walks the dot positions instead and slices only the candidate
 * domain it is about to look up.
 */
export function isBlockedHostname(blocked: ReadonlySet<string>, hostname: string): boolean {
  const trimmed = hostname.endsWith('.') ? hostname.slice(0, -1) : hostname
  if (trimmed === '') return false
  const host = trimmed.toLowerCase()

  let start = 0
  while (start < host.length) {
    if (blocked.has(host.slice(start))) return true
    const dot = host.indexOf('.', start)
    if (dot === -1) return false
    start = dot + 1
  }
  return false
}
