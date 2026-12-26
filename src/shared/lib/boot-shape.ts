/** What the screen shows while the app opens. */
export type BootShape = 'compass' | 'header' | 'hub' | 'campaign'

export type BootFacts = {
  /** The app has opened before on this device. */
  opened: boolean
  /** The names of what the device keeps; never their values. */
  keys: readonly string[]
  pathname: string
  hash: string
  base: string
}

/** Holds "1" once the app has opened here. Signing out keeps it: it says nothing about anybody. */
export const openedKey = 'rytta-opened'

/**
 * The one decision, taken before the first paint. The build copies this function into the boot
 * script of index.html (vite.config.ts), so it uses nothing from outside its own body.
 */
export function bootShape({ opened, keys, pathname, hash, base }: BootFacts): BootShape {
  if (!opened) return 'compass'
  const root = base.replace(/\/+$/, '')
  // An old `#/` address opens the same route (app-path.ts).
  const path = hash.startsWith('#/')
    ? hash.slice(1)
    : pathname.startsWith(root)
      ? pathname.slice(root.length)
      : pathname
  const [first = '', , section = ''] = path
    .replace(/[?#].*$/, '')
    .split('/')
    .filter(Boolean)
  // The table screens have no header.
  if (first === 'campaign' && /^(?:tabletop|invite)-table$/.test(section)) return 'compass'
  // The name Supabase Auth gives a stored session.
  if (!keys.some((key) => /^sb-.+-auth-token$/.test(key))) return 'header'
  if (first === 'campaign') return 'campaign'
  // Old `/settings` links open over My campaigns.
  return first === '' || first === 'index.html' || first === 'settings' ? 'hub' : 'header'
}

/** The statements the boot script runs; Vite fills in %BASE_URL%. */
export const bootScript = () => `const bootShape = ${bootShape.toString()}
        document.documentElement.dataset.boot = bootShape({
          opened: localStorage.getItem('${openedKey}') === '1',
          keys: Object.keys(localStorage),
          pathname: location.pathname,
          hash: location.hash,
          base: '%BASE_URL%',
        })`

/** What the boot script decided for this opening; the compass when it could not. */
export function openingShape(): BootShape {
  const shape = document.documentElement.dataset.boot
  return shape === 'header' || shape === 'hub' || shape === 'campaign' ? shape : 'compass'
}

export function rememberOpened() {
  try {
    localStorage.setItem(openedKey, '1')
  } catch {
    // A blocked storage: every visit is the first.
  }
}
