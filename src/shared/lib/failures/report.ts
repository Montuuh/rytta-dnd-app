import type { Browser, Device } from './device'

export type FailureKind = 'crash' | 'script' | 'data' | 'server' | 'file' | 'told'

/** What waits on the device and what `report_failure` takes. */
export type FailureReport = {
  id: string
  /** The account it happened to; null for somebody signed out. The server takes no other than the caller's. */
  by: string | null
  /** Milliseconds, by this device's clock. */
  at: number
  kind: FailureKind
  place: string
  campaign: string | null
  operation: string | null
  code: string | null
  cause: string | null
  error: string | null
  trace: string | null
  note: string | null
  build: string
  device: Device
  browser: Browser
  installed: boolean
}

/** `later`: there was no answer, and it is asked again. `refused`: it will never be taken. */
export type Delivery = 'accepted' | 'refused' | 'later'
export type SendFailure = (report: FailureReport) => Promise<Delivery>
