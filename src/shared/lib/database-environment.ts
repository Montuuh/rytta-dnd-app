/** The project that holds only tests (supabase/environments.json, ADR 086). Its `public` is safe to write. */
export const testProject = 'https://lynyorwnfpzhvlyjqqxr.supabase.co'

// No editable environment variable can point localhost/dev at production tables: with any backend other than
// the test project, development and a production bundle served locally use PRE. Public deployments always use
// public.
export function databaseSchema({
  development,
  hostname,
  backend,
}: {
  development: boolean
  hostname: string
  backend: string | undefined
}): 'pre' | 'public' {
  const loopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname.toLowerCase())
  if (!development && !loopback) return 'public'
  return backend?.replace(/\/$/, '') === testProject ? 'public' : 'pre'
}
