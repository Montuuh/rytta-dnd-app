import type { PushFunctions } from '@/shared/api/push-functions'
import { config } from '@/shared/lib/config'
import { configSchema, deviceSchema, PushError, pushReason } from '../domain/device'

/** RYT-264: the functions of the notices, about this browser's own device only. */

const connect = async () => {
  const { getSupabase, activeSchema } = await import('@/shared/api/supabase')
  const client = getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
  return { client, schema: activeSchema() }
}
type Args<K extends keyof PushFunctions> = PushFunctions[K]['Args']
const check = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
  if (error) throw new PushError(pushReason(error.message))
  return data
}

/** What the goodbye needs, kept from the last greeting: a page that leaves has no time to ask. */
let pass: { token: string; schema: string } | null = null

function say(device: string, onScreen: boolean) {
  if (!pass) return null
  // supabase-js cannot mark one call as keepalive, and only such a call outlives the page. Both use
  // the same headers, so the browser already holds the permission the goodbye needs.
  return fetch(`${config.VITE_SUPABASE_URL}/rest/v1/rpc/push_presence`, {
    method: 'POST',
    keepalive: true,
    headers: {
      apikey: config.VITE_SUPABASE_PUBLISHABLE_KEY!,
      Authorization: `Bearer ${pass.token}`,
      'Content-Type': 'application/json',
      'Content-Profile': pass.schema,
    },
    body: JSON.stringify({ device, on_screen: onScreen }),
  })
}

export const deviceRepository = {
  async config() {
    const { client } = await connect()
    return configSchema.parse(check(await client.rpc('get_push_config')))
  },
  async register(args: Args<'register_push_device'>) {
    const { client } = await connect()
    return deviceSchema.parse(check(await client.rpc('register_push_device', args)))
  },
  async set(device: string, changes: Args<'set_push_device'>['changes']) {
    const { client } = await connect()
    return deviceSchema.parse(check(await client.rpc('set_push_device', { device, changes })))
  },
  async mute(device: string, muted: boolean) {
    const { client } = await connect()
    return deviceSchema.parse(check(await client.rpc('mute_push_device', { device, muted })))
  },
  /** One that is already gone is removed. */
  async remove(device: string) {
    const { client } = await connect()
    const { error } = await client.rpc('remove_push_device', { device })
    if (error && pushReason(error.message) !== 'unknown') check({ data: null, error })
  },
  /** `still`: the page may have left while the session was being read. */
  async greet(device: string, still: () => boolean) {
    const { client, schema } = await connect()
    const token = (await client.auth.getSession()).data.session?.access_token
    if (!token || !still()) return
    pass = { token, schema }
    const answer = await say(device, true)
    if (answer && !answer.ok) throw new PushError(pushReason(await answer.text()))
  },
  goodbye(device: string) {
    void say(device, false)?.catch(() => {})
  },
  forget() {
    pass = null
  },
}
export type DeviceRepository = typeof deviceRepository
