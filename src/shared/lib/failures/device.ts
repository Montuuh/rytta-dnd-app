/** RYT-276: which device and browser, from two closed lists. The browser's own line is never sent. */
export type Device = 'iPhone' | 'iPad' | 'Android' | 'Windows' | 'Mac' | 'Linux' | 'Other'
export type Browser = 'Safari' | 'Chrome' | 'Edge' | 'Firefox' | 'Samsung' | 'Other'

export function deviceOf(agent: string, touchPoints = 0): Device {
  if (/iPhone|iPod/.test(agent)) return 'iPhone'
  // An iPad says it is a Mac; no Mac has a touch screen.
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)) return 'iPad'
  if (/Android/.test(agent)) return 'Android'
  if (/Windows/.test(agent)) return 'Windows'
  if (/Macintosh/.test(agent)) return 'Mac'
  return /Linux|CrOS/.test(agent) ? 'Linux' : 'Other'
}

export function browserOf(agent: string): Browser {
  if (/SamsungBrowser/.test(agent)) return 'Samsung'
  if (/Edg(?:e|A|iOS)?\//.test(agent)) return 'Edge'
  if (/Firefox|FxiOS/.test(agent)) return 'Firefox'
  if (/Chrom(?:e|ium)|CriOS/.test(agent)) return 'Chrome'
  return /Safari/.test(agent) ? 'Safari' : 'Other'
}
