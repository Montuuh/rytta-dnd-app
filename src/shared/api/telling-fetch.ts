import { noteServerFailure, serverFailure } from '@/shared/lib/failures'

/**
 * RYT-276: the client's own requests, unchanged, and a word to whoever runs Rytta when the server
 * fails one. The answer goes on to whoever asked without waiting for this.
 */
export const tellingFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  if (response.status >= 400) void tell(input, response.clone())
  return response
}

async function tell(input: RequestInfo | URL, response: Response) {
  const address = input instanceof Request ? input.url : String(input)
  const body: unknown = await response.json().catch(() => null)
  const failure = serverFailure(address, response.status, body)
  if (failure) noteServerFailure(failure)
}
