import { deviceBrowser } from './browser'
import { createDeviceStore } from './device-store'
import { deviceRepository } from './repository'
import { deviceShelf } from './shelf'

/** The one device of this page: the browser it runs in. */
export const pushDevice = createDeviceStore({
  browser: deviceBrowser,
  server: deviceRepository,
  shelf: deviceShelf,
})
