import { expect, it } from 'vitest'
import { es } from '@/shared/i18n/es'
import { screens } from '../../supabase/functions/_shared/failure-mail/message'
import { documentTitleKey } from './document-title'

// RYT-276: the mail about a failure and the page it opens call a screen by the same name.
it('the mail names each screen as the application titles it', () => {
  const titles: Record<string, string> = es
  for (const [place, name] of Object.entries(screens)) {
    const key = documentTitleKey({ pathname: place, live: true, signedIn: true })
    expect(name, place).toBe(titles[key ?? 'superAdmin.failures.home'])
  }
})
