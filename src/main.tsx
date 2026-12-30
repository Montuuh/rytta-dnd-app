import './shared/lib/zod-jitless'
import { StrictMode } from 'react'
import { startI18n } from './shared/i18n'
import { LanguageLoadError } from './shared/i18n/load-error'
import { createRoot } from 'react-dom/client'
// One face everywhere: the system faces differ in width (Windows, Android, Linux) and the layouts
// are measured against this one.
import '@fontsource-variable/inter/wght.css'
// Titles. The browser fetches each file only when a letter of it is drawn, the italics too.
import '@fontsource-variable/literata/wght.css'
import '@fontsource-variable/literata/wght-italic.css'
import '@mantine/core/styles.css'
import '@mantine/notifications/styles.css'
import './app/kit.css'
import './app/tokens.css'
import './app/materials.css'
import './app/class-themes.css'
import './app/controls.css'
import './app/styles.css'
import { App } from './app/app'
import { registerOfflineShell } from './shared/lib/offline-shell'
import { legacyHashAddress, routeOf } from './shared/lib/app-path'
import { config } from './shared/lib/config'
import { followFailures } from './shared/lib/failures'
import { sendFailure } from './shared/api/failure-reports'

// RYT-186: old `#/` addresses (invitations, bookmarks, the previous host) open the same route;
// the bare subpath base gets its trailing slash.
const legacy = legacyHashAddress(window.location.href, import.meta.env.BASE_URL)
if (legacy) window.history.replaceState(window.history.state, '', legacy)

// RYT-276: from here on, what breaks on this device is told.
if (config.VITE_DATA_MODE === 'supabase')
  followFailures({
    send: sendFailure,
    route: () =>
      routeOf(window.location.pathname, window.location.origin, import.meta.env.BASE_URL) ?? '/',
  })

// The saved language's catalogue is one lazy chunk: render only once it is in, so no key shows
// raw. When it cannot be fetched a fixed bilingual screen offers a retry instead.
const root = createRoot(document.getElementById('root')!)
function show(ready: boolean) {
  root.render(
    ready ? (
      <StrictMode>
        <App />
      </StrictMode>
    ) : (
      <LanguageLoadError retry={async () => show(await startI18n())} />
    ),
  )
}
void startI18n().then(show)
registerOfflineShell(import.meta.env.BASE_URL, import.meta.env.PROD)
