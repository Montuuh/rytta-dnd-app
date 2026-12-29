import { createClient } from '@supabase/supabase-js'
import { config } from '@/shared/lib/config'
import { databaseSchema } from '@/shared/lib/database-environment'
import { tellingFetch } from './telling-fetch'
import type { AppSupabaseClient, Database } from './database.types'

let client: AppSupabaseClient | undefined
export function getSupabase(url: string, publishableKey: string) {
  client ??= createClient<Database, 'public' | 'pre'>(url, publishableKey, {
    db: {
      schema: activeSchema(),
    },
    global: { fetch: tellingFetch },
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })
  return client
}

/** The schema this deployment reads and writes; storage paths are prefixed with it. */
export const activeSchema = () =>
  databaseSchema({
    development: import.meta.env.DEV,
    hostname: window.location.hostname,
    backend: config.VITE_SUPABASE_URL,
  })
