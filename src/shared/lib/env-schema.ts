import { z } from 'zod'

const schema = z
  .object({
    VITE_DATA_MODE: z.enum(['demo', 'supabase']).default('demo'),
    VITE_SUPABASE_URL: z.url().optional(),
    VITE_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
    /** Public owner contact shown on the privacy and terms pages. */
    VITE_CONTACT_EMAIL: z.email().optional(),
    /** Name of the natural person responsible for the service, shown in the privacy policy. */
    VITE_OWNER_NAME: z.string().trim().max(120).optional(),
    /**
     * RYT-198 (ADR 063): the media Worker's origin. Without it files stay in Supabase Storage.
     */
    VITE_MEDIA_URL: z.url().optional(),
    /** RYT-198: where published pack pictures are served (media.rytta.app, media-pre for PRE). */
    VITE_MEDIA_PUBLIC_URL: z.url().optional(),
    /** RYT-157: public Cloudflare Turnstile site key; without it no bot check is shown. */
    VITE_TURNSTILE_SITE_KEY: z
      .string()
      .regex(/^[0-9A-Za-z_-]{8,80}$/)
      .optional(),
  })
  .superRefine((value, context) => {
    if (
      value.VITE_DATA_MODE === 'supabase' &&
      (!value.VITE_SUPABASE_URL || !value.VITE_SUPABASE_PUBLISHABLE_KEY)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Supabase mode requires a URL and publishable key.',
      })
    }
    if (
      value.VITE_SUPABASE_PUBLISHABLE_KEY &&
      !value.VITE_SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_')
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'Use a modern public publishable key. Legacy JWT and secret keys are not accepted.',
      })
    }
  })

export function parseConfig(input: Record<string, unknown>) {
  const normalized = Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, value === '' ? undefined : value]),
  )
  const result = schema.safeParse(normalized)
  if (!result.success)
    throw new Error(
      'Invalid app configuration. Check .env.example; never use a server secret in VITE_ variables.',
    )
  return result.data
}
